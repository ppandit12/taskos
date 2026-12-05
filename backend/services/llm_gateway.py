"""Provider-agnostic LLM gateway.

* Versioned prompt templates (backend/prompts/<name>.v<N>.md), rendered with Jinja2.
* Response cache keyed by SHA-256 of (provider, model, system, messages) so re-runs and
  resumes are cheap and reproducible; TASKOS_LLM_OFFLINE=1 serves from cache only.
* Every call is recorded as a ModelCall row with tokens and estimated cost.
* Keys come only from the environment. The LLM *drafts*; it never decides acceptance.

Providers:
  anthropic  - official `anthropic` SDK (streaming, adaptive thinking, server-side fallback)
  openai     - any OpenAI-compatible /chat/completions endpoint via TASKOS_OPENAI_BASE_URL
"""

from __future__ import annotations

import hashlib
import json
import re
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
from jinja2 import Environment, FileSystemLoader, StrictUndefined

from backend.core.config import PACKAGE_DIR, settings
from backend.core.database import ModelCall, Run, db, new_id

PROMPTS_DIR = PACKAGE_DIR / "prompts"
_jinja = Environment(loader=FileSystemLoader(str(PROMPTS_DIR)), undefined=StrictUndefined, keep_trailing_newline=True)

# USD per 1M tokens (input, output). Anthropic first-party list prices.
PRICING: dict[str, tuple[float, float]] = {
    "claude-opus-5-5": (4.0, 20.0),
    "claude-sonnet-5-5": (2.0, 10.0),
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-fable-5-2": (8.0, 40.0),
}


class LLMError(RuntimeError):
    pass


class BudgetExceeded(LLMError):
    pass


@dataclass
class LLMResult:
    text: str
    model: str
    input_tokens: int
    output_tokens: int
    cost_usd: float
    cached: bool
    prompt_hash: str


def render_prompt(name: str, **ctx: Any) -> tuple[str, str]:
    """Render prompts/<name>.md. The file holds a system part and a user part separated
    by a line '---USER---'. Returns (system, user)."""
    text = _jinja.get_template(f"{name}.md").render(**ctx)
    if "---USER---" in text:
        system, user = text.split("---USER---", 1)
    else:
        system, user = "", text
    return system.strip(), user.strip()


def _hash(*parts: Any) -> str:
    h = hashlib.sha256()
    for p in parts:
        h.update(json.dumps(p, sort_keys=True, ensure_ascii=False).encode())
    return h.hexdigest()


def _cost(model: str, tin: int, tout: int) -> float:
    pin, pout = PRICING.get(model, (0.0, 0.0))
    return (tin * pin + tout * pout) / 1_000_000


class LLMGateway:
    def __init__(self, provider: str | None = None) -> None:
        self.provider = provider or settings.llm_provider

    # ------------------------------------------------------------------ public
    def complete(
        self,
        prompt_name: str,
        *,
        model: str | None = None,
        run_id: str | None = None,
        task_id: str | None = None,
        purpose: str = "",
        effort: str = "high",
        use_cache: bool = True,
        **ctx: Any,
    ) -> LLMResult:
        model = model or settings.model_strong
        system, user = render_prompt(prompt_name, **ctx)
        prompt_hash = _hash(self.provider, model, system, user)
        cache_file = settings.cache_dir / f"{prompt_hash}.json"
        settings.cache_dir.mkdir(parents=True, exist_ok=True)

        if use_cache and cache_file.exists():
            data = json.loads(cache_file.read_text(encoding="utf-8"))
            res = LLMResult(data["text"], model, data["input_tokens"], data["output_tokens"], 0.0, True, prompt_hash)
            self._record(res, run_id, task_id, purpose, prompt_name, cache_file, 0.0)
            return res

        if settings.llm_offline:
            raise LLMError(
                f"TASKOS_LLM_OFFLINE=1 and no cached response for prompt '{prompt_name}' ({prompt_hash[:12]})."
            )
        self._check_budget(run_id)

        t0 = time.monotonic()
        if self.provider == "anthropic":
            text, tin, tout = self._anthropic(model, system, user, effort)
        elif self.provider == "openai":
            text, tin, tout = self._openai(model, system, user)
        else:
            raise LLMError(f"Unknown TASKOS_LLM_PROVIDER '{self.provider}' (use 'anthropic' or 'openai').")
        dt = time.monotonic() - t0
        res = LLMResult(text, model, tin, tout, _cost(model, tin, tout), False, prompt_hash)
        cache_file.write_text(
            json.dumps({"prompt_name": prompt_name, "model": model, "text": text,
                        "input_tokens": tin, "output_tokens": tout}, ensure_ascii=False),
            encoding="utf-8",
        )
        self._record(res, run_id, task_id, purpose, prompt_name, cache_file, dt)
        return res

    def complete_json(self, prompt_name: str, **kw: Any) -> tuple[Any, LLMResult]:
        res = self.complete(prompt_name, **kw)
        try:
            return extract_json(res.text), res
        except ValueError:
            # one corrective retry, never cached as success
            kw2 = dict(kw)
            kw2["use_cache"] = False
            res2 = self.complete(prompt_name, **kw2)
            return extract_json(res2.text), res2

    # --------------------------------------------------------------- providers
    def _anthropic(self, model: str, system: str, user: str, effort: str) -> tuple[str, int, int]:
        import anthropic

        client = anthropic.Anthropic(timeout=settings.llm_timeout_sec, max_retries=3)
        params: dict[str, Any] = dict(
            model=model,
            max_tokens=max(settings.llm_max_tokens, 32000),
            system=system or anthropic.NOT_GIVEN,
            messages=[{"role": "user", "content": user}],
            output_config={"effort": effort},
        )
        try:
            # Server-side refusal fallback (opt-in default for Opus 5.5 / Sonnet 5.5).
            with client.beta.messages.stream(
                betas=["server-side-fallback-2026-07-01"], fallbacks="default", **params
            ) as stream:
                msg = stream.get_final_message()
        except anthropic.AuthenticationError as e:
            raise LLMError("Anthropic authentication failed: set ANTHROPIC_API_KEY (see .env.example).") from e
        except anthropic.NotFoundError as e:
            raise LLMError(f"Model '{model}' not found for this account.") from e
        except anthropic.RateLimitError as e:
            raise LLMError("Anthropic rate limit persisted after retries; resume the run later.") from e
        except anthropic.APIStatusError as e:
            raise LLMError(f"Anthropic API error {e.status_code}: {e.message}") from e
        except anthropic.APIConnectionError as e:
            raise LLMError("Could not reach the Anthropic API (network).") from e

        if msg.stop_reason == "refusal":
            raise LLMError("Model declined the request (refusal).")
        if msg.stop_reason == "max_tokens":
            raise LLMError("Model output hit max_tokens; response truncated.")
        text = "".join(b.text for b in msg.content if getattr(b, "type", "") == "text")
        return text, msg.usage.input_tokens, msg.usage.output_tokens

    def _openai(self, model: str, system: str, user: str) -> tuple[str, int, int]:
        key = settings.api_key()
        if not key:
            raise LLMError("Set TASKOS_OPENAI_API_KEY (or OPENAI_API_KEY) for the openai provider.")
        msgs = ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": user}]
        # OpenAI's own API rejects `max_tokens` on current models and wants `max_completion_tokens`;
        # other OpenAI-compatible servers generally still expect `max_tokens`.
        limit_field = "max_completion_tokens" if "api.openai.com" in settings.openai_base_url else "max_tokens"
        with httpx.Client(timeout=settings.llm_timeout_sec) as c:
            r = c.post(
                settings.openai_base_url.rstrip("/") + "/chat/completions",
                headers={"Authorization": f"Bearer {key}"},
                json={"model": model, "messages": msgs, limit_field: settings.llm_max_tokens},
            )
        if r.status_code != 200:
            raise LLMError(f"OpenAI-compatible endpoint returned {r.status_code}: {r.text[:300]}")
        data = r.json()
        usage = data.get("usage") or {}
        return (data["choices"][0]["message"]["content"] or "",
                int(usage.get("prompt_tokens", 0)), int(usage.get("completion_tokens", 0)))

    # ----------------------------------------------------------------- helpers
    def _check_budget(self, run_id: str | None) -> None:
        if not run_id:
            return
        with db() as s:
            run = s.get(Run, run_id)
            if run and run.spent_usd >= run.budget_usd:
                raise BudgetExceeded(f"Run budget ${run.budget_usd:.2f} exhausted (spent ${run.spent_usd:.2f}).")

    def _record(self, res: LLMResult, run_id, task_id, purpose, prompt_name, cache_file: Path, dt: float) -> None:
        with db() as s:
            s.add(ModelCall(
                id=new_id("mc"), run_id=run_id, task_id=task_id, purpose=purpose, provider=self.provider,
                model=res.model, prompt_name=prompt_name, prompt_hash=res.prompt_hash,
                input_tokens=res.input_tokens, output_tokens=res.output_tokens, cost_usd=res.cost_usd,
                cached=int(res.cached), cache_ref=cache_file.name, duration_sec=dt,
            ))
            if run_id and res.cost_usd:
                run = s.get(Run, run_id)
                if run:
                    run.spent_usd = (run.spent_usd or 0.0) + res.cost_usd


_FENCE = re.compile(r"```(?:json)?\s*(.*?)```", re.S)


def extract_json(text: str) -> Any:
    """Pull the first JSON object/array out of a model response."""
    candidates = [m.group(1) for m in _FENCE.finditer(text)] + [text]
    for c in candidates:
        c = c.strip()
        pairs = [("{", "}"), ("[", "]")]
        # try the bracket that appears first, so a top-level array is not mistaken for its first item
        pairs.sort(key=lambda oc: c.find(oc[0]) if c.find(oc[0]) != -1 else len(c) + 1)
        for opener, closer in pairs:
            i, j = c.find(opener), c.rfind(closer)
            if i != -1 and j > i:
                try:
                    return json.loads(c[i : j + 1])
                except json.JSONDecodeError:
                    continue
    raise ValueError("no JSON found in model response")


def extract_blocks(text: str, tag: str) -> list[dict[str, str]]:
    """Parse <tag path="...">...</tag> blocks (used for file outputs)."""
    out = []
    for m in re.finditer(rf'<{tag}\s+path="([^"]+)"\s*>\n?(.*?)</{tag}>', text, re.S):
        out.append({"path": m.group(1).strip(), "content": m.group(2)})
    return out


def check_credentials() -> tuple[bool, str]:
    if settings.llm_offline:
        return True, "offline mode (cache only)"
    if settings.llm_provider == "anthropic":
        import os
        if os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"):
            return True, f"anthropic key set; models {settings.model_strong} / {settings.model_fast}"
        import shutil
        import subprocess
        ant = shutil.which("ant")
        if ant:  # browser sign-in via the `ant` CLI; the SDK's zero-arg client picks it up
            try:
                res = subprocess.run([ant, "auth", "status"], capture_output=True, text=True, timeout=15)
                if res.returncode == 0:
                    return True, f"signed in with `ant auth login`; models {settings.model_strong} / {settings.model_fast}"
            except (OSError, subprocess.TimeoutExpired):
                pass
        return False, "No Claude credentials: run `ant auth login`, or set ANTHROPIC_API_KEY in .env"
    if settings.api_key():
        return True, f"openai-compatible key set ({settings.openai_base_url})"
    return False, "TASKOS_OPENAI_API_KEY not set"

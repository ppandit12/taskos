"""Stage 4 - generate instruction.md, feature tests and the reference solution patch.

Information boundaries (blueprint §5.3, §11):
  * spec author    sees: candidate + relevant base source
  * test author    sees: instruction.md + public signatures + test style  (NEVER the solution)
  * solution author sees: instruction.md + relevant base source           (NEVER the tests)
Model edits are applied as text to a scratch git worktree (nothing is executed on the host),
then `git diff` produces solution.patch.
"""

from __future__ import annotations

import ast
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from backend.core.config import settings
from backend.core.events import bus
from backend.pipeline.analyzer import _module_summary
from backend.pipeline.context import RunContext
from backend.services import git_service
from backend.services.llm_gateway import LLMGateway, extract_blocks

EDIT_RE = re.compile(r'<edit\s+path="([^"]+)"\s*>(.*?)</edit>', re.S)
SR_RE = re.compile(r"<<<<<<< SEARCH\n(.*?)=======\n(.*?)>>>>>>> REPLACE", re.S)
MAX_SOURCE_CHARS = 260_000


class GenerationError(RuntimeError):
    pass


@dataclass
class Artifacts:
    instruction: str = ""
    test_feature: str = ""
    solution_patch: str = ""
    notes: list[str] = field(default_factory=list)

    def save(self, d: Path) -> None:
        d.mkdir(parents=True, exist_ok=True)
        (d / "instruction.md").write_text(self.instruction, encoding="utf-8")
        (d / "test_feature.py").write_text(self.test_feature, encoding="utf-8")
        (d / "solution.patch").write_text(self.solution_patch, encoding="utf-8")

    @classmethod
    def load(cls, d: Path) -> "Artifacts | None":
        try:
            return cls((d / "instruction.md").read_text(encoding="utf-8"),
                       (d / "test_feature.py").read_text(encoding="utf-8"),
                       (d / "solution.patch").read_text(encoding="utf-8"))
        except FileNotFoundError:
            return None

    def complete(self) -> bool:
        return bool(self.instruction.strip() and self.test_feature.strip() and self.solution_patch.strip())


def relevant_files(ctx: RunContext, candidate: dict[str, Any]) -> list[str]:
    root = ctx.repo_dir
    files = []
    for f in candidate.get("likely_files", []) or []:
        try:
            rel = git_service.safe_relpath(str(f))
        except git_service.GitError:
            continue
        if rel.startswith(ctx.adapter.source_dir) and (root / rel).is_file() and rel not in files:
            files.append(rel)
    for default in ("core.py", "types.py"):
        rel = f"{ctx.adapter.source_dir}/{default}"
        if len(files) < 2 and rel not in files:
            files.append(rel)
    return files


def render_sources(root: Path, files: list[str]) -> str:
    parts, total = [], 0
    for rel in files:
        text = (root / rel).read_text(encoding="utf-8")
        if total + len(text) > MAX_SOURCE_CHARS:
            break
        total += len(text)
        parts.append(f"### {rel}\n```python\n{text}\n```")
    return "\n\n".join(parts)


def render_api(root: Path, files: list[str]) -> str:
    out = []
    for rel in files:
        m = _module_summary(root / rel, root)
        out.append(f"## {rel}")
        for c in m["classes"]:
            out.append(f"class {c['name']}({', '.join(c['bases'])})")
            out += [f"    {s}" for s in c["methods"]]
        out += [f"def {f['signature']}" for f in m["functions"]]
    return "\n".join(out)[:60000]


def apply_edits(worktree: Path, text: str, allowed_prefix: str) -> list[str]:
    """Apply <edit> SEARCH/REPLACE blocks. Returns a list of problems (empty == success)."""
    problems = []
    edits = EDIT_RE.findall(text)
    if not edits:
        return ["no <edit> blocks found in model output"]
    for raw_path, body in edits:
        try:
            rel = git_service.safe_relpath(raw_path.strip())
        except git_service.GitError as exc:
            problems.append(str(exc))
            continue
        if not rel.startswith(allowed_prefix + "/"):
            problems.append(f"edit outside {allowed_prefix}/ refused: {rel}")
            continue
        path = worktree / rel
        blocks = SR_RE.findall(body)
        if not blocks:
            problems.append(f"{rel}: no SEARCH/REPLACE block")
            continue
        content = path.read_text(encoding="utf-8") if path.exists() else ""
        for search, replace in blocks:
            if search.strip() == "":
                if content:
                    problems.append(f"{rel}: empty SEARCH on an existing file")
                    continue
                content = replace
                continue
            n = content.count(search)
            if n != 1:
                # tolerate trailing-whitespace differences
                s2 = "\n".join(l.rstrip() for l in search.splitlines())
                c2 = "\n".join(l.rstrip() for l in content.splitlines())
                if c2.count(s2) == 1:
                    content = c2.replace(s2, "\n".join(l.rstrip() for l in replace.splitlines())) + "\n"
                    continue
                problems.append(f"{rel}: SEARCH text found {n} times (must be exactly once): {search[:120]!r}")
                continue
            content = content.replace(search, replace)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")
    return problems


def patch_from_edits(ctx: RunContext, scratch: Path, model_output: str) -> str:
    git_service.make_worktree(ctx.mirror_dir, ctx.base_commit, scratch)
    problems = apply_edits(scratch, model_output, ctx.adapter.source_dir)
    if problems:
        git_service.reset_clean(scratch)
        raise GenerationError("Could not apply solution edits: " + "; ".join(problems[:5]))
    patch = git_service.diff(scratch, [ctx.adapter.source_dir])
    for rel in re.findall(r"^\+\+\+ b/(\S+)", patch, re.M):
        if rel.endswith(".py"):
            try:
                ast.parse((scratch / rel).read_text(encoding="utf-8"))
            except SyntaxError as exc:
                git_service.reset_clean(scratch)
                raise GenerationError(f"Solution has a syntax error in {rel}: {exc}") from exc
    git_service.reset_clean(scratch)
    if not patch.strip():
        raise GenerationError("Solution edits produced an empty diff.")
    return patch


def validate_test_module(text: str) -> list[str]:
    problems = []
    try:
        tree = ast.parse(text)
    except SyntaxError as exc:
        return [f"test module has a syntax error: {exc}"]
    tests = [n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name.startswith("test_")]
    if len(tests) < 4:
        problems.append(f"only {len(tests)} tests; need at least 4")
    if re.search(r"\b(requests|urllib|socket|subprocess)\b", text):
        problems.append("tests must not use network/subprocess modules")
    return problems


class Generator:
    def __init__(self, ctx: RunContext, gateway: LLMGateway | None = None):
        self.ctx = ctx
        self.gw = gateway or LLMGateway()

    def generate(self, task_id: str, candidate: dict[str, Any], attempt: int,
                 previous: Artifacts | None, feedback: dict[str, str] | None) -> Artifacts:
        ctx, gw = self.ctx, self.gw
        feedback = feedback or {}
        regen = set(feedback.get("regenerate", "spec,tests,solution").split(","))
        art = Artifacts(**{k: getattr(previous, k) for k in ("instruction", "test_feature", "solution_patch")}) \
            if previous else Artifacts()
        files = relevant_files(ctx, candidate)
        sources = render_sources(ctx.repo_dir, files)
        context = ctx.load_json("repo_context.json")
        repo = context["repository"]
        model = ctx.opt("model_generation", settings.model_strong)

        if "spec" in regen or not art.instruction:
            bus.emit(ctx.run_id, "task.log", "Writing the task specification (instruction.md)", task_id=task_id)
            res = gw.complete("spec.v1", model=model, run_id=ctx.run_id, task_id=task_id, purpose="spec",
                              repo=repo, base_commit=ctx.base_commit, sources=sources,
                              candidate={k: v for k, v in candidate.items() if not k.startswith("_")},
                              feedback=feedback.get("spec", ""))
            art.instruction = res.text.strip().removeprefix("```markdown").removeprefix("```").removesuffix("```").strip()
            regen |= {"tests", "solution"}

        if "tests" in regen or not art.test_feature:
            bus.emit(ctx.run_id, "task.log", "Writing hidden feature tests from the spec only", task_id=task_id)
            res = gw.complete("tests.v1", model=model, run_id=ctx.run_id, task_id=task_id, purpose="tests",
                              instruction=art.instruction, api=render_api(ctx.repo_dir, files),
                              style_example=context["tests"]["style_example"], feedback=feedback.get("tests", ""))
            blocks = extract_blocks(res.text, "file")
            text = blocks[0]["content"] if blocks else res.text
            text = text.strip().removeprefix("```python").removesuffix("```").strip() + "\n"
            problems = validate_test_module(text)
            if problems:
                raise GenerationError("; ".join(problems))
            art.test_feature = text

        if "solution" in regen or not art.solution_patch:
            bus.emit(ctx.run_id, "task.log", "Writing the reference solution", task_id=task_id)
            res = gw.complete("solution.v1", model=model, run_id=ctx.run_id, task_id=task_id, purpose="solution",
                              repo=repo, instruction=art.instruction, sources=sources,
                              feedback=feedback.get("solution", ""))
            scratch = ctx.task_dir(task_id) / "scratch"
            art.solution_patch = patch_from_edits(ctx, scratch, res.text)

        art.save(ctx.task_dir(task_id) / f"attempt_{attempt}")
        return art


def solver_patch(ctx: RunContext, task_id: str, instruction: str, candidate: dict[str, Any],
                 gateway: LLMGateway | None = None) -> str:
    """Independent spec-blind second solver: sees instruction.md + base source only."""
    gw = gateway or LLMGateway()
    files = relevant_files(ctx, candidate)
    res = gw.complete("solver.v1", model=ctx.opt("model_solver", settings.model_solver), run_id=ctx.run_id,
                      task_id=task_id, purpose="second_solver", repo=ctx.adapter.slug, instruction=instruction,
                      sources=render_sources(ctx.repo_dir, files))
    scratch = ctx.task_dir(task_id) / "solver_scratch"
    try:
        return patch_from_edits(ctx, scratch, res.text)
    finally:
        if scratch.exists():
            git_service.git("worktree", "remove", "--force", str(scratch), cwd=ctx.mirror_dir, check=False)
            shutil.rmtree(scratch, ignore_errors=True)

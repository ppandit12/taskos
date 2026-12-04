"""Harbor 0.25.x adapter. Harbor is the source of truth for NOP / Oracle rewards.

Verified against harbor==0.25.0 source:
  * `harbor run -p <task_dir> -a nop|oracle -k <attempts> -o <jobs_dir> -y -q`
  * each trial writes <jobs_dir>/<job>/<trial>/result.json with
    verifier_result.rewards.reward and exception_info
  * the verifier's /logs/verifier is downloaded to <trial>/verifier/
"""

from __future__ import annotations

import asyncio
import importlib.metadata
import json
import os
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from backend.core.config import settings


@dataclass
class TrialOutcome:
    trial_name: str
    reward: float | None
    exception: str | None
    grading: dict[str, Any] = field(default_factory=dict)
    trial_dir: str = ""


@dataclass
class HarborRun:
    agent: str
    command: list[str]
    returncode: int
    duration_sec: float
    trials: list[TrialOutcome]
    log_path: str
    jobs_dir: str

    @property
    def rewards(self) -> list[float | None]:
        return [t.reward for t in self.trials]


def harbor_version() -> str | None:
    try:
        return importlib.metadata.version("harbor")
    except importlib.metadata.PackageNotFoundError:
        return None


def harbor_check() -> tuple[bool, str]:
    v = harbor_version()
    if v is None:
        return False, 'Harbor not installed: pip install "harbor==0.25.*"'
    if not v.startswith("0.25."):
        return False, f'Harbor {v} installed; event requires 0.25.x: pip install "harbor==0.25.*"'
    try:
        proc = subprocess.run([*settings.harbor_cmd, "--help"], capture_output=True, text=True, timeout=60,
                              encoding="utf-8", errors="replace", env={**os.environ, "PYTHONIOENCODING": "utf-8"})
        if proc.returncode != 0:
            return False, f"Harbor {v} installed but CLI failed: {proc.stderr.strip()[-200:]}"
    except Exception as exc:  # pragma: no cover
        return False, f"Harbor CLI failed: {exc}"
    return True, f"Harbor {v}"


def parse_jobs_dir(jobs_dir: Path) -> list[TrialOutcome]:
    trials = []
    for result_file in sorted(jobs_dir.rglob("result.json")):
        try:
            data = json.loads(result_file.read_text(encoding="utf-8"))
        except Exception:
            continue
        if "trial_name" not in data:
            continue  # job-level result
        reward = None
        vr = data.get("verifier_result") or {}
        rewards = vr.get("rewards") or {}
        if "reward" in rewards and rewards["reward"] is not None:
            reward = float(rewards["reward"])
        exc = data.get("exception_info")
        grading_file = result_file.parent / "verifier" / "grading.json"
        grading = {}
        if grading_file.exists():
            try:
                grading = json.loads(grading_file.read_text(encoding="utf-8"))
            except Exception:
                pass
        trials.append(TrialOutcome(
            trial_name=data["trial_name"], reward=reward,
            exception=(f"{exc.get('exception_type')}: {exc.get('exception_message')}"[:2000] if exc else None),
            grading=grading, trial_dir=str(result_file.parent),
        ))
    return trials


async def run_harbor(task_dir: Path, agent: str, out_dir: Path, attempts: int = 1,
                     timeout: float = 3600, keep_env: bool = False) -> HarborRun:
    out_dir.mkdir(parents=True, exist_ok=True)
    cmd = [*settings.harbor_cmd, "run", "-p", str(task_dir), "-a", agent, "-k", str(attempts),
           "-n", str(min(attempts, 3)), "-o", str(out_dir), "-y", "-q"]
    if keep_env:
        cmd.append("--no-delete")
    t0 = time.monotonic()
    proc = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.PIPE,
                                                stderr=asyncio.subprocess.STDOUT,
                                                env={**os.environ, "PYTHONIOENCODING": "utf-8"})
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), timeout=timeout)
        rc = proc.returncode
    except asyncio.TimeoutError:
        proc.kill()
        out, _ = await proc.communicate()
        rc = -9
    log_path = out_dir / f"harbor_{agent}.log"
    log_path.write_text((out or b"").decode("utf-8", errors="replace"), encoding="utf-8")
    shown = ["harbor", *cmd[len(settings.harbor_cmd):]]
    return HarborRun(agent=agent, command=shown, returncode=rc or 0, duration_sec=time.monotonic() - t0,
                     trials=parse_jobs_dir(out_dir), log_path=str(log_path), jobs_dir=str(out_dir))

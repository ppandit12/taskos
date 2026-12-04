"""Standalone operations used by `taskos validate` and `taskos fixture`:
validate any Harbor task folder, and build the hand-written smoke-test fixture
(milestone 1: one manual task that must give NOP 0.0 / Oracle 1.0)."""

from __future__ import annotations

import json
import shutil
import tomllib
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.core.config import ROOT, settings
from backend.pipeline import packager
from backend.pipeline.analyzer import BASELINE_SCRIPT
from backend.pipeline.validator import FEATURE_FILE, OK_P2P, PRECHECK_SCRIPT, _load_results
from backend.services import docker_service, git_service, harbor_service
from backend.services.adapter import load_adapter

FIXTURE_SRC = ROOT / "fixtures" / "manual_task"
FIXTURE_OUT = ROOT / "fixtures" / "harbor_task_click_intrange_step"


async def validate_task_dir(task_dir: Path, repeats: int = 1, out_dir: Path | None = None) -> dict[str, Any]:
    task_dir = task_dir.resolve()
    out_dir = out_dir or settings.reports_dir / "validate" / f"{task_dir.name}_{datetime.now():%Y%m%d_%H%M%S}"
    out_dir.mkdir(parents=True, exist_ok=True)
    report: dict[str, Any] = {"task_dir": str(task_dir), "started_at": datetime.now(timezone.utc).isoformat(),
                              "harbor_version": harbor_service.harbor_version(), "repeats": repeats}
    problems = packager.check_structure(task_dir)
    report["structure_problems"] = problems
    try:
        meta = tomllib.loads((task_dir / "task.toml").read_text(encoding="utf-8")).get("metadata", {})
        report["base_commit"] = meta.get("base_commit")
    except Exception:
        pass
    for agent, expected in (("nop", 0.0), ("oracle", 1.0)):
        hr = await harbor_service.run_harbor(task_dir, agent, out_dir / agent, attempts=repeats)
        report[agent] = {
            "command": " ".join(hr.command), "rewards": hr.rewards, "expected": expected,
            "passed": len(hr.rewards) == repeats and all(r == expected for r in hr.rewards),
            "duration_sec": round(hr.duration_sec, 1), "log": hr.log_path,
            "trials": [{"trial": t.trial_name, "reward": t.reward, "exception": t.exception,
                        "grading": {k: v for k, v in t.grading.items() if k not in ("regressions",)}} for t in hr.trials],
        }
    report["accepted"] = not problems and report["nop"]["passed"] and report["oracle"]["passed"]
    (out_dir / "validation_report.json").write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    report["report_path"] = str(out_dir / "validation_report.json")
    return report


async def build_fixture(base_ref: str = "8.5.1") -> dict[str, Any]:
    """Package fixtures/manual_task as a Harbor task. FAIL_TO_PASS / PASS_TO_PASS are derived
    by actually running the tests in the task's Linux container (Docker required)."""
    adapter = load_adapter("click")
    mirror = settings.workspace_dir / "mirrors" / "click"
    git_service.ensure_mirror(adapter.url, mirror)
    sha = git_service.resolve_sha(mirror, base_ref)
    repo = settings.workspace_dir / "fixture_repo"
    git_service.make_worktree(mirror, sha, repo)
    patch = (FIXTURE_SRC / "solution" / "solution.patch").read_text(encoding="utf-8")
    ok, err = git_service.apply_check(repo, patch)
    if not ok:
        raise RuntimeError(f"fixture patch does not apply to {sha}: {err}")
    common = dict(adapter=adapter, base_commit=sha, base_ref=base_ref, task_name="taskos/click-intrange-step",
                  title="Add a step constraint to click.IntRange", category="parameter_processing",
                  difficulty="medium", instruction=(FIXTURE_SRC / "instruction.md").read_text(encoding="utf-8"),
                  test_feature=(FIXTURE_SRC / "tests" / "test_feature.py").read_text(encoding="utf-8"),
                  solution_patch=patch, regression_tests_src=repo / adapter.tests_dir, run_id="manual-fixture",
                  candidate_id="manual")
    staging = packager.build_task_dir(settings.runs_dir / "_fixture" / "staging", fail_to_pass=[], pass_to_pass=[], **common)

    ok_docker, msg = docker_service.docker_available()
    if not ok_docker:
        raise RuntimeError(f"Docker is required to derive the test lists in Linux: {msg}")
    tag = docker_service.image_tag_for(packager.render_dockerfile(adapter, sha), "click")
    env_dir = settings.runs_dir / "_fixture" / "environment"
    env_dir.mkdir(parents=True, exist_ok=True)
    (env_dir / "Dockerfile").write_text(packager.render_dockerfile(adapter, sha), encoding="utf-8")
    await docker_service.ensure_image(env_dir, tag, log_path=env_dir / "build.log")

    base_out = settings.runs_dir / "_fixture" / "baseline"
    shutil.rmtree(base_out, ignore_errors=True)
    base_out.mkdir(parents=True)
    await docker_service.run_script(tag, BASELINE_SCRIPT, mounts=[(packager.TEMPLATES, "/plugin", True),
                                                                   (base_out, "/out", False)])
    baseline = _load_results(base_out / "baseline.json") or {}
    failing = [k for k, v in baseline.items() if v in ("failed", "error", "collection_error")]
    if failing:
        raise RuntimeError(f"baseline not green in Docker: {failing[:5]}")
    p2p = sorted(k for k, v in baseline.items() if v == "passed")

    work = settings.runs_dir / "_fixture" / "work"
    out = settings.runs_dir / "_fixture" / "out"
    for d in (work, out):
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
    (work / "candidate.patch").write_text(patch, encoding="utf-8", newline="\n")
    await docker_service.run_script(tag, PRECHECK_SCRIPT, mounts=[(staging / "tests", "/tests", True),
                                                                   (work, "/work", True), (out, "/out", False)])
    base_f = _load_results(out / "base_feature.json") or {}
    solved = _load_results(out / "solved.json") or {}
    feature = sorted(k for k in solved if k.startswith(FEATURE_FILE + "::"))
    broken = [k for k in feature if solved[k] != "passed"]
    regressions = [k for k in p2p if solved.get(k) not in OK_P2P]
    f2p = [k for k in feature if solved[k] == "passed" and base_f.get(k) != "passed"]
    feature_p2p = [k for k in feature if solved[k] == "passed" and base_f.get(k) == "passed"]
    if broken or regressions or not f2p:
        raise RuntimeError(f"fixture precheck failed: broken={broken[:5]} regressions={regressions[:5]} f2p={len(f2p)}")
    pkg = packager.build_task_dir(FIXTURE_OUT, fail_to_pass=f2p, pass_to_pass=sorted(set(p2p) | set(feature_p2p)), **common)
    return {"task_dir": str(pkg), "base_commit": sha, "f2p": len(f2p), "p2p": len(p2p) + len(feature_p2p),
            "problems": packager.check_structure(pkg)}

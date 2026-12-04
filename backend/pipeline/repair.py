"""Repair controller: turns a validation Failure into targeted regeneration feedback.

The test author never receives solution code: when tests are at fault it receives only
spec-level guidance (from triage or mutation hints) plus its own failing test output.
"""

from __future__ import annotations

import json
from typing import Any

from backend.core.config import settings
from backend.core.database import RepairAttempt, db, new_id
from backend.core.events import bus
from backend.pipeline.context import RunContext
from backend.pipeline.generator import Artifacts
from backend.pipeline.validator import Failure
from backend.services.llm_gateway import LLMGateway

NON_REPAIRABLE = {"upstream_leak"}


def plan_repair(ctx: RunContext, task_id: str, attempt: int, failure: Failure, art: Artifacts | None,
                gateway: LLMGateway | None = None) -> dict[str, str] | None:
    """Return generator feedback, or None if the failure cannot be repaired."""
    gw = gateway or LLMGateway()
    cat = failure.category
    fb: dict[str, Any]
    if cat in NON_REPAIRABLE:
        fb = None
    elif cat == "generation_error":
        target = "tests" if "test" in failure.message.lower() else "solution"
        fb = {"regenerate": target, target: f"The previous output was unusable: {failure.message}"}
    elif cat in ("apply_failed", "solution_scope"):
        fb = {"regenerate": "solution", "solution": f"{failure.message}\n{failure.evidence[:3000]}\n"
              "Make SEARCH blocks copy the current file text exactly and only edit library source."}
    elif cat == "regressions":
        fb = {"regenerate": "solution", "solution": "Your change broke existing tests (backwards compatibility "
              f"is required):\n{failure.evidence}"}
    elif cat == "too_few_fail_to_pass":
        fb = {"regenerate": "tests", "tests": f"{failure.message}. Every test must exercise the NEW behaviour "
              f"so that it fails on the current code.\n{failure.evidence}"}
    elif cat in ("feature_tests_fail_with_solution", "harbor_oracle"):
        fb = _triage(ctx, task_id, failure, art, gw)
    elif cat == "harbor_nop":
        fb = {"regenerate": "tests", "tests": "Some feature tests passed on the untouched code under Harbor. "
              f"Make each test depend on the new behaviour.\n{test_side_only(failure.evidence)}"}
    elif cat == "mutation_low":
        hints = []
        if art is not None:
            try:
                data, _ = gw.complete_json("mutation_hints.v1", model=settings.model_fast, run_id=ctx.run_id,
                                           task_id=task_id, purpose="mutation_hints", instruction=art.instruction,
                                           mutants=failure.evidence)
                hints = data.get("hints", [])
            except Exception:
                hints = []
        fb = {"regenerate": "tests", "tests": "The tests are too weak: some incorrect implementations still pass. "
              "Add precise assertions for these behaviours:\n- " + "\n- ".join(hints or ["boundary values and exact results"])}
    elif cat == "solver_spec_ambiguous":
        fb = {"regenerate": "spec", "spec": "An independent implementer misread the specification. Make it "
              f"unambiguous. Clarifications to include:\n{failure.evidence or failure.message}"}
    elif cat == "harbor_null":
        fb = {"regenerate": "none", "note": "environment error; re-validating unchanged artifacts"}
    else:  # structure / unknown
        fb = {"regenerate": "spec,tests,solution", "spec": failure.message}

    with db() as s:
        s.add(RepairAttempt(id=new_id("rep"), task_id=task_id, attempt_number=attempt, failure_reason=
                            f"[{cat}] {failure.message}", action=(fb or {}).get("regenerate", "reject"),
                            repair_log=json.dumps({"feedback": fb, "evidence": failure.evidence[:6000]}, default=str)))
    bus.emit(ctx.run_id, "task.repair",
             f"Check failed ({cat}): {failure.message[:200]} -> "
             + (f"regenerating {fb['regenerate']}" if fb else "cannot repair"),
             task_id=task_id, level="warning", payload={"category": cat, "attempt": attempt})
    return fb


def test_side_only(evidence: str, limit: int = 4000) -> str:
    """Keep test names, test-file frames and assertion lines; drop library (solution) frames."""
    keep, in_test_frame = [], False
    for line in evidence.splitlines():
        if line.startswith("### "):
            keep.append(line)
            in_test_frame = True
            continue
        if line.startswith(("src/", "/app/src/")) or "/site-packages/" in line:
            in_test_frame = False
        if line.startswith("tests/") or "test_taskos_feature.py" in line:
            in_test_frame = True
        if line.startswith("E ") or (in_test_frame and not line.startswith(("src/", "/app/src"))):
            keep.append(line)
    return "\n".join(keep)[:limit]


def _triage(ctx: RunContext, task_id: str, failure: Failure, art: Artifacts | None, gw: LLMGateway) -> dict[str, str]:
    if art is None:
        return {"regenerate": "tests,solution"}
    try:
        verdict, _ = gw.complete_json("triage.v1", model=settings.model_strong, run_id=ctx.run_id, task_id=task_id,
                                      purpose="triage", instruction=art.instruction, tests=art.test_feature,
                                      patch=art.solution_patch[:30000], failures=failure.evidence)
    except Exception as exc:
        verdict = {"verdict": "solution_wrong", "explanation": f"triage failed: {exc}"}
    v = verdict.get("verdict")
    own_output = f"Your tests failed against a candidate implementation:\n{test_side_only(failure.evidence)}"
    if v == "tests_wrong":
        return {"regenerate": "tests", "tests": f"{verdict.get('guidance_for_tests', '')}\n\n{own_output}"}
    if v == "spec_ambiguous":
        return {"regenerate": "spec", "spec": verdict.get("spec_clarifications") or verdict.get("explanation", "")}
    return {"regenerate": "solution", "solution": f"{verdict.get('guidance_for_solution', '')}\n\nFailing tests:\n"
            f"{failure.evidence[:5000]}"}

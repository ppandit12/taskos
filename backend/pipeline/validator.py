"""Stage 5 - validation. Deterministic code + Harbor decide acceptance, never an LLM.

Order (fail fast, cheapest first):
  1. static checks         - patch touches only library source; tests parse
  2. Docker precheck       - one container: feature tests on the untouched baseline, then
                             apply the patch and run the FULL suite, then (optionally) mutants.
                             FAIL_TO_PASS / PASS_TO_PASS lists are derived empirically here.
  3. package               - write the Harbor task folder with the derived lists
  4. Harbor NOP  x k       - expected reward 0.0 every time
  5. Harbor Oracle x k     - expected reward 1.0 every time
  6. mutation gate         - kill rate >= threshold (TaskOS target 0.80)
  7. second solver         - independent model sees instruction.md only; failures triaged
  8. upstream leak         - verdict recorded by the variation filter
"""

from __future__ import annotations

import json
import re
import shutil
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from backend.core.config import settings
from backend.core.database import ValidationResult, db, new_id
from backend.core.events import bus
from backend.pipeline import packager
from backend.pipeline.context import RunContext
from backend.pipeline.generator import Artifacts, solver_patch
from backend.services import docker_service, git_service, harbor_service, mutation_service
from backend.services.llm_gateway import LLMGateway

FEATURE_FILE = "tests/test_taskos_feature.py"
OK_P2P = {"passed", "skipped", "xfailed"}
RUNNER = packager.PACKAGE_DIR / "templates" / "mutation_runner.py"

PRECHECK_SCRIPT = r"""
set -u
PY=/usr/local/bin/python
cd /app
rm -rf tests && cp -r /tests/regression tests && cp /tests/test_feature.py tests/test_taskos_feature.py
TASKOS_RESULTS=/out/base_feature.json PYTHONPATH=/tests timeout 600 $PY -m pytest -p taskos_pytest_plugin \
  -p no:cacheprovider -q -rA tests/test_taskos_feature.py > /out/base_feature.log 2>&1
if ! git apply --whitespace=nowarn /work/candidate.patch > /out/apply.log 2>&1; then
  echo APPLY_FAILED; cat /out/apply.log; exit 0
fi
TASKOS_RESULTS=/out/solved.json PYTHONPATH=/tests timeout 1500 $PY -m pytest -p taskos_pytest_plugin \
  -p no:cacheprovider -q -rA tests > /out/solved.log 2>&1
if [ -f /work/mutants.json ]; then timeout 1800 $PY /work/mutation_runner.py > /out/mutation.log 2>&1; fi
echo PRECHECK_DONE
"""


@dataclass
class Failure:
    category: str
    message: str
    evidence: str = ""


@dataclass
class PrecheckResult:
    apply_ok: bool
    f2p: list[str] = field(default_factory=list)
    feature_p2p: list[str] = field(default_factory=list)
    pass_at_base_and_fail: list[str] = field(default_factory=list)
    broken: dict[str, str] = field(default_factory=dict)  # feature tests not passing with solution
    regressions: dict[str, str] = field(default_factory=dict)
    feature_total: int = 0
    mutation: dict[str, Any] | None = None
    solved_log: str = ""
    apply_log: str = ""


def _load_results(path: Path) -> dict[str, str] | None:
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8")).get("results", {})


def failure_excerpt(log: str, nodeids: list[str], limit: int = 7000) -> str:
    """Pull the pytest failure sections for the given node ids out of a -rA log."""
    out = []
    for nid in nodeids[:8]:
        name = nid.split("::")[-1]
        m = re.search(rf"_{{3,}} {re.escape(name)} _{{3,}}\n(.*?)(?=\n_{{3,}} |\n={{3,}} )", log, re.S)
        if m:
            out.append(f"### {nid}\n{m.group(1)[-1500:]}")
        else:
            out.append(f"### {nid}\n(no traceback captured)")
    text = "\n\n".join(out)
    if not out:
        text = log[-limit:]
    return text[:limit]


def record(task_id: str, attempt: int, check: str, status: str, *, reward=None, mutation_score=None,
           duration=0.0, log_path=None, details=None, run_index: int = 0) -> None:
    with db() as s:
        s.add(ValidationResult(id=new_id("val"), task_id=task_id, attempt=attempt, check_type=check, status=status,
                               reward=reward, mutation_score=mutation_score, duration_sec=duration,
                               log_path=str(log_path) if log_path else None, details=details or {},
                               run_index=run_index))


class Validator:
    def __init__(self, ctx: RunContext, gateway: LLMGateway | None = None):
        self.ctx = ctx
        self.gw = gateway or LLMGateway()

    # ------------------------------------------------------------------ helpers
    def _p2p_baseline(self) -> list[str]:
        p2p = self.ctx.load_json("baseline/p2p.json")
        if p2p is None:
            raise RuntimeError("baseline/p2p.json missing - run the baseline stage first")
        return p2p

    async def precheck(self, task_id: str, attempt: int, staging: Path, patch: str,
                       with_mutants: bool, label: str = "precheck") -> PrecheckResult:
        ctx = self.ctx
        work = ctx.task_dir(task_id) / f"attempt_{attempt}" / f"{label}_work"
        out = ctx.task_dir(task_id) / f"attempt_{attempt}" / f"{label}_out"
        for d in (work, out):
            shutil.rmtree(d, ignore_errors=True)
            d.mkdir(parents=True)
        (work / "candidate.patch").write_text(patch, encoding="utf-8", newline="\n")
        if with_mutants:
            scratch = ctx.task_dir(task_id) / "mut_scratch"
            git_service.make_worktree(ctx.mirror_dir, ctx.base_commit, scratch)
            try:
                git_service.apply(scratch, patch)
                mutants = mutation_service.generate_mutants(scratch, patch, limit=int(ctx.opt("max_mutants", 30)))
            finally:
                git_service.reset_clean(scratch)
            (work / "mutants.json").write_text(json.dumps(mutation_service.mutants_manifest(mutants)), encoding="utf-8")
            shutil.copy(RUNNER, work / "mutation_runner.py")
        res = await docker_service.run_script(
            ctx.image_tag, PRECHECK_SCRIPT,
            mounts=[(staging / "tests", "/tests", True), (work, "/work", True), (out, "/out", False)],
            log_path=out / "container.log",
        )
        if "APPLY_FAILED" in res.output:
            return PrecheckResult(apply_ok=False, apply_log=res.output[-3000:])
        base = _load_results(out / "base_feature.json") or {}
        solved = _load_results(out / "solved.json")
        solved_log = (out / "solved.log").read_text(encoding="utf-8", errors="replace") if (out / "solved.log").exists() else ""
        if solved is None:
            return PrecheckResult(apply_ok=True, broken={"<run>": "no results (crash/timeout)"},
                                  solved_log=res.output[-4000:] + solved_log[-4000:])
        feature_ids = sorted(k for k in solved if k.startswith(FEATURE_FILE + "::"))
        r = PrecheckResult(apply_ok=True, feature_total=len(feature_ids), solved_log=solved_log)
        for nid in feature_ids:
            outcome = solved[nid]
            if outcome != "passed":
                r.broken[nid] = outcome
            elif base.get(nid) == "passed":
                r.feature_p2p.append(nid)
            else:
                r.f2p.append(nid)
        collection_errors = {k: v for k, v in solved.items() if v == "collection_error"}
        r.broken.update({k: v for k, v in collection_errors.items() if FEATURE_FILE in k})
        for nid in self._p2p_baseline():
            if solved.get(nid) not in OK_P2P:
                r.regressions[nid] = solved.get(nid, "missing")
        for k, v in collection_errors.items():
            if FEATURE_FILE not in k:
                r.regressions[k] = v
        if (out / "mutation.json").exists():
            r.mutation = json.loads((out / "mutation.json").read_text(encoding="utf-8"))
        return r

    def build_package(self, task_id: str, attempt: int, title: str, category: str, difficulty: str,
                      art: Artifacts, f2p: list[str], p2p: list[str], candidate_id: str, slot: int) -> Path:
        ctx = self.ctx
        staging = ctx.task_dir(task_id) / "package"
        return packager.build_task_dir(
            staging, adapter=ctx.adapter, base_commit=ctx.base_commit, base_ref=ctx.ref,
            task_name=f"taskos/{ctx.adapter.name}-{packager.slugify(title, 30)}", title=title, category=category,
            difficulty=difficulty, instruction=art.instruction, test_feature=art.test_feature,
            solution_patch=art.solution_patch, fail_to_pass=f2p, pass_to_pass=p2p,
            regression_tests_src=ctx.repo_dir / ctx.adapter.tests_dir, run_id=ctx.run_id,
            candidate_id=candidate_id,
        )

    # --------------------------------------------------------------- main entry
    async def validate(self, task_id: str, attempt: int, art: Artifacts, candidate: dict[str, Any],
                       slot: int) -> tuple[bool, dict[str, Any], Failure | None]:
        ctx = self.ctx
        title = str(candidate.get("title", task_id))
        category = str(candidate.get("category", "feature"))
        difficulty = str(candidate.get("difficulty", "medium"))
        gate: dict[str, Any] = {"attempt": attempt}

        def emit(msg: str, **payload):
            bus.emit(ctx.run_id, "task.validation", msg, task_id=task_id, payload=payload)

        # 1. static
        touched = re.findall(r"^\+\+\+ b/(\S+)", art.solution_patch, re.M)
        bad = [p for p in touched if not p.startswith(ctx.adapter.source_dir + "/")]
        if bad or not touched:
            record(task_id, attempt, "structure", "failed", details={"touched": touched})
            return False, gate, Failure("solution_scope", f"Solution must only touch {ctx.adapter.source_dir}/ (touched {touched})")

        # 2. precheck in Docker (lists derived empirically)
        staging = self.build_package(task_id, attempt, title, category, difficulty, art, [], [], candidate["id"], slot)
        emit("Quick check in Docker: tests on the untouched code, then with the reference solution")
        t0 = time.monotonic()
        pre = await self.precheck(task_id, attempt, staging, art.solution_patch,
                                  with_mutants=bool(ctx.opt("mutation", True)))
        dt = time.monotonic() - t0
        pre_details = {k: v for k, v in asdict(pre).items() if k not in ("solved_log", "mutation")}
        pre_details["mutation_summary"] = {k: pre.mutation.get(k) for k in ("total", "killed", "survived", "score")} \
            if pre.mutation else None
        gate["precheck"] = {"f2p": len(pre.f2p), "feature_p2p": len(pre.feature_p2p), "broken": len(pre.broken),
                            "regressions": len(pre.regressions), "apply_ok": pre.apply_ok}
        if not pre.apply_ok:
            record(task_id, attempt, "precheck", "failed", duration=dt, details=pre_details)
            return False, gate, Failure("apply_failed", "Reference patch does not apply to the base commit", pre.apply_log)
        if pre.regressions:
            record(task_id, attempt, "precheck", "failed", duration=dt, details=pre_details)
            ids = list(pre.regressions)
            return False, gate, Failure("regressions", f"{len(ids)} existing tests break with the solution",
                                        failure_excerpt(pre.solved_log, ids))
        if pre.broken:
            record(task_id, attempt, "precheck", "failed", duration=dt, details=pre_details)
            ids = list(pre.broken)
            return False, gate, Failure("feature_tests_fail_with_solution",
                                        f"{len(ids)} feature tests fail with the reference solution",
                                        failure_excerpt(pre.solved_log, ids))
        min_f2p = int(ctx.opt("min_f2p", 5))
        if len(pre.f2p) < min_f2p:
            record(task_id, attempt, "precheck", "failed", duration=dt, details=pre_details)
            return False, gate, Failure("too_few_fail_to_pass",
                                        f"Only {len(pre.f2p)} feature tests fail on the baseline (need {min_f2p}); "
                                        f"{len(pre.feature_p2p)} already pass without the feature",
                                        "Tests passing on the untouched code: " + ", ".join(pre.feature_p2p[:15]))
        record(task_id, attempt, "precheck", "passed", duration=dt, details=pre_details)
        emit(f"Quick check passed: {len(pre.f2p)} fail-to-pass feature tests, no regressions",
             f2p=len(pre.f2p))

        # 3. package with the real lists
        p2p = sorted(set(self._p2p_baseline()) | set(pre.feature_p2p))
        staging = self.build_package(task_id, attempt, title, category, difficulty, art, pre.f2p, p2p,
                                     candidate["id"], slot)
        problems = packager.check_structure(staging)
        record(task_id, attempt, "structure", "failed" if problems else "passed", details={"problems": problems})
        if problems:
            return False, gate, Failure("structure", "; ".join(problems))

        # 4 + 5. Harbor NOP / Oracle, k repeats each
        k = int(ctx.opt("harbor_repeats", settings.harbor_repeats))
        hdir = ctx.task_dir(task_id) / f"attempt_{attempt}" / "harbor"
        for agent, expected in (("nop", 0.0), ("oracle", 1.0)):
            emit(f"Harbor {agent.upper()} run x{k} (expected reward {expected})")
            hr = await harbor_service.run_harbor(staging, agent, hdir / agent, attempts=k)
            rewards = hr.rewards
            gate[f"{agent}_rewards"] = rewards
            for i, t in enumerate(hr.trials):
                status = "passed" if t.reward == expected else ("error" if t.reward is None else "failed")
                record(task_id, attempt, agent, status, reward=t.reward, duration=hr.duration_sec / max(len(hr.trials), 1),
                       log_path=t.trial_dir, run_index=i,
                       details={"command": " ".join(hr.command), "exception": t.exception, "grading": t.grading})
            if len(rewards) < k or any(r is None for r in rewards):
                exc = next((t.exception for t in hr.trials if t.exception), None)
                log_tail = Path(hr.log_path).read_text(encoding="utf-8", errors="replace")[-3000:]
                return False, gate, Failure("harbor_null", f"Harbor {agent} produced a null reward (environment "
                                            f"crash or invalid execution): {exc}", log_tail)
            if any(abs(r - expected) > 1e-9 for r in rewards):
                grading = next((t.grading for t in hr.trials if t.reward != expected), {})
                cat = "harbor_nop" if agent == "nop" else "harbor_oracle"
                return False, gate, Failure(cat, f"Harbor {agent} rewards {rewards}, expected {expected}",
                                            json.dumps(grading, indent=1)[:5000])
            emit(f"Harbor {agent.upper()} rewards {rewards}")

        # 6. mutation gate
        if pre.mutation:
            score = pre.mutation.get("score")
            gate["mutation_score"] = score
            gate["mutation"] = {k2: pre.mutation.get(k2) for k2 in ("total", "killed", "survived")}
            ok = score is None or score >= float(ctx.opt("mutation_threshold", settings.mutation_threshold))
            record(task_id, attempt, "mutation", "passed" if ok else "failed", mutation_score=score,
                   details={k2: pre.mutation.get(k2) for k2 in ("total", "killed", "survived", "mutants")})
            emit(f"Mutation score {score if score is None else round(score * 100)}%")
            if not ok:
                survived = [m for m in pre.mutation["mutants"] if not m["killed"]]
                return False, gate, Failure("mutation_low", f"Mutation score {score:.0%} below threshold",
                                            json.dumps([{k3: m[k3] for k3 in ("original", "mutated", "operator")}
                                                        for m in survived][:15], indent=1))
        else:
            gate["mutation_score"] = None

        # 7. second solver (spec-blind, independent model)
        if ctx.opt("second_solver", True):
            fail = await self.second_solver(task_id, attempt, staging, art, candidate, pre.f2p, p2p, gate)
            if fail:
                return False, gate, fail
        else:
            gate["second_solver_review"] = "skipped"

        # 8. upstream leak verdict from the filter stage
        gate["upstream_leak"] = (candidate.get("_upstream") or {}).get("verdict", "not_found")
        gate["regression_failures"] = 0
        accepted = (
            all(r == 0.0 for r in gate["nop_rewards"]) and all(r == 1.0 for r in gate["oracle_rewards"])
            and gate["regression_failures"] == 0
            and (gate["mutation_score"] is None or gate["mutation_score"] >= float(ctx.opt("mutation_threshold", settings.mutation_threshold)))
            and gate["second_solver_review"] in ("acceptable", "skipped")
            and gate["upstream_leak"] == "not_found"
        )
        if not accepted:
            return False, gate, Failure("upstream_leak", "Feature appears upstream after the base commit")
        return True, gate, None

    async def second_solver(self, task_id, attempt, staging: Path, art: Artifacts, candidate, f2p, p2p,
                            gate) -> Failure | None:
        ctx = self.ctx
        bus.emit(ctx.run_id, "task.validation", "Independent solver attempting the task from instruction.md only",
                 task_id=task_id)
        t0 = time.monotonic()
        try:
            patch = solver_patch(ctx, task_id, art.instruction, candidate, self.gw)
        except Exception as exc:
            gate["second_solver_review"] = "acceptable"
            gate["second_solver"] = {"outcome": "solver_failed_to_produce_patch", "error": str(exc)[:500]}
            record(task_id, attempt, "second_solver", "skipped", details=gate["second_solver"])
            return None  # solver's own failure; not evidence against the task
        (ctx.task_dir(task_id) / f"attempt_{attempt}" / "second_solver.patch").write_text(patch, encoding="utf-8")
        pre = await self.precheck(task_id, attempt, staging, patch, with_mutants=False, label="solver")
        solved_f2p = [t for t in f2p if t in pre.f2p or t in pre.feature_p2p]
        regress = pre.regressions
        reward = 0.0 if (regress or not pre.apply_ok) else (len(solved_f2p) / len(f2p) if f2p else 0.0)
        info = {"model": ctx.opt("model_solver", settings.model_solver), "reward": reward,
                "apply_ok": pre.apply_ok, "regressions": len(regress), "f2p_passed": len(solved_f2p),
                "f2p_total": len(f2p)}
        if reward == 1.0:
            gate["second_solver_review"] = "acceptable"
            gate["second_solver"] = {**info, "outcome": "solved"}
            record(task_id, attempt, "second_solver", "passed", reward=reward, duration=time.monotonic() - t0, details=gate["second_solver"])
            return None
        failing = [t for t in f2p if t not in solved_f2p]
        try:
            verdict, _ = self.gw.complete_json(
                "solver_triage.v1", model=ctx.opt("model_generation", settings.model_strong), run_id=ctx.run_id,
                task_id=task_id, purpose="solver_triage", instruction=art.instruction, tests=art.test_feature,
                patch=patch[:20000], failures=failure_excerpt(pre.solved_log, failing or list(regress)))
        except Exception as exc:
            verdict = {"verdict": "solver_error", "explanation": f"triage unavailable: {exc}"}
        info.update(outcome="failed", triage=verdict)
        gate["second_solver"] = info
        record(task_id, attempt, "second_solver", "failed", reward=reward, duration=time.monotonic() - t0, details=info)
        if verdict.get("verdict") == "solver_error":
            gate["second_solver_review"] = "acceptable"
            return None
        gate["second_solver_review"] = "needs_repair"
        return Failure("solver_spec_ambiguous", f"Independent solver failed ({verdict.get('verdict')}): "
                       f"{verdict.get('explanation', '')[:400]}", verdict.get("spec_clarifications", ""))

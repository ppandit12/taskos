"""The one orchestration engine shared by the CLI and the API (blueprint §5.1).

Owns run lifecycle, stage sequencing, the per-task state machine, retry/repair policy,
bounded concurrency, budget/time limits, cancellation and resume. Every stage marks
completion durably in runs.completed_stages; resume skips completed stages and continues
tasks from their last persisted attempt (LLM responses are cached by prompt hash).
"""

from __future__ import annotations

import asyncio
import time
import traceback
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

from backend.core.config import settings
from backend.core.database import Candidate, Run, Task, db, new_id
from backend.core.events import bus
from backend.core.state_machine import TERMINAL, TaskState, transition
from backend.pipeline import analyzer, ideator, packager, variation_filter
from backend.pipeline.context import Cancelled, RunContext, StageFailed
from backend.pipeline.generator import Artifacts, GenerationError, Generator
from backend.pipeline.repair import plan_repair
from backend.pipeline.validator import Failure, Validator
from backend.services import report_service
from backend.services.adapter import load_adapter
from backend.services.llm_gateway import BudgetExceeded, LLMError, LLMGateway

STAGES = ["prepare", "analyze", "baseline", "ideate", "filter", "build", "package", "report"]
STAGE_LABELS = {
    "prepare": "Preparing project", "analyze": "Studying code", "baseline": "Running original tests",
    "ideate": "Creating task ideas", "filter": "Selecting distinct ideas", "build": "Building & checking tasks",
    "package": "Packaging accepted tasks", "report": "Writing evidence report",
}
DEFAULT_OPTIONS: dict[str, Any] = {
    "n_tasks": 5, "candidate_pool": 18, "harbor_repeats": 3, "mutation": True, "mutation_threshold": 0.80,
    "second_solver": True, "concurrency": 2, "max_minutes": 360, "min_f2p": 5, "max_mutants": 30,
}


class TimeLimit(RuntimeError):
    pass


_active: dict[str, asyncio.Task] = {}


def create_run(repository: str, ref: str | None = None, options: dict[str, Any] | None = None,
               budget_usd: float = 25.0) -> str:
    adapter = load_adapter(repository)  # validates the allowlist
    opts = {**DEFAULT_OPTIONS, **{k: v for k, v in (options or {}).items() if v is not None}}
    run_id = new_id("run")
    with db() as s:
        s.add(Run(id=run_id, repository=adapter.name, ref=ref or adapter.default_ref, settings=opts,
                  budget_usd=budget_usd, status="queued", stage="queued", completed_stages={}))
    bus.emit(run_id, "run.created", f"Run created for {adapter.slug} @ {ref or adapter.default_ref}",
             payload={"options": opts, "budget_usd": budget_usd})
    return run_id


def start_background(run_id: str) -> None:
    """Launch (or relaunch) a run on the current event loop; survives browser disconnects."""
    if run_id in _active and not _active[run_id].done():
        return
    _active[run_id] = asyncio.get_running_loop().create_task(execute(run_id))


def is_active(run_id: str) -> bool:
    return run_id in _active and not _active[run_id].done()


def request_cancel(run_id: str) -> None:
    with db() as s:
        run = s.get(Run, run_id)
        if run:
            run.cancel_requested = 1
    bus.emit(run_id, "log", "Cancellation requested; stopping after the current step", level="warning")


def _set_run(run_id: str, **fields) -> None:
    with db() as s:
        run = s.get(Run, run_id)
        for k, v in fields.items():
            setattr(run, k, v)


def _mark_stage(run_id: str, stage: str) -> None:
    with db() as s:
        run = s.get(Run, run_id)
        done = dict(run.completed_stages or {})
        done[stage] = datetime.now(timezone.utc).isoformat()
        run.completed_stages = done


async def execute(run_id: str, gateway: LLMGateway | None = None) -> str:
    gateway = gateway or LLMGateway()
    ctx = RunContext.load(run_id)
    with db() as s:
        run = s.get(Run, run_id)
        resumed = bool(run.completed_stages)
        run.cancel_requested = 0
        run.status = "running"
        run.error = None
        done = dict(run.completed_stages or {})
    if resumed:
        bus.emit(run_id, "run.resumed", f"Resuming; completed stages: {', '.join(done) or 'none'}")
    started = time.monotonic()
    deadline = started + 60 * float(ctx.opt("max_minutes", 360))

    try:
        for stage in STAGES:
            ctx.check_cancel()
            if stage in done:
                continue
            _set_run(run_id, stage=stage)
            bus.emit(run_id, "run.stage", STAGE_LABELS[stage], stage=stage, payload={"stage": stage, "index": STAGES.index(stage)})
            if stage == "prepare":
                await asyncio.to_thread(analyzer.prepare, ctx)
            elif stage == "analyze":
                await asyncio.to_thread(analyzer.analyze, ctx)
            elif stage == "baseline":
                await analyzer.baseline(ctx)
            elif stage == "ideate":
                await asyncio.to_thread(ideator.ideate, ctx, gateway)
            elif stage == "filter":
                await asyncio.to_thread(variation_filter.run_filter, ctx, gateway)
            elif stage == "build":
                await _build(ctx, gateway, deadline)
            elif stage == "package":
                await asyncio.to_thread(_package, ctx)
            elif stage == "report":
                await asyncio.to_thread(report_service.build_report, run_id)
            _mark_stage(run_id, stage)
        with db() as s:
            accepted = s.query(Task).filter_by(run_id=run_id, state=TaskState.PACKAGED.value).count()
        n = int(ctx.opt("n_tasks", 5))
        status = "completed" if accepted >= n else "completed_partial"
        _set_run(run_id, status=status, stage="done", completed_at=datetime.now(timezone.utc))
        bus.emit(run_id, "run.completed", f"Run finished: {accepted}/{n} tasks accepted and packaged",
                 payload={"accepted": accepted, "n_tasks": n, "status": status})
        return status
    except Cancelled:
        _set_run(run_id, status="cancelled")
        bus.emit(run_id, "run.cancelled", "Run cancelled; resume to continue from the last completed step", level="warning")
        return "cancelled"
    except (BudgetExceeded, TimeLimit) as exc:
        _set_run(run_id, status="paused", error=str(exc))
        bus.emit(run_id, "run.failed", f"Run paused: {exc}. Raise the limit and resume.", level="warning")
        await _safe_report(run_id)
        return "paused"
    except (StageFailed, LLMError) as exc:
        _set_run(run_id, status="failed", error=str(exc))
        bus.emit(run_id, "run.failed", str(exc), level="error")
        await _safe_report(run_id)
        return "failed"
    except Exception as exc:  # unexpected - keep the trace in the event log
        _set_run(run_id, status="failed", error=f"{type(exc).__name__}: {exc}")
        bus.emit(run_id, "run.failed", f"Unexpected error: {exc}", level="error",
                 payload={"traceback": traceback.format_exc()[-4000:]})
        await _safe_report(run_id)
        return "failed"


async def _safe_report(run_id: str) -> None:
    try:
        await asyncio.to_thread(report_service.build_report, run_id)
    except Exception:
        pass


# ------------------------------------------------------------------------------ build
def _ensure_tasks(ctx: RunContext) -> None:
    with db() as s:
        if s.query(Task).filter_by(run_id=ctx.run_id).count():
            return
        selected = s.query(Candidate).filter_by(run_id=ctx.run_id, filter_verdict="selected").all()
        selected.sort(key=lambda c: (c.scores or {}).get("slot", 99))
        for slot, c in enumerate(selected, 1):
            s.add(Task(id=new_id("task"), run_id=ctx.run_id, candidate_id=c.id, slot=slot, title=c.title,
                       state=TaskState.QUEUED.value, difficulty=str((c.data or {}).get("difficulty", "medium"))))


def _promote_reserve(ctx: RunContext, slot: int) -> str | None:
    with db() as s:
        reserves = s.query(Candidate).filter_by(run_id=ctx.run_id, filter_verdict="reserve").all()
        if not reserves:
            return None
        reserves.sort(key=lambda c: (c.scores or {}).get("reserve_rank", 99))
        c = reserves[0]
        c.filter_verdict = "promoted"
        c.rejection_reason = f"promoted to slot {slot} after a rejection"
        tid = new_id("task")
        s.add(Task(id=tid, run_id=ctx.run_id, candidate_id=c.id, slot=slot, title=c.title,
                   state=TaskState.QUEUED.value, difficulty=str((c.data or {}).get("difficulty", "medium"))))
        title = c.title
    bus.emit(ctx.run_id, "candidate.filtered", f"Promoted reserve '{title}' into slot {slot}", task_id=tid)
    return tid


async def _build(ctx: RunContext, gateway: LLMGateway, deadline: float) -> None:
    _ensure_tasks(ctx)
    n = int(ctx.opt("n_tasks", 5))
    sem = asyncio.Semaphore(int(ctx.opt("concurrency", settings.concurrency)))
    generator, validator = Generator(ctx, gateway), Validator(ctx, gateway)

    async def worker(task_id: str) -> None:
        async with sem:
            ok = await _process_task(ctx, task_id, generator, validator, gateway, deadline)
        if not ok:
            with db() as s:
                slot = s.get(Task, task_id).slot
                accepted = s.query(Task).filter(Task.run_id == ctx.run_id,
                                                Task.state.in_([TaskState.ACCEPTED.value, TaskState.PACKAGED.value])).count()
            if accepted < n:
                new = _promote_reserve(ctx, slot)
                if new:
                    pending.append(asyncio.create_task(worker(new)))

    with db() as s:
        open_tasks = [t.id for t in s.query(Task).filter_by(run_id=ctx.run_id).order_by(Task.slot).all()
                      if TaskState(t.state) not in TERMINAL and t.state != TaskState.ACCEPTED.value]
    pending: list[asyncio.Task] = [asyncio.create_task(worker(t)) for t in open_tasks]
    while pending:
        current = list(pending)
        pending.clear()
        results = await asyncio.gather(*current, return_exceptions=True)
        for r in results:
            if isinstance(r, BaseException):
                for p in pending:
                    p.cancel()
                raise r


def _candidate_dict(candidate_id: str) -> dict[str, Any]:
    with db() as s:
        c = s.get(Candidate, candidate_id)
        d = dict(c.data or {})
        d["id"] = c.id
        d["_upstream"] = (c.scores or {}).get("upstream", {})
        return d


async def _process_task(ctx: RunContext, task_id: str, generator: Generator, validator: Validator,
                        gateway: LLMGateway, deadline: float) -> bool:
    max_attempts = 1 + settings.max_repair_attempts
    with db() as s:
        t = s.get(Task, task_id)
        state, attempt, cand_id, slot = TaskState(t.state), t.attempt, t.candidate_id, t.slot
        feedback = (t.gate or {}).get("pending_feedback")
    candidate = _candidate_dict(cand_id)
    art = Artifacts.load(ctx.task_dir(task_id) / f"attempt_{attempt}") if attempt else None
    need_generate = state in (TaskState.QUEUED, TaskState.GENERATING, TaskState.REPAIRING) or art is None \
        or not art.complete()

    while True:
        ctx.check_cancel()
        if time.monotonic() > deadline:
            raise TimeLimit("configured run time limit reached")
        failure: Failure | None = None
        if need_generate:
            attempt += 1
            if attempt > max_attempts:
                transition(task_id, TaskState.REJECTED, f"Gave up after {max_attempts} attempts")
                return False
            transition(task_id, TaskState.GENERATING, f"Drafting task package (attempt {attempt})", attempt=attempt)
            try:
                art = await asyncio.to_thread(generator.generate, task_id, candidate, attempt, art, feedback)
            except GenerationError as exc:
                failure = Failure("generation_error", str(exc))
        if failure is None:
            transition(task_id, TaskState.VALIDATING, "Checking the task with Docker and Harbor")
            try:
                ok, gate, failure = await validator.validate(task_id, attempt, art, candidate, slot)
            except (LLMError, Cancelled, TimeLimit):
                raise
            except Exception as exc:
                ok, gate, failure = False, {"attempt": attempt}, Failure("harbor_null", f"validator error: {exc}",
                                                                          traceback.format_exc()[-3000:])
            with db() as s:
                s.get(Task, task_id).gate = gate
            if ok:
                transition(task_id, TaskState.ACCEPTED, "Passed all acceptance checks")
                return True
        assert failure is not None
        if attempt >= max_attempts:
            transition(task_id, TaskState.REJECTED, f"Not passed after {attempt} attempts: {failure.message[:160]}")
            return False
        transition(task_id, TaskState.REPAIRING, f"{failure.category}: {failure.message[:200]}")
        feedback = await asyncio.to_thread(plan_repair, ctx, task_id, attempt, failure, art, gateway)
        if feedback is None:
            transition(task_id, TaskState.REJECTED, f"Not repairable: {failure.message[:160]}")
            return False
        with db() as s:
            t = s.get(Task, task_id)
            t.gate = {**(t.gate or {}), "pending_feedback": feedback}
        need_generate = True


# ----------------------------------------------------------------------------- package
def _package(ctx: RunContext) -> None:
    out_root = settings.output_dir / ctx.run_id
    out_root.mkdir(parents=True, exist_ok=True)
    with db() as s:
        tasks = s.query(Task).filter(Task.run_id == ctx.run_id,
                                     Task.state.in_([TaskState.ACCEPTED.value, TaskState.PACKAGED.value])
                                     ).order_by(Task.slot).all()
        rows = [(t.id, t.slot, t.title) for t in tasks]
    exported = []
    for i, (tid, slot, title) in enumerate(rows, 1):
        staging = ctx.task_dir(tid) / "package"
        dest = out_root / f"task_{i:03d}_{packager.slugify(title, 32)}"
        evidence = report_service.task_evidence(tid)
        packager.export_task(staging, dest, {"base_commit": ctx.base_commit, "repository": ctx.adapter.url,
                                             "harbor": "0.25.x", **evidence})
        exported.append(dest)
        with db() as s:
            t = s.get(Task, tid)
            t.package_dir = str(dest)
        transition(tid, TaskState.PACKAGED, f"Exported to {dest.name}", package_dir=str(dest))
    bus.emit(ctx.run_id, "log", f"Exported {len(exported)} Harbor task folders to {out_root}", stage="package")
    report = report_service.build_report(ctx.run_id)
    zip_path = packager.zip_dir(exported, [report["json"], report["html"]], settings.output_dir / f"{ctx.run_id}.zip",
                                f"taskos_{ctx.run_id}")
    bus.emit(ctx.run_id, "log", f"Export archive: {zip_path}", stage="package", payload={"zip": str(zip_path)})

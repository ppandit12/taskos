"""FastAPI application: REST + Server-Sent Events. Same orchestrator as the CLI.

Run `taskos ui` (or `python -m uvicorn backend.api.main:app`). OpenAPI docs at /docs.
"""

from __future__ import annotations

import asyncio
import json
import tomllib
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from backend import __version__
from backend.core import orchestrator
from backend.core.config import ROOT, settings
from backend.core.database import Candidate, RepairAttempt, Run, RunEvent, Task, ValidationResult, db
from backend.core.events import bus, serialize_event
from backend.core.schemas import RunCreate, RunDetail, RunSummary, SystemCheck, TaskSummary, ValidationOut
from backend.core.state_machine import FRIENDLY, TaskState
from backend.services.adapter import APPROVED_REPOSITORIES, load_adapter
from backend.services.doctor import run_checks


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.ensure_dirs()
    # Runs left "running" by a crashed/stopped process become "interrupted" (resumable).
    with db() as s:
        for r in s.query(Run).filter(Run.status.in_(["running", "queued"])).all():
            r.status = "interrupted"
    yield


app = FastAPI(title="TaskOS API", version=__version__, lifespan=lifespan,
              description="Automated factory for Harbor-validated feature-development tasks (Innodata Track 1).")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["*"], allow_headers=["*"])


# ------------------------------------------------------------------------- helpers
def _run_summary(s, run: Run) -> dict[str, Any]:
    tasks = s.query(Task).filter_by(run_id=run.id).all()
    counts: dict[str, int] = {}
    for t in tasks:
        counts[t.state] = counts.get(t.state, 0) + 1
    return dict(
        id=run.id, repository=run.repository, ref=run.ref, base_commit=run.base_commit, status=run.status,
        stage=run.stage, stage_label=orchestrator.STAGE_LABELS.get(run.stage, run.stage),
        completed_stages=list((run.completed_stages or {}).keys()), settings=run.settings or {},
        budget_usd=run.budget_usd, spent_usd=round(run.spent_usd or 0, 4), started_at=run.started_at,
        # A run that has already recorded its outcome is not active, even while its worker is still exiting.
        completed_at=run.completed_at, error=run.error,
        active=orchestrator.is_active(run.id) and run.status in ("queued", "running"),
        accepted=counts.get("ACCEPTED", 0) + counts.get("PACKAGED", 0),
        n_tasks=int((run.settings or {}).get("n_tasks", 5)), task_counts=counts,
    )


def _task_summary(s, t: Task) -> dict[str, Any]:
    cand = s.get(Candidate, t.candidate_id)
    return dict(id=t.id, slot=t.slot, title=t.title, state=t.state, label=FRIENDLY[TaskState(t.state)],
                attempt=t.attempt, status_note=t.status_note or "", category=cand.category if cand else None,
                gate={k: v for k, v in (t.gate or {}).items() if k != "pending_feedback"}, updated_at=t.updated_at)


def _get_run(s, run_id: str) -> Run:
    run = s.get(Run, run_id)
    if not run:
        raise HTTPException(404, f"run {run_id} not found")
    return run


def _read(p: Path, limit: int = 400_000) -> str | None:
    try:
        return p.read_text(encoding="utf-8", errors="replace")[:limit]
    except (FileNotFoundError, IsADirectoryError):
        return None


# -------------------------------------------------------------------------- routes
@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "version": __version__}


@app.get("/api/system/check", response_model=list[SystemCheck])
async def system_check():
    return await asyncio.to_thread(run_checks)


@app.get("/api/repositories")
def repositories() -> list[dict[str, Any]]:
    out = []
    for name, meta in APPROVED_REPOSITORIES.items():
        item = {"name": name, **meta}
        if meta["adapter"]:
            a = load_adapter(name)
            item.update(url=a.url, default_ref=a.default_ref, license=a.license)
        out.append(item)
    return out


@app.post("/api/runs", response_model=RunSummary, status_code=201)
async def create_run(body: RunCreate):
    try:
        run_id = orchestrator.create_run(body.repository, body.ref, {
            "n_tasks": body.n_tasks, "harbor_repeats": body.harbor_repeats, "mutation": body.mutation,
            "second_solver": body.second_solver, "concurrency": body.concurrency, "max_minutes": body.max_minutes,
        }, budget_usd=body.budget_usd)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    orchestrator.start_background(run_id)
    with db() as s:
        return _run_summary(s, s.get(Run, run_id))


@app.get("/api/runs", response_model=list[RunSummary])
def list_runs():
    with db() as s:
        return [_run_summary(s, r) for r in s.query(Run).order_by(Run.started_at.desc()).all()]


@app.get("/api/runs/{run_id}", response_model=RunDetail)
def get_run(run_id: str):
    with db() as s:
        run = _get_run(s, run_id)
        data = _run_summary(s, run)
        data["tasks"] = [_task_summary(s, t) for t in
                         s.query(Task).filter_by(run_id=run_id).order_by(Task.slot, Task.created_at).all()]
        cc: dict[str, int] = {}
        for c in s.query(Candidate).filter_by(run_id=run_id).all():
            cc[c.filter_verdict] = cc.get(c.filter_verdict, 0) + 1
        data["candidate_counts"] = cc
        return data


@app.get("/api/runs/{run_id}/events")
async def run_events(run_id: str, request: Request, after: int | None = None):
    """SSE stream. Replays persisted events after Last-Event-ID (or ?after=) then streams live ones."""
    with db() as s:
        _get_run(s, run_id)
    last_id = int(request.headers.get("last-event-id") or after or 0)
    queue = bus.subscribe(run_id)

    async def gen():
        nonlocal last_id
        try:
            with db() as s:
                backlog = [serialize_event(e) for e in s.query(RunEvent).filter(
                    RunEvent.run_id == run_id, RunEvent.id > last_id).order_by(RunEvent.id).all()]
            for ev in backlog:
                last_id = ev["id"]
                yield f"id: {ev['id']}\nevent: {ev['type']}\ndata: {json.dumps(ev, default=str)}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    ev = await asyncio.wait_for(queue.get(), timeout=15)
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
                    continue
                if ev["id"] <= last_id:
                    continue
                last_id = ev["id"]
                yield f"id: {ev['id']}\nevent: {ev['type']}\ndata: {json.dumps(ev, default=str)}\n\n"
        finally:
            bus.unsubscribe(run_id, queue)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.get("/api/runs/{run_id}/events/history")
def run_event_history(run_id: str, limit: int = 500):
    with db() as s:
        evs = s.query(RunEvent).filter_by(run_id=run_id).order_by(RunEvent.id.desc()).limit(limit).all()
        return [serialize_event(e) for e in reversed(evs)]


@app.post("/api/runs/{run_id}/resume", response_model=RunSummary)
async def resume_run(run_id: str):
    with db() as s:
        run = _get_run(s, run_id)
        if orchestrator.is_active(run_id):
            raise HTTPException(409, "run is already active")
        if run.status in ("completed",):
            raise HTTPException(409, "run already completed")
    orchestrator.start_background(run_id)
    with db() as s:
        return _run_summary(s, s.get(Run, run_id))


@app.post("/api/runs/{run_id}/cancel")
def cancel_run(run_id: str):
    with db() as s:
        _get_run(s, run_id)
    orchestrator.request_cancel(run_id)
    return {"ok": True}


@app.get("/api/runs/{run_id}/tasks", response_model=list[TaskSummary])
def run_tasks(run_id: str):
    with db() as s:
        _get_run(s, run_id)
        return [_task_summary(s, t) for t in s.query(Task).filter_by(run_id=run_id).order_by(Task.slot).all()]


@app.get("/api/runs/{run_id}/candidates")
def run_candidates(run_id: str):
    with db() as s:
        _get_run(s, run_id)
        return [{"id": c.id, "ordinal": c.ordinal, "title": c.title, "category": c.category, "behaviour": c.behaviour,
                 "verdict": c.filter_verdict, "reason": c.rejection_reason, "scores": c.scores,
                 "acceptance_criteria": (c.data or {}).get("acceptance_criteria", []),
                 "new_api": (c.data or {}).get("new_api", []), "files": c.files_touched,
                 "difficulty": (c.data or {}).get("difficulty")}
                for c in s.query(Candidate).filter_by(run_id=run_id).order_by(Candidate.ordinal).all()]


@app.get("/api/runs/{run_id}/variation")
def run_variation(run_id: str):
    p = settings.runs_dir / run_id / "candidates" / "variation_matrix.json"
    if not p.exists():
        raise HTTPException(404, "variation matrix not available yet (filter stage not complete)")
    return json.loads(p.read_text(encoding="utf-8"))


@app.get("/api/tasks/{task_id}")
def task_detail(task_id: str):
    with db() as s:
        t = s.get(Task, task_id)
        if not t:
            raise HTTPException(404, "task not found")
        summary = _task_summary(s, t)
        cand = s.get(Candidate, t.candidate_id)
        repairs = [{"attempt": r.attempt_number, "reason": r.failure_reason, "action": r.action,
                    "created_at": r.created_at} for r in
                   s.query(RepairAttempt).filter_by(task_id=task_id).order_by(RepairAttempt.created_at).all()]
        run_id, attempt, package_dir = t.run_id, t.attempt, t.package_dir
        candidate = dict(cand.data or {}) if cand else {}
    pkg = Path(package_dir) if package_dir else settings.runs_dir / run_id / "tasks" / task_id / "package"
    adir = settings.runs_dir / run_id / "tasks" / task_id / f"attempt_{attempt}"
    task_toml = _read(pkg / "task.toml")
    metadata = {}
    if task_toml:
        try:
            metadata = tomllib.loads(task_toml).get("metadata", {})
        except Exception:
            pass
    return {
        **summary, "run_id": run_id, "candidate": {k: v for k, v in candidate.items() if not k.startswith("_")},
        "repairs": repairs, "package_dir": str(pkg) if pkg.exists() else None,
        "files": {
            "instruction": _read(pkg / "instruction.md") or _read(adir / "instruction.md"),
            "tests": _read(pkg / "tests" / "test_feature.py") or _read(adir / "test_feature.py"),
            "patch": _read(pkg / "solution" / "solution.patch") or _read(adir / "solution.patch"),
            "task_toml": task_toml, "dockerfile": _read(pkg / "environment" / "Dockerfile"),
            "fail_to_pass": json.loads(_read(pkg / "tests" / "fail_to_pass.json") or "[]"),
            "pass_to_pass_count": len(json.loads(_read(pkg / "tests" / "pass_to_pass.json") or "[]")),
            "second_solver_patch": _read(adir / "second_solver.patch"),
        },
        "metadata": metadata,
    }


@app.get("/api/tasks/{task_id}/validation", response_model=list[ValidationOut])
def task_validation(task_id: str):
    with db() as s:
        if not s.get(Task, task_id):
            raise HTTPException(404, "task not found")
        vals = s.query(ValidationResult).filter_by(task_id=task_id).order_by(ValidationResult.created_at).all()
        out = []
        for v in vals:
            d = dict(v.details or {})
            if "mutants" in d:  # keep payload small but useful
                d["mutants"] = [{k: m.get(k) for k in ("path", "line", "operator", "original", "mutated", "killed")}
                                for m in d["mutants"]]
            out.append(ValidationOut(id=v.id, attempt=v.attempt, check_type=v.check_type, run_index=v.run_index,
                                     status=v.status, reward=v.reward, mutation_score=v.mutation_score,
                                     duration_sec=v.duration_sec, log_path=v.log_path, details=d,
                                     created_at=v.created_at))
        return out


@app.get("/api/tasks/{task_id}/log")
def task_log(task_id: str, path: str):
    """Read a log file belonging to this task (path must be inside the task's run directory)."""
    with db() as s:
        t = s.get(Task, task_id)
        if not t:
            raise HTTPException(404, "task not found")
        allowed = (settings.runs_dir / t.run_id / "tasks" / task_id).resolve()
    p = Path(path).resolve()
    if allowed not in p.parents and p != allowed:
        raise HTTPException(403, "path outside task directory")
    if p.is_dir():
        files = sorted(str(x.relative_to(p)) for x in p.rglob("*") if x.is_file())[:200]
        return {"directory": str(p), "files": files}
    text = _read(p, 200_000)
    if text is None:
        raise HTTPException(404, "log not found")
    return {"path": str(p), "text": text}


@app.post("/api/tasks/{task_id}/validate")
async def revalidate(task_id: str):
    from backend.pipeline.standalone import validate_task_dir
    with db() as s:
        t = s.get(Task, task_id)
        if not t:
            raise HTTPException(404, "task not found")
        pkg = Path(t.package_dir) if t.package_dir else settings.runs_dir / t.run_id / "tasks" / task_id / "package"
        run_id = t.run_id
    if not pkg.exists():
        raise HTTPException(409, "task has no package yet")

    async def job():
        bus.emit(run_id, "task.validation", "Manual re-validation started (Harbor NOP + Oracle)", task_id=task_id)
        rep = await validate_task_dir(pkg, 1, settings.runs_dir / run_id / "tasks" / task_id / "revalidate")
        bus.emit(run_id, "task.validation", f"Manual re-validation: NOP {rep['nop']['rewards']}, "
                 f"Oracle {rep['oracle']['rewards']}", task_id=task_id, payload={"report": rep["report_path"]})
    asyncio.get_running_loop().create_task(job())
    return {"started": True}


@app.get("/api/runs/{run_id}/report")
def run_report(run_id: str, format: str = "html"):
    from backend.services.report_service import build_report
    with db() as s:
        _get_run(s, run_id)
    paths = build_report(run_id)
    if format == "json":
        return JSONResponse(json.loads(paths["json"].read_text(encoding="utf-8")))
    return HTMLResponse(paths["html"].read_text(encoding="utf-8"))


@app.get("/api/runs/{run_id}/export")
def run_export(run_id: str):
    z = settings.output_dir / f"{run_id}.zip"
    if not z.exists():
        raise HTTPException(404, "no export yet: the package stage has not completed for this run")
    return FileResponse(z, filename=z.name, media_type="application/zip")


class ExplainIn(BaseModel):
    question: str = Field(min_length=1, max_length=500)


@app.post("/api/runs/{run_id}/explain")
async def explain_run(run_id: str, body: ExplainIn):
    """Explain panel: a plain-language answer built only from this run's saved state.
    The demo run always uses the rule-based answers (no model calls, no cost)."""
    from backend.services.explain_service import model_answer, rules_answer
    if run_id == "demo":
        data = demo_bundle()
        return rules_answer(body.question, data["run"], data["run"]["tasks"], data["events"])
    with db() as s:
        run = _run_summary(s, _get_run(s, run_id))
        tasks = [_task_summary(s, t) for t in s.query(Task).filter_by(run_id=run_id).order_by(Task.slot).all()]
        evs = s.query(RunEvent).filter_by(run_id=run_id).order_by(RunEvent.id.desc()).limit(300).all()
        events = [serialize_event(e) for e in reversed(evs)]
    run["id"] = run_id
    return await asyncio.to_thread(model_answer, body.question, run, jsonable_encoder(tasks), events)


# ---------------------------------------------------------------- demo mode (labelled)
@app.get("/api/demo")
def demo_bundle():
    """Recorded/simulated demo data. Always labelled; never presented as a live Harbor run."""
    p = ROOT / "demo" / "demo_run.json"
    if not p.exists():
        raise HTTPException(404, "demo bundle missing (demo/demo_run.json)")
    data = json.loads(p.read_text(encoding="utf-8"))
    data.setdefault("demo_label", "SIMULATED DEMO DATA - not a live validation run")
    return data


# ------------------------------------------------------------------ static frontend
_dist = ROOT / "frontend" / "dist"
if _dist.exists():
    app.mount("/assets", StaticFiles(directory=_dist / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(404)
        f = _dist / full_path
        if full_path and f.is_file():
            return FileResponse(f)
        return FileResponse(_dist / "index.html")
else:
    @app.get("/", include_in_schema=False)
    def no_ui():
        return HTMLResponse("<h1>TaskOS API</h1><p>The dashboard is not built. Run "
                            "<code>cd frontend &amp;&amp; npm install &amp;&amp; npm run build</code>, "
                            "or use the API docs at <a href='/docs'>/docs</a>.</p>")

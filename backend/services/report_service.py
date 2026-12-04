"""Run-level evidence: report.json (machine-readable) + report.html (human-readable).
Everything here is read back from SQLite/artifacts; nothing is invented for the report."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from jinja2 import Environment, FileSystemLoader, select_autoescape

from backend import __version__
from backend.core.config import PACKAGE_DIR, settings
from backend.core.database import Artifact, Candidate, ModelCall, RepairAttempt, Run, Task, ValidationResult, db, new_id
from backend.services.harbor_service import harbor_version

_jinja = Environment(loader=FileSystemLoader(str(PACKAGE_DIR / "templates")), autoescape=select_autoescape(["html"]))


def task_evidence(task_id: str) -> dict[str, Any]:
    with db() as s:
        t = s.get(Task, task_id)
        cand = s.get(Candidate, t.candidate_id)
        vals = s.query(ValidationResult).filter_by(task_id=task_id).order_by(ValidationResult.created_at).all()
        reps = s.query(RepairAttempt).filter_by(task_id=task_id).order_by(RepairAttempt.created_at).all()
        calls = s.query(ModelCall).filter_by(task_id=task_id).all()
        final_attempt = t.attempt
        return {
            "task_id": t.id, "slot": t.slot, "title": t.title, "state": t.state, "attempts": t.attempt,
            "difficulty": t.difficulty, "category": cand.category, "candidate_id": cand.id,
            "behaviour": cand.behaviour, "acceptance_criteria": (cand.data or {}).get("acceptance_criteria", []),
            "new_api": (cand.data or {}).get("new_api", []), "files": cand.files_touched,
            "gate": {k: v for k, v in (t.gate or {}).items() if k != "pending_feedback"},
            "package_dir": t.package_dir, "upstream_check": (cand.scores or {}).get("upstream", {}),
            "validations": [
                {"attempt": v.attempt, "check": v.check_type, "run_index": v.run_index, "status": v.status,
                 "reward": v.reward, "mutation_score": v.mutation_score, "duration_sec": round(v.duration_sec, 1),
                 "log_path": v.log_path,
                 "details": {k: d for k, d in (v.details or {}).items() if k not in ("mutants",)}}
                for v in vals
            ],
            "final_attempt_validations": [v.check_type + ":" + v.status for v in vals if v.attempt == final_attempt],
            "repairs": [{"attempt": r.attempt_number, "reason": r.failure_reason, "action": r.action} for r in reps],
            "model_calls": len(calls), "cost_usd": round(sum(c.cost_usd for c in calls), 4),
        }


def build_report(run_id: str) -> dict[str, Path]:
    with db() as s:
        run = s.get(Run, run_id)
        cands = s.query(Candidate).filter_by(run_id=run_id).order_by(Candidate.ordinal).all()
        tasks = s.query(Task).filter_by(run_id=run_id).order_by(Task.slot, Task.created_at).all()
        calls = s.query(ModelCall).filter_by(run_id=run_id).all()
        task_ids = [t.id for t in tasks]
        run_info = {
            "run_id": run.id, "repository": run.repository, "ref": run.ref, "base_commit": run.base_commit,
            "status": run.status, "settings": run.settings, "started_at": run.started_at,
            "completed_at": run.completed_at, "budget_usd": run.budget_usd, "spent_usd": round(run.spent_usd, 4),
            "error": run.error,
        }
        candidates = [{"id": c.id, "ordinal": c.ordinal, "title": c.title, "category": c.category,
                       "verdict": c.filter_verdict, "reason": c.rejection_reason,
                       "novelty": ((c.scores or {}).get("checks") or {}).get("novelty"),
                       "upstream": ((c.scores or {}).get("upstream") or {}).get("verdict")} for c in cands]
        models: dict[str, dict[str, Any]] = {}
        for c in calls:
            m = models.setdefault(c.model, {"calls": 0, "cached": 0, "input_tokens": 0, "output_tokens": 0, "cost_usd": 0.0})
            m["calls"] += 1
            m["cached"] += c.cached
            m["input_tokens"] += c.input_tokens
            m["output_tokens"] += c.output_tokens
            m["cost_usd"] = round(m["cost_usd"] + c.cost_usd, 4)
        prompts = sorted({c.prompt_name for c in calls})

    rdir = settings.runs_dir / run_id
    matrix = json.loads((rdir / "candidates" / "variation_matrix.json").read_text(encoding="utf-8")) \
        if (rdir / "candidates" / "variation_matrix.json").exists() else None
    baseline = json.loads((rdir / "baseline" / "summary.json").read_text(encoding="utf-8")) \
        if (rdir / "baseline" / "summary.json").exists() else None
    commit = json.loads((rdir / "baseline" / "commit.json").read_text(encoding="utf-8")) \
        if (rdir / "baseline" / "commit.json").exists() else None
    evidence = [task_evidence(t) for t in task_ids]
    accepted = [e for e in evidence if e["state"] in ("ACCEPTED", "PACKAGED")]
    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(), "taskos_version": __version__,
        "harbor_version": harbor_version(), "run": run_info, "base_commit_info": commit, "baseline": baseline,
        "summary": {"accepted": len(accepted), "tasks_attempted": len(evidence),
                    "rejected": sum(1 for e in evidence if e["state"] == "REJECTED"),
                    "candidates": len(candidates)},
        "tasks": evidence, "candidates": candidates, "variation_matrix": matrix,
        "models": models, "prompts": prompts,
        "acceptance_policy": {
            "nop": "Harbor NOP reward 0.0 on every repeat", "oracle": "Harbor Oracle reward 1.0 on every repeat",
            "regressions": "no PASS_TO_PASS test may fail", "mutation": f">= {settings.mutation_threshold:.0%} mutants killed",
            "second_solver": "independent model passes, or triage attributes failure to the solver",
            "upstream": "feature not found in upstream history after the base commit",
        },
    }
    out = settings.reports_dir / run_id
    out.mkdir(parents=True, exist_ok=True)
    jpath = out / "report.json"
    jpath.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    hpath = out / "report.html"
    hpath.write_text(_jinja.get_template("report.html.j2").render(r=report), encoding="utf-8")
    from backend.pipeline.packager import sha256_file
    with db() as s:
        for p, kind in ((jpath, "report_json"), (hpath, "report_html")):
            s.add(Artifact(id=new_id("art"), run_id=run_id, artifact_type=kind, path=str(p), sha256=sha256_file(p)))
    return {"json": jpath, "html": hpath}

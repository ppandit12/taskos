"""Explain panel: plain-language answers about one run, built only from that run's saved state.

Two modes:
- ``rules``: deterministic answers from the run summary, task list and event history. Used for the
  demo run, when no model credentials are available, or when the model call fails.
- ``model``: the fast model rewrites the same facts into a short answer. It sees the run summary,
  task list and recent event messages only, never source code, patches or keys.
"""

from __future__ import annotations

import json
import re
from typing import Any

STATE_WORDS = {
    "QUEUED": "waiting for its turn",
    "GENERATING": "being written (instructions, hidden tests and answer key)",
    "VALIDATING": "being checked",
    "REPAIRING": "being fixed after a failed check",
    "ACCEPTED": "ready: it passed every check",
    "PACKAGED": "ready and packaged for hand-in",
    "REJECTED": "not passed: it failed its checks too many times and was replaced",
}

GLOSSARY = {
    ("mutant", "broken answer", "broken version", "mutation"):
        "A broken answer (a \"mutant\") is a copy of our model answer that we break on purpose, for "
        "example by flipping a comparison. Good hidden tests notice the difference. TaskOS needs the "
        "tests to catch at least 80% of these.",
    ("nop", "not already solved"):
        "The \"not already solved\" check (Harbor NOP) runs the tests on the untouched project. The new "
        "feature tests must fail there, so the score must be 0.0.",
    ("oracle", "answer key"):
        "The \"answer key works\" check (Harbor Oracle) applies our model answer and runs every test. "
        "The score must be 1.0.",
    ("harbor",):
        "Harbor is the official grading tool of the hackathon. It runs each task in a sealed Docker box "
        "and gives a score between 0 and 1.",
    ("regression", "nothing else broke", "pass_to_pass", "pass to pass"):
        "Regression tests are Click's existing tests. They prove the change did not break anything that "
        "already worked.",
    ("reward", "score"):
        "Harbor's score: 0 means the feature is missing, 1 means it fully works and nothing else broke. "
        "If any old test fails, the score is 0.",
    ("docker", "container", "sealed box"):
        "Docker runs every test inside a sealed box on this computer, with no internet access, so the "
        "results are repeatable.",
    ("second solver", "instructions are enough", "second ai"):
        "A second AI tries to build the feature from the instructions alone, without the tests or our "
        "answer. If it succeeds, the instructions are clear enough.",
}

STAGES = ["prepare", "analyze", "baseline", "ideate", "filter", "build", "package", "report"]


_PROBLEMS: list[tuple[tuple[str, ...], str, str]] = [
    (("upstream",), "the feature already exists in later versions of Click", "a reserve idea took its place"),
    (("mutation", "mutant"), "its hidden tests were too easy to fool", "TaskOS made them stricter"),
    (("already pass",), "some tests already passed without the feature", "TaskOS rewrote the tests"),
    (("repeatab", "differ between runs", "not deterministic"), "the checks gave different results on repeat runs",
     "TaskOS made the tests steadier"),
    (("null reward", "crash"), "the sealed test box crashed", "TaskOS checked again"),
    (("regression", "existing tests break"), "the answer key broke some of Click's existing tests",
     "TaskOS rewrote the answer key"),
    (("does not apply", "apply_failed"), "the answer key could not be applied to Click", "TaskOS rewrote the answer key"),
    (("solver",), "a second AI misread the instructions", "TaskOS made the instructions clearer"),
    (("oracle",), "the answer key did not pass every test on every run", "TaskOS fixed the part that was wrong"),
    (("nop",), "the tests passed on the untouched project", "TaskOS rewrote the tests"),
]


def plain_problem(reason: str, with_fix: bool = True) -> str:
    """Recorded fix reason -> 'what was wrong, so what TaskOS did' in everyday words."""
    r = reason.lower()
    for keys, problem, fix in _PROBLEMS:
        if any(k in r for k in keys):
            return f"{problem}, so {fix}" if with_fix else problem
    return re.sub(r"^repair \d+:\s*", "", reason, flags=re.I)


def _src(ev: dict[str, Any] | None) -> dict[str, Any]:
    if not ev:
        return {"source_event_id": None, "source_time": None}
    return {"source_event_id": ev.get("id"), "source_time": ev.get("created_at")}


def _task_by_slot(tasks: list[dict[str, Any]], slot: int) -> dict[str, Any] | None:
    return next((t for t in tasks if t.get("slot") == slot), None)


def rules_answer(question: str, run: dict[str, Any], tasks: list[dict[str, Any]],
                 events: list[dict[str, Any]]) -> dict[str, Any]:
    q = question.lower().strip()
    last = events[-1] if events else None

    m = re.search(r"task\s*#?\s*(\d+)|#\s*(\d+)", q)
    if m:
        slot = int(m.group(1) or m.group(2))
        t = _task_by_slot(tasks, slot)
        if not t:
            return {"answer": f"There is no task {slot} in this run yet. It has {len(tasks)} task(s).",
                    "mode": "rules", **_src(last)}
        # Several tasks can share a slot when a reserve replaced a rejected one; prefer the one asked about.
        same = [x for x in tasks if x.get("slot") == slot]
        if len(same) > 1:
            want_bad = any(w in q for w in ("not pass", "fail", "reject", "replace"))
            t = next((x for x in same if (x["state"] == "REJECTED") == want_bad), t)
        tev = [e for e in events if e.get("task_id") == t["id"]]
        repairs = [e for e in tev if e.get("type") == "task.repair"]
        repair = repairs[-1] if repairs else None
        latest = tev[-1] if tev else None
        parts = [f"Task {slot}, \"{t['title']}\", is {STATE_WORDS.get(t['state'], t['state'].lower())}."]
        if t["state"] in ("REPAIRING", "REJECTED") and repair:
            last_try = plain_problem(repair["message"], with_fix=t["state"] == "REPAIRING")
            parts.append(f"{'Why' if t['state'] == 'REPAIRING' else 'On its last try'}: {last_try}.")
        if t["state"] == "REPAIRING":
            parts.append(f"This is fix attempt {max(1, t.get('attempt') or 1)} of 3.")
        elif t["state"] in ("ACCEPTED", "PACKAGED") and repairs:
            reasons = "; then ".join(dict.fromkeys(plain_problem(e["message"]) for e in repairs))
            n_fix = len(repairs)
            parts.append(f"It needed {n_fix} fix{'es' if n_fix > 1 else ''} first: {reasons}.")
        elif t["state"] in ("ACCEPTED", "PACKAGED"):
            parts.append("It passed every check on the first try.")
        g = t.get("gate") or {}
        if g.get("mutation_score") is not None:
            parts.append(f"Its tests caught {round(g['mutation_score'] * 100)}% of deliberately broken answers.")
        return {"answer": " ".join(parts), "mode": "rules", **_src(repair or latest)}

    for keys, text in GLOSSARY.items():
        if any(k in q for k in keys) and any(w in q for w in ("what", "mean", "explain", "why", "how")):
            return {"answer": text, "mode": "rules", **_src(None)}

    done = len(run.get("completed_stages") or [])
    accepted, n = run.get("accepted", 0), run.get("n_tasks", 5)

    if any(w in q for w in ("finish", "how long", "when", "left", "progress", "far", "done")):
        if run.get("status") == "completed":
            return {"answer": f"The run is finished: {accepted} of {n} tasks are ready.", "mode": "rules", **_src(last)}
        return {"answer": f"{done} of 8 steps are done. Now: {run.get('stage_label', run.get('stage'))}. "
                          f"{accepted} of {n} tasks are ready so far. TaskOS does not guess exact times; "
                          f"building and checking usually takes the longest.", "mode": "rules", **_src(last)}

    if any(w in q for w in ("cost", "money", "spent", "budget", "price")):
        return {"answer": f"This run has spent ${run.get('spent_usd', 0):.2f} of its ${run.get('budget_usd', 0):.2f} "
                          f"budget on AI model calls. Docker and Harbor checks are free.", "mode": "rules", **_src(None)}

    if any(w in q for w in ("wrong", "problem", "error", "fail", "issue", "stuck")):
        bad = [e for e in events if e.get("level") in ("error", "warning")][-3:]
        if run.get("error"):
            return {"answer": f"The run stopped: {run['error']}", "mode": "rules", **_src(bad[-1] if bad else last)}
        if not bad:
            return {"answer": "Nothing is going wrong. No warnings or errors have been recorded in this run.",
                    "mode": "rules", **_src(last)}
        msgs = "; ".join(e["message"] for e in bad)
        return {"answer": f"Recent warnings: {msgs}. Tasks that fail a check are fixed automatically "
                          f"(up to 3 tries) or replaced by a reserve idea.", "mode": "rules", **_src(bad[-1])}

    if run.get("status") == "completed":
        head = f"The run is finished: {accepted} of {n} tasks are ready."
    else:
        head = f"The run is at step {min(done + 1, 8)} of 8 ({run.get('stage_label', run.get('stage'))}); {accepted} of {n} tasks are ready."
    tail = f" Latest: {last['message']}." if last else ""
    return {"answer": head + tail + " Try asking about a task by number, e.g. \"Why is task 2 being fixed?\"",
            "mode": "rules", **_src(last)}


def model_answer(question: str, run: dict[str, Any], tasks: list[dict[str, Any]],
                 events: list[dict[str, Any]]) -> dict[str, Any]:
    """Fast-model answer grounded in the same facts; falls back to rules on any failure."""
    from backend.core.config import settings
    from backend.services.llm_gateway import LLMGateway, check_credentials

    ok, _ = check_credentials()
    if not ok:
        return rules_answer(question, run, tasks, events)
    slim_tasks = [{k: t.get(k) for k in ("slot", "title", "state", "attempt", "status_note")} |
                  {"mutation_score": (t.get("gate") or {}).get("mutation_score")} for t in tasks]
    slim_events = [{"id": e["id"], "time": e.get("created_at"), "task_id": e.get("task_id"), "type": e.get("type"),
                    "level": e.get("level"), "message": e.get("message")} for e in events[-80:]]
    slot_of = {t["id"]: t.get("slot") for t in tasks}
    for e in slim_events:
        e["task"] = slot_of.get(e.pop("task_id"))
    summary = {k: run.get(k) for k in ("status", "stage", "stage_label", "completed_stages", "accepted",
                                        "n_tasks", "spent_usd", "budget_usd", "error")}
    try:
        data, _res = LLMGateway().complete_json(
            "explain.v1", model=settings.model_fast, run_id=run.get("id"), purpose="explain", effort="low",
            question=question[:500], run=json.dumps(summary), tasks=json.dumps(slim_tasks),
            events=json.dumps(slim_events, ensure_ascii=False))
        answer = str(data.get("answer", "")).strip()
        if not answer:
            raise ValueError("empty answer")
        ev = next((e for e in events if e["id"] == data.get("source_event_id")), None)
        return {"answer": answer, "mode": "model", **_src(ev)}
    except Exception:  # noqa: BLE001 - the panel must always answer
        return rules_answer(question, run, tasks, events)

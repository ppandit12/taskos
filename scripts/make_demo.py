"""Build demo/demo_run.json: the SIMULATED data behind the dashboard's demo mode.

The demo exists so the interface can be explored without Docker or an API key. It is labelled
"SIMULATED" everywhere it appears. Task 1 reuses the real hand-written milestone task
(fixtures/manual_task: IntRange(step=...)); the other tasks are illustrative examples only.

    python scripts/make_demo.py
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.pipeline.variation_filter import SIM_THRESHOLD, _behaviour_text, _tokens, jaccard  # noqa: E402

LABEL = "SIMULATED DEMO DATA - recorded example, not a live Harbor validation run"
BASE = "cf19179e8e2fd54c601378cec9e0d21bb12b6fb1"
T0 = datetime(2026, 12, 4, 9, 0, 0, tzinfo=timezone.utc)
fx = ROOT / "fixtures" / "manual_task"


def ts(sec: float) -> str:
    return (T0 + timedelta(seconds=sec)).isoformat()


CANDS = [
    dict(id="cand-01", title="Step alignment for IntRange", category="parameter_processing",
         behaviour_change="IntRange accepts a step argument; values must align to min (or 0) plus a multiple of step, "
                          "clamp snaps to the nearest aligned value, and the range description shows the step.",
         acceptance_criteria=["Aligned values are accepted", "Unaligned values fail with a clear message",
                              "clamp=True snaps to the nearest aligned value inside the range",
                              "step must be a positive integer", "Range description includes ', step N'"],
         new_api=["IntRange(step=...)"], likely_files=["src/click/types.py"], likely_symbols=["IntRange.convert"],
         difficulty="medium"),
    dict(id="cand-02", title="Per-group auto_envvar_prefix override", category="context_management",
         behaviour_change="A Group may declare its own auto_envvar_prefix that applies to its subcommands, overriding the "
                          "prefix inherited from the root context, while explicit envvar settings still win.",
         acceptance_criteria=["Subcommands read variables under the group prefix", "Root prefix applies outside the group",
                              "Explicit envvar= on an option still wins", "Nested groups use the closest prefix"],
         new_api=["Group(auto_envvar_prefix=...)"], likely_files=["src/click/core.py"], likely_symbols=["Context.__init__"],
         difficulty="medium"),
    dict(id="cand-03", title="Grouped option sections in help", category="help_documentation",
         behaviour_change="Options can declare help_group='Name'; --help renders each group under its own heading in "
                          "declaration order, with ungrouped options under the default Options heading.",
         acceptance_criteria=["Grouped options appear under their heading", "Ungrouped options stay under Options",
                              "Headings keep first-declaration order", "Hidden options are not shown in any group"],
         new_api=["Option(help_group=...)"], likely_files=["src/click/core.py", "src/click/formatting.py"],
         likely_symbols=["Command.format_options"], difficulty="medium"),
    dict(id="cand-04", title="Timeout for CliRunner.invoke", category="testing_utilities",
         behaviour_change="CliRunner.invoke accepts timeout seconds; when the command runs longer, the result reports "
                          "a timeout exception and exit code 1 instead of hanging the test.",
         acceptance_criteria=["Fast commands are unaffected", "Slow commands stop with a timeout result",
                              "Result.exception is a TimeoutError", "Output written before the timeout is kept"],
         new_api=["CliRunner.invoke(timeout=...)"], likely_files=["src/click/testing.py"],
         likely_symbols=["CliRunner.invoke"], difficulty="hard"),
    dict(id="cand-05", title="Custom ETA formatter for progressbar", category="termui_output",
         behaviour_change="click.progressbar accepts eta_formatter, a callable that turns remaining seconds into text, "
                          "used wherever the ETA is rendered; the default output is unchanged.",
         acceptance_criteria=["Default ETA text is unchanged", "A custom formatter's text is rendered",
                              "The formatter receives remaining seconds as an int", "No ETA is shown when length is unknown"],
         new_api=["progressbar(eta_formatter=...)"], likely_files=["src/click/termui.py", "src/click/_termui_impl.py"],
         likely_symbols=["ProgressBar.format_eta"], difficulty="medium"),
    dict(id="cand-06", title="Choice suggestions for near-miss values", category="parameter_processing",
         behaviour_change="When a Choice value is invalid, the error lists up to three closest choices using difflib "
                          "similarity, as 'Did you mean ...?'.",
         acceptance_criteria=["Close misspellings get a suggestion", "Unrelated values get none",
                              "At most three suggestions are listed", "Case-insensitive choices compare folded"],
         new_api=["Choice(suggest=True)"], likely_files=["src/click/types.py"], likely_symbols=["Choice.convert"],
         difficulty="easy"),
]
EXTRA = [  # rejected / reserve ideas, shown in the filter table only
    ("Fix crash when prompt default is None", "parameter_processing", "rejected", "looks like a bug fix / refactor (only features allowed)"),
    ("Read options from a remote URL config", "context_management", "rejected", "requires network/credential/security scope"),
    ("Bytes-size parameter type (e.g. 10MB)", "parameter_processing", "reserve", "eligible reserve"),
    ("Alias names for commands in groups", "command_interaction", "rejected", "overlaps behaviour of 'Grouped option sections in help' (similarity 0.36)"),
    ("Shell completion for envvar names", "completion", "reserve", "eligible reserve"),
    ("Colourised diff output helper", "termui_output", "rejected", "untestable: fewer than 3 acceptance criteria"),
    ("Deprecation messages for option values", "parameter_processing", "rejected", "feature found upstream after base: changelog on main"),
    ("Confirmation prompt with timeout", "termui_output", "reserve", "eligible reserve"),
    ("Mutually exclusive option groups", "parameter_processing", "reserve", "eligible reserve"),
    ("Refactor Context.invoke internals", "context_management", "rejected", "looks like a bug fix / refactor (only features allowed)"),
    ("Command usage examples section", "help_documentation", "reserve", "eligible reserve"),
    ("Isolated filesystem with seeded files", "testing_utilities", "reserve", "eligible reserve"),
]

# slot, candidate, final state, attempts, mutation (killed,total), repairs
TASKS = [
    (1, "cand-01", "PACKAGED", 0, (27, 27), []),
    (2, "cand-02", "PACKAGED", 1, (19, 22), [("precheck: 2 FAIL_TO_PASS tests already pass on the unchanged repository",
                                              "Regenerated the tests so every feature test needs the new behaviour")]),
    (3, "cand-03", "PACKAGED", 0, (24, 28), []),
    (4, "cand-04", "REJECTED", 3, None, [
        ("oracle: reward 0.67 on run 2 (timing-dependent test)", "Regenerated tests without wall-clock sleeps"),
        ("oracle: reward 0.83 on run 3", "Regenerated the solution to use a worker thread"),
        ("repeatability: rewards differ between runs", "Stopped: attempt limit reached; promoted a reserve idea")]),
    (5, "cand-05", "PACKAGED", 1, (17, 20), [("mutation score 0.70 < 0.80 (6 surviving mutants)",
                                              "Added tests for the surviving mutants' lines")]),
    (4, "cand-06", "PACKAGED", 0, (15, 16), []),
]


def main() -> None:
    task_details, validations, tasks, events = {}, {}, [], []
    eid = 0

    def ev(t, type_, msg, task=None, stage=None, level="info", payload=None):
        nonlocal eid
        eid += 1
        events.append(dict(id=eid, run_id="demo", task_id=task, stage=stage, type=type_, level=level, message=msg,
                           payload=payload or {}, created_at=ts(t)))

    ev(0, "run.created", "Run created for pallets/click @ 8.5.1 (SIMULATED DEMO)")
    stage_t = {"prepare": 0, "analyze": 20, "baseline": 45, "ideate": 400, "filter": 520, "build": 560}
    labels = {"prepare": "Preparing project", "analyze": "Studying code", "baseline": "Running original tests",
              "ideate": "Creating task ideas", "filter": "Selecting distinct ideas", "build": "Building & checking tasks",
              "package": "Packaging accepted tasks", "report": "Writing evidence report"}
    for i, (st, t) in enumerate(stage_t.items()):
        ev(t, "run.stage", labels[st], stage=st, payload={"stage": st, "index": i})
        if st == "prepare":
            ev(t + 8, "log", f"Pinned 8.5.1 -> {BASE}", stage=st)
        if st == "baseline":
            ev(t + 300, "log", "Baseline green: {'passed': 2371, 'skipped': 22, 'xfailed': 1}", stage=st)
        if st == "ideate":
            ev(t + 110, "candidate.ideated", "18 feature ideas generated", stage=st)
        if st == "filter":
            ev(t + 30, "candidate.filtered", "6 rejected, 6 reserves, 5 selected; variation matrix written", stage=st)

    by_id = {c["id"]: c for c in CANDS}
    clock = 600.0
    rejected_end: float | None = None  # the reserve starts only after the task it replaces failed
    for n, (slot, cid, final, attempts, mut, repairs) in enumerate(TASKS):
        c = by_id[cid]
        tid = f"demo-task-{n + 1}"
        start = clock + (0 if n < 2 else 900 * (n // 2))
        if cid == "cand-06":
            start = (rejected_end + 15) if rejected_end is not None else 600 + 3 * 1500
            ev(start - 5, "candidate.filtered", f"Promoted reserve '{c['title']}' into slot {slot}", task=tid)
        ev(start, "task.state", "Waiting", task=tid, payload={"from": None, "to": "QUEUED", "attempt": 0})
        t = start + 5
        ev(t, "task.state", "Creating", task=tid, payload={"from": "QUEUED", "to": "GENERATING", "attempt": 0})
        vals = []
        for a in range(attempts + 1):
            t += 240
            ev(t, "task.state", "Checking", task=tid, payload={"from": "GENERATING", "to": "VALIDATING", "attempt": a})
            vals.append(dict(id=f"{tid}-pre-{a}", attempt=a, check_type="precheck", run_index=0,
                             status="failed" if a < attempts else "passed", reward=None, mutation_score=None,
                             duration_sec=95.0, log_path=None, details={}, created_at=ts(t + 95)))
            if a < attempts:
                why, action = repairs[a]
                t += 120
                ev(t, "task.repair", f"Repair {a + 1}: {why}", task=tid, level="warning")
                ev(t + 1, "task.state", "Fixing", task=tid, payload={"from": "VALIDATING", "to": "REPAIRING", "attempt": a})
                t += 60
                ev(t, "task.state", "Creating", task=tid, payload={"from": "REPAIRING", "to": "GENERATING", "attempt": a + 1})
        gate = {}
        if final != "REJECTED":
            for agent, reward in (("nop", 0.0), ("oracle", 1.0)):
                for k in range(3):
                    vals.append(dict(id=f"{tid}-{agent}-{k}", attempt=attempts, check_type=agent, run_index=k,
                                     status="passed", reward=reward, mutation_score=None, duration_sec=70.0 + 9 * k,
                                     log_path=None, details={}, created_at=ts(t + 120 + 80 * k)))
            killed, total = mut
            score = round(killed / total, 3)
            vals.append(dict(id=f"{tid}-mut", attempt=attempts, check_type="mutation", run_index=0, status="passed",
                             reward=None, mutation_score=score, duration_sec=140.0, log_path=None,
                             details={"mutants": [dict(path=c["likely_files"][0], line=300 + i, operator=op,
                                                       original=o, mutated=m, killed=i < killed)
                                                  for i, (op, o, m) in enumerate(
                                                      [("compare", "<", "<="), ("binop", "+", "-"), ("const", "True", "False"),
                                                       ("return_none", "return value", "return None"), ("negate_if", "if x", "if not x")] * 6)
                                                  if i < total]}, created_at=ts(t + 500)))
            vals.append(dict(id=f"{tid}-solver", attempt=attempts, check_type="second_solver", run_index=0,
                             status="passed", reward=1.0, mutation_score=None, duration_sec=310.0, log_path=None,
                             details={"outcome": "solved"}, created_at=ts(t + 820)))
            gate = {"nop_rewards": [0.0, 0.0, 0.0], "oracle_rewards": [1.0, 1.0, 1.0], "mutation_score": score,
                    "mutation": {"total": total, "killed": killed, "survived": total - killed},
                    "second_solver_review": "acceptable", "upstream_leak": "not_found",
                    "precheck": {"f2p": 17 if cid == "cand-01" else 6 + n, "feature_p2p": 1, "broken": 0,
                                 "regressions": 0, "apply_ok": True}}
            t += 840
            ev(t, "task.validation", "NOP 0.0 x3, Oracle 1.0 x3, mutation "
               f"{round(score * 100)}%, second solver solved it", task=tid, payload=gate)
            ev(t + 2, "task.state", "Ready", task=tid, payload={"from": "VALIDATING", "to": "ACCEPTED", "attempt": attempts})
            note = "All gates passed"
        else:
            t += 30
            ev(t, "task.state", "Not passed", task=tid, level="warning",
               payload={"from": "VALIDATING", "to": "REJECTED", "attempt": attempts})
            gate = {"nop_rewards": [0.0, 0.0, 0.0], "oracle_rewards": [1.0, 0.67, 0.83]}
            note = "Not deterministic after 3 repairs; reserve promoted"
            rejected_end = t
        clock = max(clock, t)
        state = final
        summary = dict(id=tid, slot=slot, title=c["title"], state=state,
                       label="Ready (packaged)" if state == "PACKAGED" else "Not passed", attempt=attempts,
                       status_note=note, category=c["category"], gate=gate, updated_at=ts(t))
        tasks.append(summary)
        real = cid == "cand-01"
        detail = dict(summary, run_id="demo",
                      candidate={"title": c["title"], "behaviour": c["behaviour_change"],
                                 "acceptance_criteria": c["acceptance_criteria"], "new_api": c["new_api"],
                                 "likely_files": c["likely_files"], "difficulty": c["difficulty"]},
                      repairs=[{"attempt": i + 1, "reason": w, "action": a_, "created_at": ts(start + 400 * (i + 1))}
                               for i, (w, a_) in enumerate(repairs)],
                      package_dir=None if state == "REJECTED" else f"output/demo/task_00{slot}_{cid}",
                      files={
                          "instruction": (fx / "instruction.md").read_text(encoding="utf-8") if real else
                          f"# {c['title']}\n\n(SIMULATED DEMO TEXT)\n\n{c['behaviour_change']}\n\n## Requirements\n\n"
                          + "\n".join(f"- {a}" for a in c["acceptance_criteria"]),
                          "tests": (fx / "tests" / "test_feature.py").read_text(encoding="utf-8") if real else
                          "# SIMULATED DEMO: hidden tests are produced by a real run.\n",
                          "patch": (fx / "solution" / "solution.patch").read_text(encoding="utf-8") if real else None,
                          "task_toml": None, "dockerfile": None,
                          "fail_to_pass": [f"tests/test_taskos_feature.py::test_{i}" for i in range(gate.get("precheck", {}).get("f2p", 0))],
                          "pass_to_pass_count": 2371 if state != "REJECTED" else 0,
                          "second_solver_patch": None},
                      metadata={"simulated": True})
        task_details[tid] = detail
        validations[tid] = vals

    end = clock + 60
    ev(end, "run.stage", labels["package"], stage="package", payload={"stage": "package", "index": 6})
    ev(end + 20, "log", "Exported 5 Harbor task folders to output/demo", stage="package")
    ev(end + 30, "run.stage", labels["report"], stage="report", payload={"stage": "report", "index": 7})
    ev(end + 40, "run.completed", "Run finished: 5/5 tasks accepted and packaged")

    events.sort(key=lambda e: (e["created_at"], e["id"]))
    for i, e in enumerate(events, 1):
        e["id"] = i

    cand_rows = [dict(id=c["id"], ordinal=i + 1, title=c["title"], category=c["category"],
                      behaviour=c["behaviour_change"], verdict="selected",
                      reason=f"selected (slot {i + 1})" if c["id"] != "cand-06" else "promoted from reserve into slot 4",
                      acceptance_criteria=c["acceptance_criteria"], new_api=c["new_api"], files=c["likely_files"],
                      difficulty=c["difficulty"]) for i, c in enumerate(CANDS)]
    for j, (title, cat, verdict, reason) in enumerate(EXTRA):
        cand_rows.append(dict(id=f"cand-x{j}", ordinal=len(CANDS) + j + 1, title=title, category=cat, behaviour="",
                              verdict=verdict, reason=reason, acceptance_criteria=[], new_api=[], files=[]))

    selected = [c for c in CANDS if c["id"] != "cand-04"]
    rows = [dict(candidate_id=c["id"], title=c["title"], category=c["category"], behaviour=c["behaviour_change"],
                 new_api=c["new_api"], acceptance_criteria=c["acceptance_criteria"], files=c["likely_files"],
                 symbols=c["likely_symbols"]) for c in selected]
    pairs = []
    for i, a in enumerate(selected):
        for b in selected[i + 1:]:
            pairs.append(dict(a=a["id"], b=b["id"],
                              behaviour_similarity=round(jaccard(_tokens(_behaviour_text(a)), _tokens(_behaviour_text(b))), 3),
                              criteria_similarity=round(jaccard(_tokens(" ".join(a["acceptance_criteria"])),
                                                                _tokens(" ".join(b["acceptance_criteria"]))), 3),
                              file_overlap=sorted(set(a["likely_files"]) & set(b["likely_files"])),
                              symbol_overlap=sorted(set(a["likely_symbols"]) & set(b["likely_symbols"])),
                              api_overlap=sorted(set(a["new_api"]) & set(b["new_api"]))))

    run = dict(id="demo", repository="click", ref="8.5.1", base_commit=BASE, status="completed", stage="report",
               stage_label="Writing evidence report", completed_stages=list(labels), settings={"n_tasks": 5, "simulated": True},
               budget_usd=40.0, spent_usd=17.48, started_at=ts(0), completed_at=ts(end + 40), error=None, active=False,
               accepted=5, n_tasks=5, task_counts={"PACKAGED": 5, "REJECTED": 1}, tasks=tasks,
               candidate_counts={"selected": 6, "reserve": 6, "rejected": 6})
    bundle = dict(demo_label=LABEL, run=run, events=events, candidates=cand_rows,
                  variation=dict(rows=rows, pairs=pairs, threshold=SIM_THRESHOLD,
                                 note="SIMULATED DEMO. Similarity is a screening aid."),
                  task_details=task_details, validations=validations)
    out = ROOT / "demo" / "demo_run.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(bundle, indent=1), encoding="utf-8")
    print(f"wrote {out} ({len(events)} events, {len(tasks)} tasks)")


if __name__ == "__main__":
    main()

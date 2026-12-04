"""Orchestrator lifecycle with Docker/Harbor/LLM boundaries faked: verifies stage sequencing,
repair loop, rejection -> reserve promotion, packaging, report and resume idempotency."""

import asyncio
import json

from backend.core import orchestrator
from backend.core.database import Candidate, RepairAttempt, Run, Task, db
from backend.pipeline import analyzer, ideator, packager, variation_filter
from backend.pipeline.generator import Artifacts, Generator
from backend.pipeline.validator import Failure, Validator
from backend.services.adapter import load_adapter


def _install_fakes(monkeypatch, tmp_path, script):
    """script: candidate title -> list of outcomes per attempt ('ok' | failure category)."""
    reg = tmp_path / "reg"
    reg.mkdir(exist_ok=True)
    (reg / "test_x.py").write_text("def test_x():\n    pass\n")

    def prepare(ctx):
        ctx.base_commit = "b" * 40
        with db() as s:
            s.get(Run, ctx.run_id).base_commit = ctx.base_commit

    def analyze(ctx):
        ctx.save_json("repo_context.json", {"repository": "pallets/click"})

    async def baseline(ctx):
        ctx.save_json("baseline/p2p.json", ["tests/test_x.py::test_x"])
        ctx.save_json("baseline/summary.json", {"p2p_count": 1})

    def ideate(ctx, gw):
        with db() as s:
            for i, title in enumerate(script, 1):
                s.add(Candidate(id=f"c{i}", run_id=ctx.run_id, ordinal=i, title=title, category=f"cat{i}",
                                data={"title": title}))

    def run_filter(ctx, gw):
        n = ctx.opt("n_tasks")
        with db() as s:
            for i, c in enumerate(s.query(Candidate).filter_by(run_id=ctx.run_id).order_by(Candidate.ordinal), 1):
                if i <= n:
                    c.filter_verdict, c.scores = "selected", {"slot": i}
                else:
                    c.filter_verdict, c.scores = "reserve", {"reserve_rank": i - n}
        ctx.save_json("candidates/variation_matrix.json", {"rows": [], "pairs": [], "threshold": 0.34, "note": ""})

    def generate(self, task_id, candidate, attempt, previous, feedback):
        art = Artifacts("# spec", "def test_a():\n    pass\n", "+++ b/src/click/x.py\n")
        art.save(self.ctx.task_dir(task_id) / f"attempt_{attempt}")
        return art

    async def validate(self, task_id, attempt, art, candidate, slot):
        outcome = script[candidate["title"]][min(attempt, len(script[candidate["title"]])) - 1]
        if outcome == "ok":
            packager.build_task_dir(self.ctx.task_dir(task_id) / "package", adapter=load_adapter("click"),
                                    base_commit="b" * 40, base_ref="8.5.1", task_name="taskos/x", title=candidate["title"],
                                    category="c", difficulty="medium", instruction="# spec",
                                    test_feature="def test_a():\n    pass\n", solution_patch="p",
                                    fail_to_pass=["f"], pass_to_pass=["p"], regression_tests_src=reg)
            return True, {"nop_rewards": [0.0] * 3, "oracle_rewards": [1.0] * 3}, None
        return False, {"attempt": attempt}, Failure(outcome, f"simulated {outcome}")

    monkeypatch.setattr(analyzer, "prepare", prepare)
    monkeypatch.setattr(analyzer, "analyze", analyze)
    monkeypatch.setattr(analyzer, "baseline", baseline)
    monkeypatch.setattr(ideator, "ideate", ideate)
    monkeypatch.setattr(variation_filter, "run_filter", run_filter)
    monkeypatch.setattr(Generator, "generate", generate)
    monkeypatch.setattr(Validator, "validate", validate)
    monkeypatch.setattr("backend.pipeline.repair.LLMGateway", lambda *a, **k: None)


def test_full_lifecycle_with_repair_and_reserve_promotion(monkeypatch, tmp_path):
    script = {
        "A ok first try": ["ok"],
        "B needs one repair": ["regressions", "ok"],
        "C leaks upstream": ["upstream_leak"],           # not repairable -> rejected
        "D reserve": ["ok"],
    }
    _install_fakes(monkeypatch, tmp_path, script)
    run_id = orchestrator.create_run("click", "8.5.1", {"n_tasks": 3, "concurrency": 2})
    status = asyncio.run(orchestrator.execute(run_id))
    assert status == "completed"
    with db() as s:
        tasks = {t.title: t for t in s.query(Task).filter_by(run_id=run_id)}
        assert tasks["A ok first try"].state == "PACKAGED" and tasks["A ok first try"].attempt == 1
        assert tasks["B needs one repair"].state == "PACKAGED" and tasks["B needs one repair"].attempt == 2
        assert tasks["C leaks upstream"].state == "REJECTED"
        assert tasks["D reserve"].state == "PACKAGED" and tasks["D reserve"].slot == tasks["C leaks upstream"].slot
        assert s.get(Candidate, "c4").filter_verdict == "promoted"
        assert s.query(RepairAttempt).count() == 2
        run = s.get(Run, run_id)
        assert set(run.completed_stages) == set(orchestrator.STAGES)
    from backend.core.config import settings
    assert (settings.output_dir / f"{run_id}.zip").exists()
    report = json.loads((settings.reports_dir / run_id / "report.json").read_text())
    assert report["summary"]["accepted"] == 3

    # resume of a finished run is idempotent: nothing re-runs, nothing changes
    status2 = asyncio.run(orchestrator.execute(run_id))
    assert status2 == "completed"


def test_attempt_limit_rejects(monkeypatch, tmp_path):
    script = {"never works": ["regressions"] * 10, "fine": ["ok"]}
    _install_fakes(monkeypatch, tmp_path, script)
    run_id = orchestrator.create_run("click", "8.5.1", {"n_tasks": 1})
    status = asyncio.run(orchestrator.execute(run_id))
    with db() as s:
        bad = s.query(Task).filter_by(run_id=run_id, title="never works").one()
        assert bad.state == "REJECTED" and bad.attempt == 4  # 1 + 3 repairs
    assert status == "completed"  # reserve "fine" filled the slot

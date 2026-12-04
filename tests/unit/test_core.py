import json
import subprocess
import sys
from pathlib import Path

import pytest

from backend.core.database import Candidate, Run, Task, db
from backend.core.state_machine import InvalidTransition, TaskState, can_transition, transition
from backend.pipeline import packager, variation_filter
from backend.pipeline.generator import apply_edits, validate_test_module
from backend.services import git_service
from backend.services.adapter import load_adapter
from backend.services.llm_gateway import extract_blocks, extract_json, render_prompt
from backend.services.mutation_service import added_lines_from_patch

ROOT = Path(__file__).resolve().parents[2]
TEMPLATES = ROOT / "backend" / "templates" / "task"


# ----------------------------------------------------------------- state machine
def _mk_task(state="QUEUED"):
    with db() as s:
        s.add(Run(id="run_1", repository="click", ref="8.5.1", settings={}, completed_stages={}))
        s.flush()
        s.add(Candidate(id="c1", run_id="run_1", title="t", data={}))
        s.flush()
        s.add(Task(id="t1", run_id="run_1", candidate_id="c1", slot=1, state=state))


def test_valid_transitions_are_persisted_with_events():
    _mk_task()
    for st in (TaskState.GENERATING, TaskState.VALIDATING, TaskState.REPAIRING, TaskState.GENERATING,
               TaskState.VALIDATING, TaskState.ACCEPTED, TaskState.PACKAGED):
        transition("t1", st)
    with db() as s:
        assert s.get(Task, "t1").state == "PACKAGED"
        from backend.core.database import RunEvent
        assert s.query(RunEvent).filter_by(event_type="task.state").count() == 7


def test_invalid_transition_rejected():
    _mk_task()
    with pytest.raises(InvalidTransition):
        transition("t1", TaskState.ACCEPTED)
    assert not can_transition(TaskState.REJECTED, TaskState.GENERATING)


# ---------------------------------------------------------------------- adapter
def test_adapter_allowlist():
    assert load_adapter("click").slug == "pallets/click"
    with pytest.raises(ValueError):
        load_adapter("django")
    with pytest.raises(ValueError):
        load_adapter("zod")  # approved repo, but no adapter in the MVP


def test_ref_validation():
    assert git_service.validate_ref("8.5.1") == "8.5.1"
    for bad in ("--upload-pack=x", "a..b", "x;rm -rf", ""):
        with pytest.raises(git_service.GitError):
            git_service.validate_ref(bad)
    with pytest.raises(git_service.GitError):
        git_service.safe_relpath("../etc/passwd")


# ---------------------------------------------------------------------- grading
def _grade(tmp_path, results, f2p, p2p):
    (tmp_path / "r.json").write_text(json.dumps({"results": results}))
    (tmp_path / "f.json").write_text(json.dumps(f2p))
    (tmp_path / "p.json").write_text(json.dumps(p2p))
    subprocess.run([sys.executable, str(TEMPLATES / "grade.py"), "--results", str(tmp_path / "r.json"),
                    "--f2p", str(tmp_path / "f.json"), "--p2p", str(tmp_path / "p.json"), "--out", str(tmp_path)],
                   check=True, capture_output=True)
    return float((tmp_path / "reward.txt").read_text())


def test_grade_all_pass(tmp_path):
    assert _grade(tmp_path, {"f1": "passed", "f2": "passed", "p1": "passed"}, ["f1", "f2"], ["p1"]) == 1.0


def test_grade_partial(tmp_path):
    assert _grade(tmp_path, {"f1": "passed", "f2": "failed", "p1": "passed"}, ["f1", "f2"], ["p1"]) == 0.5


def test_grade_regression_zeroes_reward(tmp_path):
    assert _grade(tmp_path, {"f1": "passed", "p1": "failed"}, ["f1"], ["p1"]) == 0.0


def test_grade_missing_results_is_zero(tmp_path):
    (tmp_path / "f.json").write_text('["f1"]')
    (tmp_path / "p.json").write_text("[]")
    subprocess.run([sys.executable, str(TEMPLATES / "grade.py"), "--results", str(tmp_path / "nope.json"),
                    "--f2p", str(tmp_path / "f.json"), "--p2p", str(tmp_path / "p.json"), "--out", str(tmp_path)],
                   check=True, capture_output=True)
    assert float((tmp_path / "reward.txt").read_text()) == 0.0
    assert json.loads((tmp_path / "grading.json").read_text())["status"] == "error"


def test_grade_nop_reward_zero_when_feature_tests_fail(tmp_path):
    assert _grade(tmp_path, {"f1": "failed", "f2": "collection_error", "p1": "passed"}, ["f1", "f2"], ["p1"]) == 0.0


# ---------------------------------------------------------------------- package
def test_build_task_dir_structure_and_harbor_load(tmp_path):
    reg = tmp_path / "reg"
    reg.mkdir()
    (reg / "test_x.py").write_text("def test_x():\n    pass\n")
    d = packager.build_task_dir(
        tmp_path / "pkg", adapter=load_adapter("click"), base_commit="a" * 40, base_ref="8.5.1",
        task_name="taskos/click-demo", title="Demo", category="parameter_processing", difficulty="medium",
        instruction="# Demo\n", test_feature="def test_a():\n    assert True\n", solution_patch="diff --git a b\n",
        fail_to_pass=["tests/test_taskos_feature.py::test_a"], pass_to_pass=["tests/test_x.py::test_x"],
        regression_tests_src=reg)
    assert packager.check_structure(d) == []
    toml = (d / "task.toml").read_text()
    assert 'base_commit = "' + "a" * 40 + '"' in toml and 'environment_mode = "shared"' in toml
    assert b"\r\n" not in (d / "tests" / "test.sh").read_bytes()
    assert "git fetch -q --depth 1 origin " + "a" * 40 in (d / "environment" / "Dockerfile").read_text()


# ---------------------------------------------------------------------- filter
def _cand(i, title, cat, behaviour, api, symbols=()):
    return {"id": f"c{i}", "title": title, "category": cat, "behaviour_change": behaviour,
            "acceptance_criteria": [behaviour + " a", behaviour + " b", behaviour + " c"], "new_api": api,
            "likely_symbols": list(symbols), "difficulty": "medium", "_verdict": "eligible",
            "_checks": {"novelty": "novel_identifiers"}}


def test_select_prefers_distinct_categories_and_rejects_overlap():
    cands = [
        _cand(1, "Range step", "parameter_processing", "integer range accepts step alignment values", ["step"]),
        _cand(2, "Range step again", "parameter_processing", "integer range accepts step alignment values strictly", ["step"]),
        _cand(3, "Help sections", "help_documentation", "commands can group options into named help sections", ["help_section"]),
        _cand(4, "Env prefix", "context_management", "context propagates env var prefix to subcommands", ["env_prefix"]),
    ]
    sel = variation_filter.select(cands, 3)
    titles = {c["title"] for c in sel}
    assert titles == {"Range step", "Help sections", "Env prefix"}
    assert cands[1]["_verdict"] == "rejected" and "overlaps" in cands[1]["_reason"]
    m = variation_filter.variation_matrix(sel)
    assert len(m["pairs"]) == 3


def test_bugfix_regex():
    assert variation_filter.BUGFIX_RE.search("Fix crash when option missing")
    assert not variation_filter.BUGFIX_RE.search("Add step parameter to IntRange")


# ---------------------------------------------------------------------- llm helpers
def test_extract_json_and_blocks():
    assert extract_json('noise ```json\n{"a": 1}\n``` tail') == {"a": 1}
    assert extract_json('[{"x": 2}]') == [{"x": 2}]
    blocks = extract_blocks('<file path="test_feature.py">\nprint(1)\n</file>', "file")
    assert blocks == [{"path": "test_feature.py", "content": "print(1)\n"}]


def test_prompts_render_all_templates():
    sys_, user = render_prompt("mutation_hints.v1", instruction="I", mutants="M")
    assert "Surviving mutants" in user and sys_


# ---------------------------------------------------------------------- edits / mutation
def test_apply_edits_exact_once(tmp_path):
    (tmp_path / "src" / "click").mkdir(parents=True)
    f = tmp_path / "src" / "click" / "a.py"
    f.write_text("x = 1\ny = 2\n")
    out = '<edit path="src/click/a.py">\n<<<<<<< SEARCH\ny = 2\n=======\ny = 3\n>>>>>>> REPLACE\n</edit>'
    assert apply_edits(tmp_path, out, "src/click") == []
    assert f.read_text() == "x = 1\ny = 3\n"
    bad = '<edit path="tests/t.py">\n<<<<<<< SEARCH\n=======\nx\n>>>>>>> REPLACE\n</edit>'
    assert "refused" in apply_edits(tmp_path, bad, "src/click")[0]


def test_added_lines_from_patch():
    patch = (ROOT / "fixtures" / "manual_task" / "solution" / "solution.patch").read_text()
    lines = added_lines_from_patch(patch)
    assert list(lines) == ["src/click/types.py"] and len(lines["src/click/types.py"]) > 30


def test_validate_test_module():
    assert validate_test_module("def test_a(): pass\n") != []
    ok = "\n".join(f"def test_{i}():\n    assert True\n" for i in range(5))
    assert validate_test_module(ok) == []

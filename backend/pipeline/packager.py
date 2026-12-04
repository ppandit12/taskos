"""Harbor task package builder + exporter (blueprint §8.1, stage 6).

Package layout (verified against Harbor 0.25.0 TaskPaths):
  task_00N_<slug>/
    instruction.md               # the only thing the evaluated agent is told
    task.toml                    # schema 1.4; base_commit + provenance in [metadata]
    environment/Dockerfile       # pinned upstream commit, no history
    solution/solve.sh            # Oracle entry point (Harbor runs solve.sh)
    solution/solution.patch      # reference solution
    tests/test.sh                # verifier entry point, writes /logs/verifier/reward.txt
    tests/test_feature.py        # new feature tests
    tests/fail_to_pass.json      # SWE-bench style lists
    tests/pass_to_pass.json
    tests/grade.py               # reward rule from the participant guide
    tests/taskos_pytest_plugin.py
    tests/regression/            # pristine upstream tests (restored before grading)
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import zipfile
from pathlib import Path
from typing import Any

from jinja2 import Environment, FileSystemLoader, StrictUndefined

from backend import __version__
from backend.core.config import PACKAGE_DIR
from backend.services.adapter import Adapter

TEMPLATES = PACKAGE_DIR / "templates" / "task"
_jinja = Environment(loader=FileSystemLoader(str(TEMPLATES)), undefined=StrictUndefined, keep_trailing_newline=True)

REQUIRED_FILES = [
    "instruction.md", "task.toml", "environment/Dockerfile", "solution/solve.sh", "solution/solution.patch",
    "tests/test.sh", "tests/test_feature.py", "tests/fail_to_pass.json", "tests/pass_to_pass.json",
    "tests/grade.py", "tests/taskos_pytest_plugin.py",
]


def slugify(text: str, n: int = 40) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:n].strip("-") or "task"


def _write(path: Path, text: str, executable: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    # LF line endings everywhere: scripts run in Linux containers.
    path.write_bytes(text.replace("\r\n", "\n").encode("utf-8"))
    if executable:
        try:
            path.chmod(0o755)
        except OSError:
            pass


def render_dockerfile(adapter: Adapter, base_commit: str) -> str:
    return _jinja.get_template("Dockerfile.j2").render(
        repo_slug=adapter.slug, repo_url=adapter.url, base_commit=base_commit, base_image=adapter.base_image,
        workdir=adapter.workdir, pytest_version=adapter.pytest_version, network_mode=adapter.harbor["network_mode"],
    )


def build_task_dir(
    dest: Path,
    *,
    adapter: Adapter,
    base_commit: str,
    base_ref: str,
    task_name: str,
    title: str,
    category: str,
    difficulty: str,
    instruction: str,
    test_feature: str,
    solution_patch: str,
    fail_to_pass: list[str],
    pass_to_pass: list[str],
    regression_tests_src: Path,
    run_id: str = "manual",
    candidate_id: str = "manual",
    tags: list[str] | None = None,
) -> Path:
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    _write(dest / "instruction.md", instruction.strip() + "\n")
    _write(dest / "environment" / "Dockerfile", render_dockerfile(adapter, base_commit))
    _write(dest / "solution" / "solve.sh", (TEMPLATES / "solve.sh").read_text(encoding="utf-8"), executable=True)
    _write(dest / "solution" / "solution.patch", solution_patch if solution_patch.endswith("\n") else solution_patch + "\n")
    tests = dest / "tests"
    _write(tests / "test.sh", (TEMPLATES / "test.sh").read_text(encoding="utf-8"), executable=True)
    _write(tests / "grade.py", (TEMPLATES / "grade.py").read_text(encoding="utf-8"))
    _write(tests / "taskos_pytest_plugin.py", (TEMPLATES / "taskos_pytest_plugin.py").read_text(encoding="utf-8"))
    _write(tests / "test_feature.py", test_feature)
    _write(tests / "fail_to_pass.json", json.dumps(sorted(fail_to_pass), indent=1) + "\n")
    _write(tests / "pass_to_pass.json", json.dumps(sorted(pass_to_pass), indent=1) + "\n")
    shutil.copytree(regression_tests_src, tests / "regression",
                    ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".pytest_cache"))
    toml = _jinja.get_template("task.toml.j2").render(
        task_name=task_name, description=title, keywords=["click", "python", "feature", category],
        difficulty=difficulty, tags=tags or [category], repo_url=adapter.url, repo_slug=adapter.slug,
        base_commit=base_commit, base_ref=base_ref, license=adapter.license, category=category,
        taskos_version=__version__, run_id=run_id, candidate_id=candidate_id,
        f2p_count=len(fail_to_pass), p2p_count=len(pass_to_pass),
        verifier_timeout=float(adapter.harbor["verifier_timeout_sec"]),
        agent_timeout=float(adapter.harbor["agent_timeout_sec"]),
        network_mode=adapter.harbor["network_mode"], cpus=adapter.harbor["cpus"], memory_mb=adapter.harbor["memory_mb"],
    )
    _write(dest / "task.toml", toml)
    return dest


def check_structure(task_dir: Path) -> list[str]:
    """Return a list of problems (empty == valid). Also loads task.toml with Harbor's own model."""
    problems = [f"missing {f}" for f in REQUIRED_FILES if not (task_dir / f).exists()]
    if not (task_dir / "tests" / "regression").is_dir():
        problems.append("missing tests/regression/")
    try:
        from harbor.models.task.task import Task as HarborTask
        HarborTask(task_dir)
    except Exception as exc:  # pragma: no cover - depends on harbor internals
        problems.append(f"Harbor could not load task: {exc}")
    try:
        f2p = json.loads((task_dir / "tests" / "fail_to_pass.json").read_text(encoding="utf-8"))
        if not f2p:
            problems.append("fail_to_pass.json is empty")
    except Exception as exc:
        problems.append(f"fail_to_pass.json invalid: {exc}")
    for sh in ("solution/solve.sh", "tests/test.sh"):
        p = task_dir / sh
        if p.exists() and b"\r\n" in p.read_bytes():
            problems.append(f"{sh} has CRLF line endings")
    return problems


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def checksums(task_dir: Path) -> dict[str, str]:
    return {p.relative_to(task_dir).as_posix(): sha256_file(p)
            for p in sorted(task_dir.rglob("*")) if p.is_file() and "regression" not in p.parts}


def export_task(staging: Path, dest: Path, validation_report: dict[str, Any]) -> Path:
    if dest.exists():
        shutil.rmtree(dest)
    shutil.copytree(staging, dest)
    sums = checksums(dest)
    validation_report = {**validation_report, "checksums": sums}
    (dest / "validation_report.json").write_text(json.dumps(validation_report, indent=2, default=str), encoding="utf-8")
    return dest


def zip_dir(src_dirs: list[Path], extra_files: list[Path], zip_path: Path, root_name: str) -> Path:
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for d in src_dirs:
            for p in sorted(d.rglob("*")):
                if p.is_file():
                    zf.write(p, f"{root_name}/{d.name}/{p.relative_to(d).as_posix()}")
        for f in extra_files:
            if f.exists():
                zf.write(f, f"{root_name}/{f.name}")
    return zip_path

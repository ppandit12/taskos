"""Stage 1 - prepare & analyze (blueprint §5.3).

* clone only the approved repository, resolve the ref to a full SHA, detached clean worktree
* extract structure, public API, test conventions and changelog into repo_context.json
* run the original test suite at the base commit inside Docker; stop if it is not green.
  The passing node ids become the PASS_TO_PASS regression list for every task.
"""

from __future__ import annotations

import ast
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.core.database import Run, db
from backend.core.events import bus
from backend.pipeline.context import RunContext, StageFailed
from backend.pipeline.packager import TEMPLATES, render_dockerfile
from backend.services import docker_service, git_service


# ----------------------------------------------------------------------------- prepare
def prepare(ctx: RunContext) -> dict[str, Any]:
    bus.emit(ctx.run_id, "log", f"Cloning/fetching {ctx.adapter.url}", stage="prepare")
    git_service.ensure_mirror(ctx.adapter.url, ctx.mirror_dir)
    sha = git_service.resolve_sha(ctx.mirror_dir, ctx.ref)
    info = git_service.commit_info(ctx.mirror_dir, sha)
    git_service.make_worktree(ctx.mirror_dir, sha, ctx.repo_dir)
    if not git_service.is_clean(ctx.repo_dir):
        raise StageFailed("Worktree is not clean after checkout.")
    age_days = (datetime.now(timezone.utc) - datetime.fromisoformat(info["date"])).days
    ctx.base_commit = sha
    with db() as s:
        run = s.get(Run, ctx.run_id)
        run.base_commit = sha
    info["age_days"] = age_days
    later = git_service.later_history(ctx.mirror_dir, sha)
    info["later_commits_on_main"] = len(later)
    ctx.save_json("baseline/commit.json", info)
    bus.emit(ctx.run_id, "log", f"Pinned {ctx.ref} -> {sha} ({info['date'][:10]}, tags: {info['tags'] or '-'}; "
             f"{len(later)} later commits on main)", stage="prepare", payload=info)
    if age_days > 365:
        bus.emit(ctx.run_id, "log", f"Warning: base commit is {age_days} days old; the guide asks for a recent "
                 "stable commit.", stage="prepare", level="warning")
    return info


# ----------------------------------------------------------------------------- analyze
def _signature(fn: ast.FunctionDef | ast.AsyncFunctionDef) -> str:
    try:
        return f"{fn.name}({ast.unparse(fn.args)})"
    except Exception:
        return fn.name + "(...)"


def _module_summary(path: Path, root: Path) -> dict[str, Any]:
    src = path.read_text(encoding="utf-8")
    tree = ast.parse(src)
    doc = (ast.get_docstring(tree) or "").strip().splitlines()
    classes, functions = [], []
    for node in tree.body:
        if isinstance(node, ast.ClassDef):
            methods = [_signature(m) for m in node.body if isinstance(m, (ast.FunctionDef, ast.AsyncFunctionDef))
                       and (not m.name.startswith("_") or m.name == "__init__")]
            classes.append({"name": node.name, "bases": [ast.unparse(b) for b in node.bases],
                            "doc": (ast.get_docstring(node) or "").strip().split("\n\n")[0][:300],
                            "methods": methods[:40]})
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and not node.name.startswith("_"):
            functions.append({"signature": _signature(node),
                              "doc": (ast.get_docstring(node) or "").strip().split("\n\n")[0][:200]})
    return {"path": path.relative_to(root).as_posix(), "lines": src.count("\n") + 1,
            "doc": doc[0] if doc else "", "classes": classes, "functions": functions}


def analyze(ctx: RunContext) -> dict[str, Any]:
    root = ctx.repo_dir
    src_root = root / ctx.adapter.source_dir
    modules = [_module_summary(p, root) for p in sorted(src_root.rglob("*.py"))]
    init = (src_root / "__init__.py").read_text(encoding="utf-8")
    public_api = sorted(set(re.findall(r"^from \.\w+ import (\w+) as \1", init, re.M)))

    tests_root = root / ctx.adapter.tests_dir
    test_files = []
    for p in sorted(tests_root.rglob("test_*.py")):
        text = p.read_text(encoding="utf-8")
        test_files.append({"path": p.relative_to(root).as_posix(), "tests": len(re.findall(r"^\s*def test_", text, re.M))})
    conftest = (tests_root / "conftest.py").read_text(encoding="utf-8") if (tests_root / "conftest.py").exists() else ""
    fixtures = re.findall(r"@pytest\.fixture[^\n]*\n(?:@[^\n]*\n)*def (\w+)", conftest)
    example = (tests_root / "test_options.py").read_text(encoding="utf-8").splitlines()[:80]

    changelog = (root / ctx.adapter.changelog)
    changes = changelog.read_text(encoding="utf-8").splitlines()[:220] if changelog.exists() else []
    main_changes = git_service.show_file(ctx.mirror_dir, "origin/main", ctx.adapter.changelog).splitlines()[:120]
    later = git_service.later_history(ctx.mirror_dir, ctx.base_commit or "HEAD")

    context = {
        "repository": ctx.adapter.slug, "base_commit": ctx.base_commit, "ref": ctx.ref,
        "language": "python", "test_runner": "pytest", "source_dir": ctx.adapter.source_dir,
        "public_api": public_api, "modules": modules,
        "tests": {"files": test_files, "conftest_fixtures": fixtures, "style_example": "\n".join(example),
                  "conventions": [
                      "Tests use pytest with plain functions (no unittest classes).",
                      "CLIs are exercised with click.testing.CliRunner().invoke(cli, args).",
                      "The conftest `runner` fixture provides a CliRunner.",
                      "pyproject sets filterwarnings=error: tests must not emit warnings.",
                  ]},
        "changelog_head_at_base": "\n".join(changes),
        "changelog_head_on_main": "\n".join(main_changes),
        "later_commit_subjects": [c["subject"] for c in later],
    }
    ctx.save_json("repo_context.json", context)
    bus.emit(ctx.run_id, "log", f"Analyzed {len(modules)} modules, {len(public_api)} public names, "
             f"{sum(t['tests'] for t in test_files)} existing tests", stage="analyze")
    return context


def context_digest(context: dict[str, Any], max_chars: int = 80000) -> str:
    """Compact textual summary of the repository for prompts."""
    lines = [f"Repository {context['repository']} @ {context['base_commit']}",
             f"Public API (click.*): {', '.join(context['public_api'])}", ""]
    for m in context["modules"]:
        lines.append(f"## {m['path']} ({m['lines']} lines) {m['doc']}")
        for c in m["classes"]:
            lines.append(f"  class {c['name']}({', '.join(c['bases'])}): {c['doc'][:160]}")
            for meth in c["methods"][:25]:
                lines.append(f"    - {meth[:160]}")
        for f in m["functions"]:
            lines.append(f"  def {f['signature'][:180]}  # {f['doc'][:100]}")
    text = "\n".join(lines)
    return text[:max_chars]


# ---------------------------------------------------------------------------- baseline
BASELINE_SCRIPT = r"""
set -u
cd /app
TASKOS_RESULTS=/out/baseline.json PYTHONPATH=/plugin timeout 1500 /usr/local/bin/python -m pytest \
  -p taskos_pytest_plugin -p no:cacheprovider -q tests > /out/baseline.log 2>&1
echo "pytest exit: $?"
tail -n 3 /out/baseline.log
"""


async def baseline(ctx: RunContext) -> dict[str, Any]:
    assert ctx.base_commit
    ctx.env_dir.mkdir(parents=True, exist_ok=True)
    (ctx.env_dir / "Dockerfile").write_text(render_dockerfile(ctx.adapter, ctx.base_commit), encoding="utf-8")
    ok, msg = docker_service.docker_available()
    if not ok:
        raise StageFailed(f"Docker is required for the baseline run: {msg}. Install/start Docker Desktop, "
                          "then `taskos resume " + ctx.run_id + "`.")
    out = ctx.run_dir / "baseline"
    out.mkdir(parents=True, exist_ok=True)
    bus.emit(ctx.run_id, "log", f"Building task environment image {ctx.image_tag}", stage="baseline")
    await docker_service.ensure_image(ctx.env_dir, ctx.image_tag, log_path=out / "docker_build.log")
    bus.emit(ctx.run_id, "log", "Running the original test suite at the base commit (in Docker, no network)",
             stage="baseline")
    res = await docker_service.run_script(
        ctx.image_tag, BASELINE_SCRIPT,
        mounts=[(TEMPLATES, "/plugin", True), (out, "/out", False)], log_path=out / "container.log",
    )
    results_file = out / "baseline.json"
    if not results_file.exists():
        raise StageFailed(f"Baseline test run produced no results (exit {res.returncode}). See {out/'container.log'}")
    results = json.loads(results_file.read_text(encoding="utf-8"))["results"]
    counts: dict[str, int] = {}
    for v in results.values():
        counts[v] = counts.get(v, 0) + 1
    failing = sorted(k for k, v in results.items() if v in ("failed", "error", "collection_error"))
    p2p = sorted(k for k, v in results.items() if v == "passed")
    summary = {"counts": counts, "failing": failing, "p2p_count": len(p2p), "image": ctx.image_tag}
    ctx.save_json("baseline/summary.json", summary)
    ctx.save_json("baseline/p2p.json", p2p)
    if failing:
        raise StageFailed(f"Baseline is not green at {ctx.base_commit}: {len(failing)} failing tests "
                          f"(e.g. {failing[:3]}). TaskOS will not change the baseline; choose another ref.")
    bus.emit(ctx.run_id, "log", f"Baseline green: {counts}", stage="baseline", payload=summary)
    return summary

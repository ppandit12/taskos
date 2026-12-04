"""TaskOS command-line interface. Calls the same orchestrator as the web dashboard.

  taskos doctor
  taskos run --repo click --ref 8.5.1 --n 5
  taskos resume <run_id>
  taskos validate <task_dir> [--repeats 3]
  taskos report <run_id>
  taskos ui
  taskos fixture            # build + validate the hand-written milestone-1 task
  taskos runs               # list runs
"""

from __future__ import annotations

import asyncio
import json
import logging
import sys
import webbrowser
from pathlib import Path
from typing import Optional

import typer
from rich.console import Console
from rich.table import Table

from backend.core.config import settings

app = typer.Typer(add_completion=False, no_args_is_help=True, help="TaskOS - Harbor coding task factory")
console = Console()


def _logging(verbose: bool) -> None:
    logging.basicConfig(level=logging.INFO if verbose else logging.WARNING,
                        format="%(asctime)s %(message)s", datefmt="%H:%M:%S")


def _follow(run_id: str):
    """Print run events to the terminal while a run executes in this process."""
    from backend.core.database import RunEvent, db

    last = 0

    async def pump(stop: asyncio.Event):
        nonlocal last
        while not stop.is_set():
            with db() as s:
                evs = s.query(RunEvent).filter(RunEvent.run_id == run_id, RunEvent.id > last).order_by(RunEvent.id).all()
                rows = [(e.id, e.created_at, e.level, e.event_type, e.task_id, e.message) for e in evs]
            for eid, ts, level, etype, tid, msg in rows:
                last = eid
                style = {"error": "red", "warning": "yellow"}.get(level, "white")
                who = f"[dim]{tid}[/dim] " if tid else ""
                console.print(f"[dim]{ts:%H:%M:%S}[/dim] [{style}]{etype:<18}[/{style}] {who}{msg}")
            try:
                await asyncio.wait_for(stop.wait(), 1.0)
            except asyncio.TimeoutError:
                pass
    return pump


async def _run_with_follow(run_id: str) -> str:
    from backend.core import orchestrator
    stop = asyncio.Event()
    pump = asyncio.create_task(_follow(run_id)(stop))
    try:
        return await orchestrator.execute(run_id)
    finally:
        await asyncio.sleep(1.2)
        stop.set()
        await pump


@app.command()
def doctor() -> None:
    """Check Python, Git, Docker, Harbor 0.25.x and model configuration."""
    from backend.services.doctor import ready_for_real_run, run_checks
    checks = run_checks()
    t = Table(title="TaskOS environment check")
    t.add_column("Check"), t.add_column("Status"), t.add_column("Detail"), t.add_column("Fix")
    for c in checks:
        status = "[green]✓ OK[/green]" if c["ok"] else ("[red]✗ FAIL[/red]" if c["required"] else "[yellow]! optional[/yellow]")
        t.add_row(c["label"], status, c["detail"], c["fix"] or "")
    console.print(t)
    if ready_for_real_run(checks):
        console.print("[green]Ready for a real run.[/green]")
    else:
        console.print("[red]Not ready for a real run.[/red] Fix the failing checks above and re-run `taskos doctor`.")
        raise typer.Exit(1)


@app.command()
def run(
    repo: str = typer.Option("click", help="Approved repository (Track 1 allowlist)"),
    ref: Optional[str] = typer.Option(None, help="Verified tag or commit (default: adapter default_ref)"),
    n: int = typer.Option(5, "--n", help="Number of accepted tasks to produce"),
    budget: float = typer.Option(25.0, help="LLM budget in USD"),
    repeats: int = typer.Option(3, help="Harbor NOP/Oracle repeats per task"),
    concurrency: int = typer.Option(2, help="Tasks processed in parallel"),
    no_mutation: bool = typer.Option(False, help="Skip mutation testing"),
    no_second_solver: bool = typer.Option(False, help="Skip the independent second solver"),
    verbose: bool = typer.Option(False, "-v"),
) -> None:
    """Start a full run: analyze -> ideate -> filter -> generate -> validate -> package -> report."""
    _logging(verbose)
    from backend.core import orchestrator
    run_id = orchestrator.create_run(repo, ref, {
        "n_tasks": n, "harbor_repeats": repeats, "concurrency": concurrency,
        "mutation": not no_mutation, "second_solver": not no_second_solver,
    }, budget_usd=budget)
    console.print(f"Run [bold]{run_id}[/bold] created. Resume any time with `taskos resume {run_id}`.")
    status = asyncio.run(_run_with_follow(run_id))
    console.print(f"Run {run_id} finished with status [bold]{status}[/bold]. Report: `taskos report {run_id}`")


@app.command()
def resume(run_id: str, verbose: bool = typer.Option(False, "-v")) -> None:
    """Resume an interrupted, paused, failed or cancelled run from its last completed stage."""
    _logging(verbose)
    status = asyncio.run(_run_with_follow(run_id))
    console.print(f"Run {run_id} finished with status [bold]{status}[/bold].")


@app.command()
def validate(task_dir: Path, repeats: int = typer.Option(1, help="Repeat NOP and Oracle k times")) -> None:
    """Validate any Harbor task folder with Harbor NOP (expect 0.0) and Oracle (expect 1.0)."""
    from backend.pipeline.standalone import validate_task_dir
    rep = asyncio.run(validate_task_dir(task_dir, repeats))
    for agent in ("nop", "oracle"):
        r = rep[agent]
        mark = "[green]✓[/green]" if r["passed"] else "[red]✗[/red]"
        console.print(f"{mark} {agent.upper():<6} rewards={r['rewards']} expected={r['expected']}  ({r['command']})")
    if rep["structure_problems"]:
        console.print(f"[red]Structure problems:[/red] {rep['structure_problems']}")
    console.print(f"{'[green]ACCEPTED' if rep['accepted'] else '[red]NOT ACCEPTED'}[/] - report: {rep['report_path']}")
    raise typer.Exit(0 if rep["accepted"] else 1)


@app.command()
def fixture(validate_after: bool = typer.Option(True, "--validate/--no-validate"),
            repeats: int = typer.Option(1)) -> None:
    """Build the hand-written milestone-1 task (Click IntRange step) and validate it with Harbor."""
    from backend.pipeline.standalone import build_fixture, validate_task_dir
    info = asyncio.run(build_fixture())
    console.print(f"Built fixture: {info}")
    if validate_after:
        rep = asyncio.run(validate_task_dir(Path(info["task_dir"]), repeats))
        console.print(json.dumps({a: rep[a]["rewards"] for a in ("nop", "oracle")}), f"accepted={rep['accepted']}")
        raise typer.Exit(0 if rep["accepted"] else 1)


@app.command()
def report(run_id: str, open_browser: bool = typer.Option(False, "--open")) -> None:
    """(Re)build the HTML + JSON evidence report for a run."""
    from backend.services.report_service import build_report
    paths = build_report(run_id)
    console.print(f"JSON: {paths['json']}\nHTML: {paths['html']}")
    if open_browser:
        webbrowser.open(paths["html"].resolve().as_uri())


@app.command()
def runs() -> None:
    """List runs."""
    from backend.core.database import Run, Task, db
    t = Table("Run", "Repo @ ref", "Status", "Stage", "Accepted", "Spent", "Started")
    with db() as s:
        for r in s.query(Run).order_by(Run.started_at.desc()).all():
            acc = s.query(Task).filter(Task.run_id == r.id, Task.state.in_(["ACCEPTED", "PACKAGED"])).count()
            t.add_row(r.id, f"{r.repository} @ {r.ref}", r.status, r.stage, str(acc), f"${r.spent_usd:.2f}",
                      f"{r.started_at:%Y-%m-%d %H:%M}")
    console.print(t)


@app.command()
def ui(host: str = "127.0.0.1", port: int = 8765, open_browser: bool = typer.Option(True, "--open/--no-open")) -> None:
    """Start the API + dashboard (http://127.0.0.1:8765)."""
    import uvicorn
    if open_browser:
        webbrowser.open(f"http://{host}:{port}")
    uvicorn.run("backend.api.main:app", host=host, port=port, log_level="info")


def main() -> None:
    if sys.platform == "win32":
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass
    settings.ensure_dirs()
    app()


if __name__ == "__main__":
    main()

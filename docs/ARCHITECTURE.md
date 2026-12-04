# Architecture

## Components

```
 ┌──────────── Frontend (React + Vite + TS + Tailwind) ────────────┐
 │ Welcome · Setup · New run · Live board · Task · Variation · Evidence │
 │ TanStack Query (state) · Zustand (UI) · SSE (live events) · Recharts │
 └───────────────────────────────┬──────────────────────────────────┘
                                 │ REST + Server-Sent Events
 ┌───────────── FastAPI (backend/api/main.py) ─────────┐   ┌─ CLI (typer) ─┐
 │ /api/runs · /api/tasks · /events (SSE) · /report     │   │ doctor run     │
 └───────────────────────────┬─────────────────────────┘   │ resume validate│
                             │                             │ report ui      │
                 ┌───────────▼─────────────┐◄──────────────┘ fixture runs   │
                 │ Orchestrator (asyncio)  │   one engine for CLI and UI
                 │ stages · worker pool(2) │
                 └──┬──────────┬───────────┘
        ┌───────────┘          └─────────────┐
 ┌──────▼──────┐  ┌──────────────┐  ┌────────▼────────┐  ┌──────────────┐
 │ Pipeline    │  │ LLM gateway  │  │ Docker service  │  │ Harbor 0.25  │
 │ analyzer    │  │ prompts v1   │  │ --network none  │  │ NOP / Oracle │
 │ ideator     │  │ cache, cost  │  │ cpu/mem/pids    │  │ trials       │
 │ filter      │  │ budget       │  └─────────────────┘  └──────────────┘
 │ generator   │  └──────────────┘
 │ validator   │      ┌────────────────────────────┐
 │ repair      │      │ SQLite (SQLAlchemy 2.0)    │
 │ packager    │      │ runs · candidates · tasks  │
 └─────────────┘      │ validation · events · calls│
                      └────────────────────────────┘
```

## Pipeline stages

| # | Stage | Module | Output |
|---|---|---|---|
| 1 | prepare | `pipeline/analyzer.py` | Mirror clone, ref resolved to a 40-char SHA, clean detached worktree |
| 2 | analyze | `pipeline/analyzer.py` | `repo_context.json`: modules, public API, test conventions, changelogs, later commits |
| 3 | baseline | `pipeline/analyzer.py` | Full original test suite in Docker; must be green. Passing node ids become PASS_TO_PASS |
| 4 | ideate | `pipeline/ideator.py` | ~18 feature candidates across the adapter's feature families |
| 5 | filter | `pipeline/variation_filter.py` | Rejects bug fixes, out-of-scope ideas, untestable ideas and upstream leaks; greedy distinct selection; variation matrix |
| 6 | build | `core/orchestrator.py` | Per task: generate → validate → repair (max 1 + 3 attempts); reserves replace rejected tasks |
| 7 | package | `pipeline/packager.py` | `output/<run>/task_00N_slug/`, checksums, zip |
| 8 | report | `services/report_service.py` | `report.html` + `report.json` |

Each completed stage is recorded on the run. `resume` skips completed stages, and tasks continue
from their persisted state.

## Task state machine (`core/state_machine.py`)

```
QUEUED → GENERATING → VALIDATING → ACCEPTED → PACKAGED
              ▲            │
              └─ REPAIRING ◄┘   (attempt < max)      VALIDATING → REJECTED (attempt limit)
```

Every transition is validated against an allow-list, persisted, and emitted as a `task.state` event.

## Information boundaries

| Producer | Sees | Never sees |
|---|---|---|
| Spec writer | repository context, candidate idea | — |
| Test writer | spec, public API, test conventions | the reference solution |
| Solution writer | spec, relevant source files | the hidden tests |
| Second solver | spec, source files | tests, reference solution |
| Repair feedback to the solution writer | test-side failure messages (`test_side_only`) | test source |

## Events and live updates

`core/events.py` writes every event to SQLite first and then fans it out to subscribers. The SSE
endpoint replays persisted events after `Last-Event-ID`, so a dashboard that reconnects (or a
browser opened mid-run) never misses state.

## Data model (`core/database.py`)

Run, Candidate, Task, ValidationResult, RepairAttempt, RunEvent, ModelCall (tokens, cost, prompt
version, cache hit), Artifact. SQLite runs in WAL mode.

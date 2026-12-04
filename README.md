# TaskOS — a local factory for Harbor-validated coding tasks

Team MARG · Innodata AI Hackathon · Track 1 (Coding Task Factory)

TaskOS takes one approved repository (`pallets/click`) at a pinned 40-character commit and produces
**five substantively different feature-development tasks** (no bug fixes). Each task ships as a
Harbor 0.25 task folder, and TaskOS accepts it only after proving it:

| Gate | Requirement |
|---|---|
| NOP agent (unchanged repository) | reward **0.0** on every repeat (×3) |
| Oracle agent (reference solution) | reward **1.0** on every repeat (×3) |
| Regression suite | every original test still passes with the solution applied |
| Mutation testing | hidden tests kill **≥ 80%** of mutants of the solution's added lines |
| Second solver | an independent model solves the task from the specification alone |
| Upstream-leak check | the feature does not exist in the repository's later history |
| Variation matrix | the five features differ in behaviour, acceptance criteria and API |

The CLI and the dashboard drive the **same orchestrator**, so a run started in one can be watched,
resumed or exported from the other.

## Quick start

Requirements: Python ≥ 3.12 (Harbor needs it), Git, Docker Desktop (running), Node 20+ (only to
rebuild the dashboard), and Claude API access.

```bash
cd taskos
python -m venv .venv
.venv/Scripts/activate            # Windows (macOS/Linux: source .venv/bin/activate)
pip install -e ".[test]"

ant auth login                     # or: copy .env.example .env and set ANTHROPIC_API_KEY
python -m backend doctor           # every check must be green; failures print the fix command

cd frontend && npm install && npm run build && cd ..
python -m backend ui               # dashboard + API at http://127.0.0.1:8765
```

If Claude Code warns that its own `/login` is expiring or has ended, run `/login` there before
`ant auth login`.

### Docker Compose (alternative)

```bash
docker compose up --build          # http://127.0.0.1:8765
```

The container uses the host's Docker daemon through `/var/run/docker.sock` to run Harbor and the
validation containers. Data is kept in `./data`, which is mounted at the same absolute path inside
the container so the host daemon can resolve bind mounts. Socket access gives the container
control of the host's Docker. Use Compose only on a machine you trust, or use the venv setup above.

## Commands

| Command | What it does |
|---|---|
| `python -m backend doctor` | Checks Python, Git, Docker, Harbor, model access and disk space. Each failure prints its fix. |
| `python -m backend fixture` | **Milestone 1.** Builds the hand-written task (`IntRange(step=...)`) and runs Harbor NOP and Oracle on it. |
| `python -m backend run --repo click --ref 8.5.1 --n 5` | Full run: pin → baseline → ideate → filter → build and check → package → report. |
| `python -m backend resume <run_id>` | Continues an interrupted, paused or failed run from its last completed stage. |
| `python -m backend validate <task_dir> --repeats 3` | Runs Harbor NOP and Oracle on any Harbor task folder. |
| `python -m backend report <run_id> --open` | Rebuilds the HTML and JSON evidence report. |
| `python -m backend runs` | Lists runs. |
| `python -m backend ui` | Starts the API and dashboard. |

After `pip install -e .`, `taskos <command>` works too.

## Outputs

```
output/<run_id>/task_00N_<slug>/   Harbor task folders (instruction.md, task.toml, environment/, solution/, tests/)
output/<run_id>/task_00N_<slug>/validation_report.json   rewards, mutation results, SHA-256 checksums
output/<run_id>.zip                everything above in one archive
reports/<run_id>/report.html|json  evidence report
runs/<run_id>/                     full working state: prompts, model outputs, logs, Harbor jobs
runs/taskos.db                     SQLite: runs, tasks, validation results, events, model calls
```

Any exported task can be checked independently with Harbor itself:

```bash
harbor run -p output/<run_id>/task_001_<slug> -a nop -k 3      # expect reward 0.0
harbor run -p output/<run_id>/task_001_<slug> -a oracle -k 3   # expect reward 1.0
```

## Dashboard

| Screen | Purpose |
|---|---|
| Welcome | Start a run, open the demo, list recent runs |
| Setup check | The `doctor` checks, with copyable fix commands and Retry |
| New run | A four-step wizard: repository and ref, tasks and checks, limits, review |
| Live board | Stage tracker, budget, elapsed time, Kanban (Waiting → Creating → Checking → Needs repair → Passed / Not passed), live log over Server-Sent Events |
| Task detail | Specification, hidden tests, solution diff, validation runs and mutants, package files, repair history, log viewer |
| Variation matrix | Pairwise similarity of the selected features and every filter decision |
| Evidence & export | Gate table, mutation chart, HTML and JSON reports, zip download |

**Demo mode** (`/runs/demo`) shows a recorded, simulated run, so the interface can be explored
without Docker or an API key. Every demo screen carries a "DEMO MODE · SIMULATED DATA" banner.
Task 1 in the demo is the real hand-written milestone task; the rest is illustrative. The data is
regenerated with `python scripts/make_demo.py`.

## Tests

```bash
python -m pytest            # 23 unit and integration tests (no Docker or API key needed)
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): components, pipeline, state machine, data model
- [docs/TECHNICAL.md](docs/TECHNICAL.md): how each gate works and why
- [docs/MODELS_AND_TOOLS.md](docs/MODELS_AND_TOOLS.md): every model and tool used, declared
- [docs/ASSUMPTIONS_AND_LIMITATIONS.md](docs/ASSUMPTIONS_AND_LIMITATIONS.md): assumptions, known limits, deviations from the blueprint

## Windows note

On machines with Smart App Control enabled, unsigned binaries can be blocked. TaskOS works around
this as follows:

- It uses the python.org Python 3.12 build.
- It invokes Harbor through the interpreter (`python -c "from harbor.cli.main import app; app()"`), not `harbor.exe`.
- It avoids packages with unsigned native extensions (no LiteLLM; SQLAlchemy is used synchronously).
- The dashboard build uses `@rollup/wasm-node`; see the `overrides` block in `frontend/package.json`.

Set `TASKOS_HARBOR_CMD` to override the Harbor command.

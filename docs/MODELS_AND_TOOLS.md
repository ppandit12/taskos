# Models and tools (declared)

## Language models

| Role | Default model | Prompt | Notes |
|---|---|---|---|
| Ideation | `claude-sonnet-5-5` | `ideate.v1` | ~18 candidates per run |
| Upstream-leak judge | `claude-sonnet-5-5` | `upstream_judge.v1` | only called when the heuristic screen finds hits |
| Specification | `claude-opus-5-5` | `spec.v1` | |
| Hidden tests | `claude-opus-5-5` | `tests.v1` | never sees the solution |
| Reference solution | `claude-opus-5-5` | `solution.v1` | never sees the tests |
| Failure triage | `claude-sonnet-5-5` | `triage.v1`, `mutation_hints.v1` | repair planning |
| Second solver | `claude-sonnet-5-5` | `solver.v1` | spec only; independent of the reference solution |
| Second-solver triage | `claude-sonnet-5-5` | `solver_triage.v1` | spec insufficient, or solver error? |

- **Provider:** Anthropic API through the official `anthropic` Python SDK. Calls use streaming,
  adaptive thinking and server-side model fallback.
- **Overrides:** `TASKOS_MODEL_STRONG`, `TASKOS_MODEL_FAST` and `TASKOS_MODEL_SOLVER` change the
  models. `TASKOS_LLM_PROVIDER=openai` switches to any OpenAI-compatible endpoint.
- **Records:** every call is stored in the `model_calls` table with model, prompt version, tokens,
  cost and cache hit, and summarised in the evidence report.
- **Credentials:** `ant auth login` (browser sign-in), or `ANTHROPIC_API_KEY` in `.env`. They are
  never written to disk by TaskOS.

## Tools and libraries

| Tool | Version | Use |
|---|---|---|
| Harbor | 0.25.x | Task format, NOP and Oracle agents, trials, rewards |
| Docker | 24+ | Baseline, prechecks, mutation runs, Harbor environments |
| Git | 2.40+ | Mirror, pinning, worktrees, patches |
| Python | 3.12 | Backend (Harbor requires ≥ 3.12); task images use `python:3.11-slim` |
| pytest | 8.4.1 (pinned in the task images) | Test execution |
| FastAPI, Uvicorn | 0.115+, 0.30+ | API, SSE |
| SQLAlchemy | 2.0 | SQLite persistence |
| Pydantic | 2.x | Schemas |
| Jinja2 | 3.x | Dockerfile, task.toml and report templates |
| Typer, Rich | | CLI |
| React 18, Vite 6, TypeScript 5.6, Tailwind 3.4 | | Dashboard |
| TanStack Query 5, Zustand 5, Recharts 2, lucide-react | | Dashboard state, charts, icons |

## Repository

`pallets/click` (BSD-3-Clause) at tag `8.5.1`, commit `cf19179e8e2fd54c601378cec9e0d21bb12b6fb1`.

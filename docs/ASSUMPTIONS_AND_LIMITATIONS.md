# Assumptions, limitations and deviations

## Assumptions

- **Repository.** The Track 1 repository is `pallets/click`, pinned at the `8.5.1` release
  (`cf19179e…`). Any other approved repository needs an adapter YAML in `backend/adapters/`.
- **Network.** Task environments may download dependencies at build time. Agent and verifier
  phases run with `network_mode = "no-network"`.
- **"Substantively different"** means a different user-visible behaviour, different acceptance
  criteria and a different public API addition. Sharing a source file is allowed when those differ.
- **Grading** follows SWE-bench conventions:
  - FAIL_TO_PASS and PASS_TO_PASS lists are derived empirically, not declared by a model.
  - `skipped` and `xfailed` count as passing for PASS_TO_PASS.

## Deviations from the blueprint

| Blueprint | TaskOS | Reason |
|---|---|---|
| `pip install -e ".[dev]"` | `pip install -e . pytest==8.4.1` | In Click 8.5.1, `dev` is a PEP 735 dependency group, not an extra |
| Oracle applies the patch via the harness | `solution/solve.sh` runs `git apply /solution/solution.patch` | This is Harbor 0.25's actual Oracle contract |
| Tests in a separate verifier container | `[verifier] environment_mode = "shared"` | The tests must run against the agent's modified `/app` |
| LiteLLM gateway | Own gateway on the official `anthropic` SDK (plus an OpenAI-compatible fallback over httpx) | LiteLLM's native module is blocked by Windows Smart App Control on the dev machine; fewer dependencies |
| Async SQLAlchemy | Synchronous SQLAlchemy behind `asyncio.to_thread` | greenlet (needed by async SQLAlchemy) is blocked by Smart App Control |
| `to_info_dict` reports new parameters | The milestone task leaves `to_info_dict` unchanged | Changing it breaks the existing `test_info_dict` regression test |
| shadcn/ui components | shadcn-style components written in the repo (`components/ui.tsx`) | Same look and API, no generator step |

## Known limitations

- **Docker.** Docker is required for every real gate. Without it, runs stop at the baseline stage
  with a clear message, and only the demo works.
- **Cost and time.** A full 5-task run makes several dozen model calls and about 30–60 container
  runs. The budget and time limits pause the run; `resume` continues it.
- **Mutation testing** covers only lines the patch adds, with a capped number of mutants (30). It
  is a strong signal, not a proof of test adequacy.
- **Upstream-leak detection** is heuristic matching plus an LLM judge. It can miss a feature that
  was added upstream under different names.
- **Second solver.** A second-solver success is evidence that the spec is sufficient, not a
  guarantee. A failure is triaged rather than treated as automatically fatal.
- **Docker Compose mode** needs the host Docker socket. Data must live under the mounted data
  directory (handled automatically through `TASKOS_IN_CONTAINER`).
- **Demo mode** data is simulated. Only demo task 1 (the hand-written milestone task) contains real
  artifacts.
- **Verification status.** The Compose image and the full pipeline against live Harbor trials could
  not be exercised on the development machine before submission, because it had no Docker. The
  unit tests (23) and the real prepare and analyze stages against Click have been run.

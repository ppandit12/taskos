# Technical explanation

## 1. Pinning and the baseline

`git_service.ensure_mirror` clones `pallets/click` without a checkout, with `core.autocrlf=false`
and `core.eol=lf`, so patches stay byte-identical on Windows. The ref (default tag `8.5.1`) is
resolved to `cf19179e8e2fd54c601378cec9e0d21bb12b6fb1` and checked out detached.

The task environment's Dockerfile (`templates/task/Dockerfile.j2`) fetches exactly that SHA,
verifies it, removes `.git`, installs Click in editable mode with a pinned pytest, and creates a
fresh baseline commit. That baseline commit is what lets `git apply` and `git diff` work inside the
container.

The baseline stage runs the full suite inside that image (`--network none`). If any test fails,
the run stops: TaskOS never builds tasks on a red baseline.

## 2. Ideation and the distinctness filter

The fast model proposes about 18 features, each with a category, behaviour, acceptance criteria,
new API and likely files. The filter then screens each one:

1. **Bug-fix or refactor:** rejected by regex and by the model's own `is_bug_fix` flag.
2. **Scope:** network, credential and security features are rejected.
3. **Testability:** fewer than 3 acceptance criteria means rejection.
4. **Novelty:** a soft signal only. A name may legitimately already exist. The real existence test
   is empirical: the feature's tests must fail on the untouched repository.
5. **Upstream leak:** each candidate's new identifiers and title words are matched against code
   added on `main` after the base commit, the commit subjects and the new changelog entries. Any
   hits go to an LLM judge (`upstream_judge.v1`), which separates real leaks from coincidences.

Selection is greedy: first one candidate per category, then the remaining slots. A candidate whose
behaviour text has Jaccard similarity ≥ 0.34 to an already-selected one is rejected, and so is one
that shares both symbols and new API with it. Eligible leftovers become **reserves**, and a reserve
replaces any task that is finally rejected.

## 3. Generation (`pipeline/generator.py`)

There are three separate model calls, each with its own versioned prompt:

- `spec.v1` writes `instruction.md`.
- `tests.v1` writes the hidden tests from the spec.
- `solution.v1` writes SEARCH/REPLACE edits from the spec and the source.

The edits are applied to a clean worktree, confined to `src/click/`, and turned into
`solution.patch` with `git diff`. The test module is checked statically: it must parse, contain
≥ 4 tests, and use no network or subprocess modules.

## 4. Validation (`pipeline/validator.py`)

1. **Precheck (Docker, no network).**
   - Run the feature tests on the unchanged repository. Tests that fail there become
     FAIL_TO_PASS; tests that pass there are moved to PASS_TO_PASS.
   - `git apply` the patch, then run the full suite.
   - The precheck rejects the attempt if fewer than 5 FAIL_TO_PASS tests remain, if the patch does
     not apply, if any feature test still fails, or if any regression appears.
2. **Package.** `packager.build_task_dir` writes a Harbor 0.25 folder:
   - `tests/test.sh` restores the regression suite, adds the hidden tests, runs pytest with a small
     result plugin, and grades.
   - `grade.py` uses SWE-bench rules: any PASS_TO_PASS failure gives reward 0, otherwise the reward
     is the passed fraction of FAIL_TO_PASS.
   - The folder is loaded with Harbor's own `Task` model as a structure check.
3. **Harbor NOP ×3 and Oracle ×3.** Real `harbor run` trials. Every NOP reward must be 0.0 and
   every Oracle reward must be 1.0. Unequal repeats count as non-determinism.
4. **Mutation gate.** AST mutants (comparison, arithmetic, boolean and constant flips,
   `return None`, negated conditions) are generated only on lines the patch adds. They are run in
   the container against the hidden tests, and the score must be ≥ 80%.
5. **Second solver.** A different model solves the task from `instruction.md` alone, and its patch
   is graded with the same tests. If it fails, `solver_triage.v1` decides whether the spec was
   insufficient (which means repair) or the solver simply made a mistake (which is acceptable).
6. **Upstream verdict** from the filter.

## 5. Repair (`pipeline/repair.py`)

Each failure category maps to targeted feedback and a decision about which artifact to regenerate:

| Failure | Regenerates |
|---|---|
| Feature tests already pass at baseline | tests |
| Patch does not apply | solution |
| Regression broken | solution |
| Mutants survive | tests, with the surviving mutants |
| Spec insufficient for the second solver | spec (with clarifications) |
| Feature tests fail with the solution | triage decides: tests, solution or spec |
| Harbor or infrastructure error | nothing; re-validates the same artifacts |

When the evidence is ambiguous, `triage.v1` decides between "tests wrong" and "solution wrong".
Repairs stop after 3 attempts and the task is rejected, which promotes a reserve.

## 6. Cost and safety controls

- Every model call is cached by a SHA-256 of (model, prompt version, inputs). It is recorded with
  tokens and cost, and charged against the run's budget. Reaching the budget or the time limit
  pauses the run, which can then be resumed.
- All containers run with `--network none`, `--cpus`, `--memory`, `--pids-limit 1024` and
  `no-new-privileges`. Source mounts are read-only.
- Git commands are always argument arrays, never shell strings. Refs are validated, and file paths
  from model output are confined with `safe_relpath`.

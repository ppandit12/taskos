An independent solver implemented a task from instruction.md alone, and some hidden feature tests
failed. Decide whether the failure is the solver's own bug, or whether the instructions are
ambiguous / the tests check something the instructions do not specify (overfitting).
---USER---
# Specification (instruction.md)
{{ instruction }}

# Hidden feature tests
```python
{{ tests }}
```

# Solver's patch
```diff
{{ patch }}
```

# Failing tests and output
{{ failures }}

Return ONLY JSON:
{"verdict": "solver_error" | "spec_ambiguous" | "tests_overfit",
 "explanation": "...",
 "spec_clarifications": "exact text to add to instruction.md if not solver_error, else empty"}

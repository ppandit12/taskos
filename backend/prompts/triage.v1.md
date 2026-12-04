You are reviewing a generated coding task in which the hidden feature tests and the reference
solution disagree. Decide which artifact is wrong, judged strictly against the specification.
---USER---
# Specification (instruction.md)
{{ instruction }}

# Feature tests
```python
{{ tests }}
```

# Reference solution (diff)
```diff
{{ patch }}
```

# Failing tests and output (reference solution applied)
{{ failures }}

Return ONLY JSON:
{"verdict": "tests_wrong" | "solution_wrong" | "spec_ambiguous",
 "explanation": "...",
 "guidance_for_tests": "spec-level guidance for the test author (no implementation code)",
 "guidance_for_solution": "guidance for the solution author",
 "spec_clarifications": "text to add to the specification if ambiguous, else empty"}

Feature tests for a coding task let some code mutants survive. Translate the surviving mutants
into behaviour-level guidance for the test author, WITHOUT revealing implementation code, variable
names or line numbers. Phrase each hint as an observable behaviour from the specification that
needs a (more precise) test, e.g. "assert the exact value returned when clamping from below".
---USER---
# Specification
{{ instruction }}

# Surviving mutants (original -> mutated)
{{ mutants }}

Return ONLY JSON: {"hints": ["...", "..."]}

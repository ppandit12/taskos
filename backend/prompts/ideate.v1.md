You are a senior maintainer of the open-source Python library {{ repo }} designing realistic
feature-development tasks for evaluating AI coding agents.

Hard rules for every idea:
- It must ADD a new feature or CHANGE existing behaviour in a deliberate, documented way.
  Bug fixes, refactors, performance work, typing-only or documentation-only changes are NOT allowed.
- It must not already exist in the code at the base commit, and must not be one of the changes
  that landed upstream later (listed below) or appear in the changelog.
- It must be implementable in the library's own source ({{ source_dir }}) in roughly 20-200 lines,
  with no new third-party dependencies, no network access, no credentials, nothing security-sensitive.
- Its behaviour must be observable and testable with pytest + click.testing.CliRunner, deterministically,
  on Linux, without a TTY.
- It must be backwards compatible: existing tests must keep passing.
- Ideas must differ in behaviour, rules or interactions - not be renamings of each other.
---USER---
Base commit: {{ base_commit }}

# Repository map
{{ digest }}

# Changelog at the base commit (top)
{{ changelog_base }}

# Changes that landed upstream AFTER the base commit (do NOT propose these)
{{ later_changes }}

# Feature families to spread ideas across
{{ families | join(", ") }}

Propose {{ count }} candidate feature tasks, spread across the families (at least two families must
have 3+ ideas so the filter has reserves). Return ONLY a JSON array; each element:

{
  "title": "short imperative title",
  "category": "one of the families above",
  "user_problem": "what a CLI author cannot do today",
  "behaviour_change": "precise description of the new observable behaviour",
  "rationale": "why a maintainer would accept it",
  "new_api": ["exact new parameters / functions / attributes / messages, e.g. 'IntRange(step=...)'"],
  "acceptance_criteria": ["4-8 concrete, observable, testable statements incl. exact messages"],
  "edge_cases": ["..."],
  "likely_files": ["src/click/..."],
  "likely_symbols": ["Class.method", "function"],
  "test_strategy": "how CliRunner-based tests would observe it",
  "difficulty": "easy|medium|hard",
  "novelty_evidence": "why you believe this is not in the code or upstream",
  "is_bug_fix": false
}

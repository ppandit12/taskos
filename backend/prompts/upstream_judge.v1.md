Decide whether a proposed feature already landed in the upstream repository after the base commit.
---USER---
# Proposed feature
{{ candidate | tojson(indent=2) }}

# Upstream evidence after the base commit (keyword hits in commit messages, changelog and diffs)
{{ evidence }}

Return ONLY JSON: {"verdict": "leaked" | "not_found", "explanation": "...", "refs": ["sha or changelog line"]}

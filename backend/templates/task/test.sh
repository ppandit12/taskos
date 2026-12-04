#!/bin/bash
# TaskOS verifier for Harbor 0.25.x (runs in the agent's container: environment_mode=shared).
#  1. restore the pristine upstream regression tests (agents cannot weaken them)
#  2. add the hidden feature tests
#  3. run pytest, recording every node id's outcome
#  4. grade with SWE-bench-style FAIL_TO_PASS / PASS_TO_PASS lists:
#       any PASS_TO_PASS regression -> reward 0.0
#       otherwise reward = passing FAIL_TO_PASS / total FAIL_TO_PASS
# The reward file is (re)written on every code path; interpreters use absolute paths.
set -u
PY=/usr/local/bin/python
OUT=/logs/verifier
mkdir -p "$OUT"
echo 0 > "$OUT/reward.txt"

cd /app || exit 0
rm -rf /app/tests
cp -r /tests/regression /app/tests
cp /tests/test_feature.py /app/tests/test_taskos_feature.py

TASKOS_RESULTS="$OUT/test_results.json" PYTHONPATH=/tests \
  timeout 1200 "$PY" -m pytest -p taskos_pytest_plugin -p no:cacheprovider -q -rA tests \
  > "$OUT/pytest.log" 2>&1

"$PY" /tests/grade.py \
  --results "$OUT/test_results.json" \
  --f2p /tests/fail_to_pass.json \
  --p2p /tests/pass_to_pass.json \
  --out "$OUT"
exit 0

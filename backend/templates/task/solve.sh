#!/bin/bash
# Oracle: apply the TaskOS reference solution to the pinned checkout.
set -euo pipefail
cd /app
git apply --whitespace=nowarn /solution/solution.patch
git status --short

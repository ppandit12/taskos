"""TaskOS grader (Innodata participant-guide reward rule).

* any PASS_TO_PASS test not passing  -> reward 0.0 (regression)
* else reward = passing FAIL_TO_PASS / len(FAIL_TO_PASS)
A missing results file means the run crashed: reward 0.0 with status "error".
Writes reward.txt (always) and grading.json (details).
"""

import argparse
import json
import os

OK_P2P = {"passed", "skipped", "xfailed"}  # environment-dependent skips are not regressions


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--results", required=True)
    ap.add_argument("--f2p", required=True)
    ap.add_argument("--p2p", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    with open(a.f2p, encoding="utf-8") as fh:
        f2p = json.load(fh)
    with open(a.p2p, encoding="utf-8") as fh:
        p2p = json.load(fh)

    details = {"status": "ok", "f2p_total": len(f2p), "p2p_total": len(p2p)}
    try:
        with open(a.results, encoding="utf-8") as fh:
            results = json.load(fh)["results"]
    except Exception as exc:  # crash before pytest could write results
        results = None
        details.update(status="error", error=f"no test results: {exc}")

    reward = 0.0
    if results is not None:
        f2p_passed = [t for t in f2p if results.get(t) == "passed"]
        f2p_failed = {t: results.get(t, "missing") for t in f2p if results.get(t) != "passed"}
        regressions = {t: results.get(t, "missing") for t in p2p if results.get(t) not in OK_P2P}
        details.update(
            f2p_passed=len(f2p_passed),
            f2p_failed=f2p_failed,
            regressions=dict(list(regressions.items())[:200]),
            regression_count=len(regressions),
        )
        if regressions:
            reward = 0.0
        elif f2p:
            reward = len(f2p_passed) / len(f2p)
    details["reward"] = reward

    os.makedirs(a.out, exist_ok=True)
    with open(os.path.join(a.out, "reward.txt"), "w", encoding="utf-8") as fh:
        fh.write(f"{reward:.6f}\n")
    with open(os.path.join(a.out, "grading.json"), "w", encoding="utf-8") as fh:
        json.dump(details, fh, indent=2)
    print(json.dumps({k: v for k, v in details.items() if k not in ("regressions", "f2p_failed")}))


if __name__ == "__main__":
    main()

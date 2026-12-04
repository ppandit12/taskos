"""Records the outcome of every pytest node id to $TASKOS_RESULTS as JSON.

Outcomes: passed | failed | error | skipped | xfailed | xpassed | collection_error
"""

import json
import os

_results = {}


def pytest_collectreport(report):
    if report.failed:
        _results[report.nodeid or "<collection>"] = "collection_error"


def pytest_runtest_logreport(report):
    nid = report.nodeid
    wasxfail = hasattr(report, "wasxfail")
    if report.when == "call":
        if wasxfail:
            _results[nid] = "xfailed" if report.skipped else "xpassed"
        else:
            _results[nid] = report.outcome
    elif report.failed:
        _results[nid] = "error"
    elif report.skipped and report.when == "setup":
        _results[nid] = "xfailed" if wasxfail else "skipped"


def pytest_sessionfinish(session, exitstatus):
    path = os.environ.get("TASKOS_RESULTS", "test_results.json")
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"exitstatus": int(exitstatus), "results": _results}, fh, indent=0, sort_keys=True)

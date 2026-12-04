"""Runs inside the task container (never on the host).

Reads /work/mutants.json, and for each mutant overwrites the target file in /app, runs the
feature tests, restores the file, and records killed/survived. Writes /out/mutation.json.
"""

import json
import subprocess
import sys
import time

PY = "/usr/local/bin/python"


def main():
    with open("/work/mutants.json", encoding="utf-8") as fh:
        mutants = json.load(fh)
    results = []
    for m in mutants:
        path = "/app/" + m["path"]
        with open(path, encoding="utf-8") as fh:
            original = fh.read()
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(m["content"])
        t0 = time.time()
        try:
            proc = subprocess.run(
                [PY, "-m", "pytest", "-x", "-q", "-p", "no:cacheprovider", "tests/test_taskos_feature.py"],
                cwd="/app", capture_output=True, text=True, timeout=120,
            )
            killed = proc.returncode != 0
            tail = (proc.stdout + proc.stderr)[-600:]
        except subprocess.TimeoutExpired:
            killed, tail = True, "timeout"
        finally:
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(original)
        results.append({"id": m["id"], "path": m["path"], "line": m["line"], "operator": m["operator"],
                        "original": m["original"], "mutated": m["mutated"], "killed": killed,
                        "duration_sec": round(time.time() - t0, 2), "output_tail": tail})
    total = len(results)
    killed = sum(1 for r in results if r["killed"])
    summary = {"total": total, "killed": killed, "survived": total - killed,
               "score": (killed / total) if total else None, "mutants": results}
    with open("/out/mutation.json", "w", encoding="utf-8") as fh:
        json.dump(summary, fh, indent=1)
    print(json.dumps({k: summary[k] for k in ("total", "killed", "survived", "score")}))


if __name__ == "__main__":
    sys.exit(main())

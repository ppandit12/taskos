"""Environment checks shared by `taskos doctor` and GET /api/system/check.
Every failing check carries an exact remediation command (blueprint §7.3)."""

from __future__ import annotations

import platform
import shutil
import subprocess
import sys
from typing import Any

from backend.core.config import ROOT, settings
from backend.services import docker_service, harbor_service
from backend.services.llm_gateway import check_credentials

IS_WIN = platform.system() == "Windows"


def _git() -> tuple[bool, str]:
    exe = shutil.which("git")
    if not exe:
        return False, "git not found"
    out = subprocess.run(["git", "--version"], capture_output=True, text=True).stdout.strip()
    return True, out


def run_checks() -> list[dict[str, Any]]:
    checks = []

    def add(key, label, ok, detail, fix, required=True):
        checks.append({"key": key, "label": label, "ok": bool(ok), "detail": detail,
                       "fix": None if ok else fix, "required": required})

    py_ok = sys.version_info >= (3, 12)
    add("python", "Python >= 3.12", py_ok, platform.python_version(),
        "winget install Python.Python.3.12" if IS_WIN else "install Python 3.12 (Harbor 0.25 requires >= 3.12)")
    ok, d = _git()
    add("git", "Git", ok, d, "winget install Git.Git" if IS_WIN else "sudo apt-get install git")
    ok, d = docker_service.docker_available()
    add("docker", "Docker daemon", ok, d,
        "Install Docker Desktop (winget install Docker.DockerDesktop), start it, then click Retry"
        if IS_WIN else "Install Docker Engine and start the daemon (sudo systemctl start docker)")
    ok, d = harbor_service.harbor_check()
    add("harbor", "Harbor 0.25.x", ok, d, 'python -m pip install "harbor==0.25.*"')
    ok, d = check_credentials()
    add("llm", "Model access", ok, d,
        "ant auth login   # or: copy .env.example .env and set ANTHROPIC_API_KEY", required=True)
    free = shutil.disk_usage(ROOT).free / 1e9
    add("disk", "Free disk >= 10 GB", free >= 10, f"{free:.0f} GB free", "free disk space for Docker images")
    dist = ROOT / "frontend" / "dist" / "index.html"
    add("ui", "Dashboard build", dist.exists(), "frontend/dist present" if dist.exists() else "not built",
        "cd frontend && npm install && npm run build", required=False)
    return checks


def ready_for_real_run(checks: list[dict[str, Any]] | None = None) -> bool:
    checks = checks or run_checks()
    return all(c["ok"] for c in checks if c["required"])

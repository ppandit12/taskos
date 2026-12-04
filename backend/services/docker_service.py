"""Docker helpers. All generated code runs only inside containers with no network,
CPU/memory/pid limits and a wall-clock timeout (blueprint §9.2). Mounts are explicit
and read-only except the per-check output directory."""

from __future__ import annotations

import asyncio
import hashlib
import shutil
import subprocess
import os
from dataclasses import dataclass
from pathlib import Path

from backend.core.config import settings


@dataclass
class ContainerResult:
    returncode: int
    output: str
    timed_out: bool = False


def docker_available() -> tuple[bool, str]:
    exe = shutil.which(settings.docker_bin)
    if not exe:
        return False, "docker CLI not found on PATH"
    try:
        proc = subprocess.run([settings.docker_bin, "info", "--format", "{{.ServerVersion}}"],
                              capture_output=True, text=True, timeout=20)
    except subprocess.TimeoutExpired:
        return False, "docker daemon did not respond (is Docker Desktop running?)"
    if proc.returncode != 0:
        return False, "docker daemon not reachable: " + (proc.stderr.strip().splitlines() or ["?"])[-1]
    return True, f"Docker server {proc.stdout.strip()}"


def image_tag_for(dockerfile_text: str, repo_name: str) -> str:
    digest = hashlib.sha256(dockerfile_text.encode()).hexdigest()[:12]
    return f"taskos/{repo_name}-env:{digest}"


async def _exec(args: list[str], timeout: float, log_path: Path | None = None) -> ContainerResult:
    proc = await asyncio.create_subprocess_exec(
        *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT
    )
    timed_out = False
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except asyncio.TimeoutError:
        timed_out = True
        proc.kill()
        out, _ = await proc.communicate()
    text = (out or b"").decode("utf-8", errors="replace")
    if log_path:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        log_path.write_text(text, encoding="utf-8")
    return ContainerResult(proc.returncode if not timed_out else -9, text, timed_out)


_build_locks: dict[str, asyncio.Lock] = {}


async def ensure_image(environment_dir: Path, tag: str, log_path: Path | None = None) -> None:
    probe = await _exec([settings.docker_bin, "image", "inspect", tag], timeout=60)
    if probe.returncode == 0:
        return
    lock = _build_locks.setdefault(tag, asyncio.Lock())
    async with lock:
        probe = await _exec([settings.docker_bin, "image", "inspect", tag], timeout=60)
        if probe.returncode == 0:
            return
        res = await _exec([settings.docker_bin, "build", "-t", tag, str(environment_dir)], timeout=1800, log_path=log_path)
        if res.returncode != 0:
            raise RuntimeError(f"docker build failed for {tag}:\n{res.output[-3000:]}")


def _host_visible(path: Path) -> Path:
    """Bind-mount sources are resolved by the Docker daemon. When TaskOS itself runs in a container
    (docker-compose), only the data dir is mounted at the same path on the host, so code-side
    folders (e.g. templates) are staged into the data dir first."""
    path = path.resolve()
    data = settings.data_dir.resolve()
    if os.environ.get("TASKOS_IN_CONTAINER") != "1" or data in path.parents or path == data:
        return path
    staged = settings.workspace_dir / "_mounts" / hashlib.sha256(str(path).encode()).hexdigest()[:12]
    if path.is_dir():
        shutil.copytree(path, staged, dirs_exist_ok=True)
    else:
        staged.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, staged / path.name)
        return (staged / path.name).resolve()
    return staged.resolve()


async def run_script(
    image: str,
    script: str,
    *,
    mounts: list[tuple[Path, str, bool]],  # (host, container, readonly)
    timeout: float = 1500,
    log_path: Path | None = None,
    cpus: float = 2,
    memory_mb: int = 4096,
) -> ContainerResult:
    args = [
        settings.docker_bin, "run", "--rm",
        "--network", "none",
        "--cpus", str(cpus), "--memory", f"{memory_mb}m", "--pids-limit", "1024",
        "--security-opt", "no-new-privileges",
    ]
    for host, dst, ro in mounts:
        spec = f"type=bind,src={_host_visible(Path(host))},dst={dst}"
        if ro:
            spec += ",readonly"
        args += ["--mount", spec]
    args += [image, "bash", "-c", script]
    return await _exec(args, timeout=timeout, log_path=log_path)

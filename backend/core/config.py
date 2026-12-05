"""Central configuration. Secrets only ever come from the environment (or .env)."""

from __future__ import annotations

import os
import sys
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
PACKAGE_DIR = ROOT / "backend"
load_dotenv(ROOT / ".env", override=False)


def _add_docker_desktop_to_path() -> None:
    """Docker Desktop on Windows/macOS can be installed without its CLI folder on PATH (e.g. the shell
    was opened before installation). Harbor and TaskOS both call `docker`, so for this process only,
    append the default Docker Desktop CLI folder when `docker` is not already found."""
    import shutil
    if shutil.which("docker"):
        return
    candidates = [
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Docker" / "Docker" / "resources" / "bin",
        Path("/Applications/Docker.app/Contents/Resources/bin"),
        Path("/usr/local/bin"),
    ]
    for folder in candidates:
        if (folder / ("docker.exe" if sys.platform == "win32" else "docker")).exists():
            os.environ["PATH"] = os.environ.get("PATH", "") + os.pathsep + str(folder)
            return


_add_docker_desktop_to_path()


def _env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name)
    return value if value not in (None, "") else default


@dataclass(frozen=True)
class Settings:
    root: Path = ROOT
    data_dir: Path = field(default_factory=lambda: Path(_env("TASKOS_DATA_DIR", str(ROOT))))

    # LLM gateway ---------------------------------------------------------
    llm_provider: str = field(default_factory=lambda: _env("TASKOS_LLM_PROVIDER", "anthropic"))
    model_strong: str = field(default_factory=lambda: _env("TASKOS_MODEL_STRONG", "claude-opus-5-5"))
    model_fast: str = field(default_factory=lambda: _env("TASKOS_MODEL_FAST", "claude-sonnet-5-5"))
    # Second solver should be an *independent* model where possible.
    model_solver: str = field(default_factory=lambda: _env("TASKOS_MODEL_SOLVER", "claude-sonnet-5-5"))
    openai_base_url: str = field(
        default_factory=lambda: _env("TASKOS_OPENAI_BASE_URL", "https://api.openai.com/v1")
    )
    llm_max_tokens: int = field(default_factory=lambda: int(_env("TASKOS_LLM_MAX_TOKENS", "16000")))
    llm_timeout_sec: float = field(default_factory=lambda: float(_env("TASKOS_LLM_TIMEOUT", "600")))
    # offline=1 -> only serve cached responses (used for reproducible re-runs / demo)
    llm_offline: bool = field(default_factory=lambda: _env("TASKOS_LLM_OFFLINE", "0") == "1")

    # Orchestration -------------------------------------------------------
    concurrency: int = field(default_factory=lambda: int(_env("TASKOS_CONCURRENCY", "2")))
    max_repair_attempts: int = 3
    harbor_repeats: int = field(default_factory=lambda: int(_env("TASKOS_HARBOR_REPEATS", "3")))
    mutation_threshold: float = 0.80
    docker_bin: str = field(default_factory=lambda: _env("TASKOS_DOCKER", "docker"))

    @property
    def runs_dir(self) -> Path:
        return self.data_dir / "runs"

    @property
    def output_dir(self) -> Path:
        return self.data_dir / "output"

    @property
    def reports_dir(self) -> Path:
        return self.data_dir / "reports"

    @property
    def workspace_dir(self) -> Path:
        return self.data_dir / "workspace"

    @property
    def cache_dir(self) -> Path:
        return self.data_dir / "runs" / "_llm_cache"

    @property
    def db_url(self) -> str:
        return _env("TASKOS_DB_URL", f"sqlite:///{(self.runs_dir / 'taskos.db').as_posix()}")

    @property
    def harbor_cmd(self) -> list[str]:
        """Invoke Harbor through the interpreter (works where console-script .exe
        launchers are blocked, e.g. Windows Smart App Control)."""
        override = _env("TASKOS_HARBOR_CMD")
        if override:
            return override.split()
        return [sys.executable, "-c", "import sys;from harbor.cli.main import app;sys.argv[0]='harbor';app()"]

    def api_key(self) -> str | None:
        if self.llm_provider == "anthropic":
            return _env("ANTHROPIC_API_KEY")
        return _env("TASKOS_OPENAI_API_KEY") or _env("OPENAI_API_KEY")

    def ensure_dirs(self) -> None:
        for p in (self.runs_dir, self.output_dir, self.reports_dir, self.workspace_dir, self.cache_dir):
            p.mkdir(parents=True, exist_ok=True)


settings = Settings()

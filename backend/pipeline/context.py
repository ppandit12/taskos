"""Shared run context passed between pipeline stages."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from backend.core.config import settings
from backend.core.database import Run, db
from backend.services.adapter import Adapter, load_adapter


class Cancelled(RuntimeError):
    pass


class StageFailed(RuntimeError):
    """A stage failed in a way the user must fix (message includes remediation)."""


@dataclass
class RunContext:
    run_id: str
    adapter: Adapter
    ref: str
    options: dict[str, Any] = field(default_factory=dict)
    base_commit: str | None = None

    @property
    def run_dir(self) -> Path:
        return settings.runs_dir / self.run_id

    @property
    def mirror_dir(self) -> Path:
        return settings.workspace_dir / "mirrors" / self.adapter.name

    @property
    def repo_dir(self) -> Path:
        """Clean detached worktree at the base commit (read-only by convention)."""
        return self.run_dir / "repo"

    @property
    def env_dir(self) -> Path:
        return self.run_dir / "environment"

    @property
    def image_tag(self) -> str:
        from backend.pipeline.packager import render_dockerfile
        from backend.services.docker_service import image_tag_for
        assert self.base_commit
        return image_tag_for(render_dockerfile(self.adapter, self.base_commit), self.adapter.name)

    def task_dir(self, task_id: str) -> Path:
        return self.run_dir / "tasks" / task_id

    def opt(self, key: str, default: Any = None) -> Any:
        return self.options.get(key, default)

    def save_json(self, rel: str, data: Any) -> Path:
        p = self.run_dir / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(data, indent=2, default=str), encoding="utf-8")
        return p

    def load_json(self, rel: str, default: Any = None) -> Any:
        p = self.run_dir / rel
        if not p.exists():
            return default
        return json.loads(p.read_text(encoding="utf-8"))

    def check_cancel(self) -> None:
        with db() as s:
            run = s.get(Run, self.run_id)
            if run and run.cancel_requested:
                raise Cancelled("cancellation requested")

    @classmethod
    def load(cls, run_id: str) -> "RunContext":
        with db() as s:
            run = s.get(Run, run_id)
            if run is None:
                raise KeyError(run_id)
            return cls(run_id=run.id, adapter=load_adapter(run.repository), ref=run.ref,
                       options=dict(run.settings or {}), base_commit=run.base_commit)

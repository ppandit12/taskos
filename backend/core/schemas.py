"""Typed API schemas (Pydantic). Event names live in backend.core.events.EVENT_TYPES."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class RunCreate(BaseModel):
    repository: str = Field("click", description="Track 1 approved repository")
    ref: str | None = Field(None, description="Verified release tag or 40-char SHA")
    n_tasks: int = Field(5, ge=1, le=10)
    budget_usd: float = Field(25.0, gt=0, le=500)
    harbor_repeats: int = Field(3, ge=1, le=5)
    mutation: bool = True
    second_solver: bool = True
    concurrency: int = Field(2, ge=1, le=4)
    max_minutes: int = Field(360, ge=10, le=1440)


class SystemCheck(BaseModel):
    key: str
    label: str
    ok: bool
    detail: str
    fix: str | None
    required: bool


class TaskSummary(BaseModel):
    id: str
    slot: int
    title: str
    state: str
    label: str
    attempt: int
    status_note: str
    category: str | None = None
    gate: dict[str, Any] = {}
    updated_at: datetime | None = None


class RunSummary(BaseModel):
    id: str
    repository: str
    ref: str
    base_commit: str | None
    status: str
    stage: str
    stage_label: str
    completed_stages: list[str]
    settings: dict[str, Any]
    budget_usd: float
    spent_usd: float
    started_at: datetime
    completed_at: datetime | None
    error: str | None
    active: bool
    accepted: int
    n_tasks: int
    task_counts: dict[str, int]


class RunDetail(RunSummary):
    tasks: list[TaskSummary]
    candidate_counts: dict[str, int]


class ValidationOut(BaseModel):
    id: str
    attempt: int
    check_type: str
    run_index: int
    status: str
    reward: float | None
    mutation_score: float | None
    duration_sec: float
    log_path: str | None
    details: dict[str, Any]
    created_at: datetime

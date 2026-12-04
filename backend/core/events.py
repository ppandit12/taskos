"""Structured run events: persisted to SQLite first, then fanned out to live SSE
subscribers. SSE clients reconnect with Last-Event-ID and replay from the DB, so no
event is lost when the browser closes (blueprint §7.3)."""

from __future__ import annotations

import asyncio
import logging
import threading
from typing import Any

from backend.core.database import RunEvent, db

log = logging.getLogger("taskos")

# event names are a stable contract with the frontend (blueprint §15)
EVENT_TYPES = {
    "run.created", "run.stage", "run.completed", "run.failed", "run.cancelled", "run.resumed",
    "candidate.ideated", "candidate.filtered",
    "task.state", "task.log", "task.validation", "task.repair",
    "budget.update", "log",
}


class EventBus:
    def __init__(self) -> None:
        self._subscribers: dict[str, list[tuple[asyncio.AbstractEventLoop, asyncio.Queue]]] = {}
        self._lock = threading.Lock()

    def subscribe(self, run_id: str) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=5000)
        loop = asyncio.get_running_loop()
        with self._lock:
            self._subscribers.setdefault(run_id, []).append((loop, q))
        return q

    def unsubscribe(self, run_id: str, q: asyncio.Queue) -> None:
        with self._lock:
            subs = self._subscribers.get(run_id, [])
            self._subscribers[run_id] = [(l, x) for (l, x) in subs if x is not q]

    def emit(
        self,
        run_id: str,
        event_type: str,
        message: str = "",
        *,
        task_id: str | None = None,
        stage: str | None = None,
        level: str = "info",
        payload: dict[str, Any] | None = None,
    ) -> int:
        with db() as s:
            ev = RunEvent(
                run_id=run_id, task_id=task_id, stage=stage, event_type=event_type,
                level=level, message=message, payload=payload or {},
            )
            s.add(ev)
            s.flush()
            data = serialize_event(ev)
        prefix = f"[{run_id}{'/' + task_id if task_id else ''}{'/' + stage if stage else ''}]"
        getattr(log, "warning" if level == "warning" else "error" if level == "error" else "info")(
            "%s %s %s", prefix, event_type, message
        )
        with self._lock:
            subs = list(self._subscribers.get(run_id, []))
        for loop, q in subs:
            try:
                loop.call_soon_threadsafe(q.put_nowait, data)
            except Exception:  # loop closed / queue full -> client will replay from DB
                pass
        return data["id"]


def serialize_event(ev: RunEvent) -> dict[str, Any]:
    return {
        "id": ev.id,
        "run_id": ev.run_id,
        "task_id": ev.task_id,
        "stage": ev.stage,
        "type": ev.event_type,
        "level": ev.level,
        "message": ev.message,
        "payload": ev.payload or {},
        "created_at": ev.created_at.isoformat() if ev.created_at else None,
    }


bus = EventBus()

"""Task state machine (blueprint §5.4).

QUEUED -> GENERATING -> VALIDATING -> ACCEPTED -> PACKAGED
                            |   ^
                            v   |  (max 3 repair attempts)
                        REPAIRING -> GENERATING
                            |
                            v
                         REJECTED
"""

from __future__ import annotations

from enum import Enum

from backend.core.database import Task, db
from backend.core.events import bus


class TaskState(str, Enum):
    QUEUED = "QUEUED"
    GENERATING = "GENERATING"
    VALIDATING = "VALIDATING"
    REPAIRING = "REPAIRING"
    ACCEPTED = "ACCEPTED"
    REJECTED = "REJECTED"
    PACKAGED = "PACKAGED"


ALLOWED: dict[TaskState, set[TaskState]] = {
    TaskState.QUEUED: {TaskState.GENERATING, TaskState.REJECTED},
    TaskState.GENERATING: {TaskState.VALIDATING, TaskState.REPAIRING, TaskState.REJECTED, TaskState.QUEUED},
    TaskState.VALIDATING: {TaskState.ACCEPTED, TaskState.REPAIRING, TaskState.REJECTED, TaskState.QUEUED},
    TaskState.REPAIRING: {TaskState.GENERATING, TaskState.VALIDATING, TaskState.REJECTED},
    TaskState.ACCEPTED: {TaskState.PACKAGED, TaskState.VALIDATING},
    TaskState.REJECTED: set(),
    TaskState.PACKAGED: {TaskState.VALIDATING},
}

# plain-language labels for non-coders (blueprint Appendix A8)
FRIENDLY = {
    TaskState.QUEUED: "Waiting",
    TaskState.GENERATING: "Creating",
    TaskState.VALIDATING: "Checking",
    TaskState.REPAIRING: "Needs repair",
    TaskState.ACCEPTED: "Passed",
    TaskState.REJECTED: "Not passed",
    TaskState.PACKAGED: "Passed (packaged)",
}

TERMINAL = {TaskState.REJECTED, TaskState.PACKAGED}


class InvalidTransition(RuntimeError):
    pass


def can_transition(src: TaskState, dst: TaskState) -> bool:
    return dst in ALLOWED[src]


def transition(task_id: str, dst: TaskState, note: str = "", **fields) -> Task:
    """Atomically move a task to a new state and persist an event."""
    with db() as s:
        task = s.get(Task, task_id)
        if task is None:
            raise KeyError(task_id)
        src = TaskState(task.state)
        if src != dst and not can_transition(src, dst):
            raise InvalidTransition(f"{task_id}: {src.value} -> {dst.value} not allowed")
        task.state = dst.value
        task.status_note = note
        for k, v in fields.items():
            setattr(task, k, v)
        run_id, attempt = task.run_id, task.attempt
    bus.emit(
        run_id, "task.state", note or FRIENDLY[dst], task_id=task_id,
        payload={"from": src.value, "to": dst.value, "attempt": attempt, "label": FRIENDLY[dst]},
    )
    return task

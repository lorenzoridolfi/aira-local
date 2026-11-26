"""Coordination ports backed by Redis in production. None of them is a source of truth:
when Redis is unavailable they degrade (see each docstring) and the run still progresses.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from typing import Protocol

from app.modules.orchestration.domain.json_types import JsonObject
from app.shared.domain.ids import EntityId


class WorkNotifier(Protocol):
    async def notify(self, run_id: EntityId) -> None:
        """Wake workers: ``run_id`` is ready to run. A no-op when degraded."""
        ...

    async def wait_for_work(self, timeout_seconds: float) -> bool:
        """Block until a notification arrives (``True``) or the timeout elapses (``False``).

        Degraded, it just sleeps for the timeout, which turns the worker into a poller.
        """
        ...


class RunEventType(StrEnum):
    RUN_STARTED = "run.started"
    DECISION_MADE = "decision.made"
    STEP_STARTED = "step.started"
    STEP_COMPLETED = "step.completed"
    STEP_FAILED = "step.failed"
    HUMAN_REQUESTED = "human.requested"
    RUN_COMPLETED = "run.completed"
    RUN_FAILED = "run.failed"
    RUN_CANCELLED = "run.cancelled"
    RUN_PAUSED = "run.paused"
    RUN_UNPAUSED = "run.unpaused"
    #: The user chose to redo the session from a phase (CTX-09, AD-21): wakes the streams.
    RUN_REWIND_REQUESTED = "run.rewind_requested"


@dataclass(frozen=True, slots=True)
class RunEvent:
    id: str
    type: RunEventType
    run_id: EntityId
    timestamp: datetime
    data: JsonObject


class EventStreamUnavailableError(Exception):
    """The event stream cannot be read right now (Redis down). The API answers 503."""


class RunEventPublisher(Protocol):
    async def publish(
        self, run_id: EntityId, type: RunEventType, data: JsonObject, *, timestamp: datetime
    ) -> RunEvent | None:
        """Append an event to the run stream; ``None`` when degraded (never raises)."""
        ...

    async def expire(self, run_id: EntityId, *, after: timedelta) -> None:
        """Schedule the run stream for deletion once the run finished. Never raises."""
        ...


class RunEventReader(Protocol):
    async def read(
        self,
        run_id: EntityId,
        *,
        after_id: str | None,
        block_seconds: float,
        limit: int = 100,
    ) -> list[RunEvent]:
        """Events after ``after_id`` (all when ``None``) in publication order.

        Waits up to ``block_seconds`` when there is nothing new. Raises
        :class:`EventStreamUnavailableError` when degraded.
        """
        ...


class IdempotencyStore(Protocol):
    async def get(self, key: str) -> EntityId | None:
        """Run id stored for ``key``; ``None`` if unknown or degraded."""
        ...

    async def put_if_absent(self, key: str, run_id: EntityId, *, ttl: timedelta) -> bool:
        """Store ``key → run_id`` unless present. ``False`` if it existed or when degraded."""
        ...

"""In-memory work notifier, run event stream and idempotency store.

Each has an ``available`` flag to simulate Redis being down, with the same degraded behaviour
as the Redis adapters.
"""

import asyncio
from datetime import datetime, timedelta

from app.modules.orchestration.application.ports.outbound.messaging import (
    EventStreamUnavailableError,
    RunEvent,
    RunEventType,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.shared.domain.ids import EntityId


class InMemoryWorkNotifier:
    def __init__(self) -> None:
        self.available = True
        self.notified: list[EntityId] = []
        self._event = asyncio.Event()

    async def notify(self, run_id: EntityId) -> None:
        if not self.available:
            return
        self.notified.append(run_id)
        self._event.set()

    async def wait_for_work(self, timeout_seconds: float) -> bool:
        if not self.available:
            await asyncio.sleep(timeout_seconds)
            return False
        try:
            await asyncio.wait_for(self._event.wait(), timeout_seconds)
        except TimeoutError:
            return False
        self._event.clear()
        return True


class InMemoryRunEventStream:
    """Implements both ``RunEventPublisher`` and ``RunEventReader``."""

    def __init__(self) -> None:
        self.available = True
        self.events: dict[EntityId, list[RunEvent]] = {}
        self.expirations: dict[EntityId, timedelta] = {}
        self._sequence = 0
        self._changed = asyncio.Condition()

    async def publish(
        self, run_id: EntityId, type: RunEventType, data: JsonObject, *, timestamp: datetime
    ) -> RunEvent | None:
        if not self.available:
            return None
        self._sequence += 1
        event = RunEvent(
            id=f"{self._sequence}-0", type=type, run_id=run_id, timestamp=timestamp, data=data
        )
        self.events.setdefault(run_id, []).append(event)
        async with self._changed:
            self._changed.notify_all()
        return event

    async def expire(self, run_id: EntityId, *, after: timedelta) -> None:
        if self.available:
            self.expirations[run_id] = after

    def types(self, run_id: EntityId) -> list[RunEventType]:
        return [event.type for event in self.events.get(run_id, [])]

    async def read(
        self,
        run_id: EntityId,
        *,
        after_id: str | None,
        block_seconds: float,
        limit: int = 100,
    ) -> list[RunEvent]:
        if not self.available:
            raise EventStreamUnavailableError("event stream unavailable")
        found = self._after(run_id, after_id)
        if not found and block_seconds > 0:
            async with self._changed:
                try:
                    await asyncio.wait_for(
                        self._changed.wait_for(lambda: bool(self._after(run_id, after_id))),
                        block_seconds,
                    )
                except TimeoutError:
                    return []
            found = self._after(run_id, after_id)
        return found[:limit]

    def _after(self, run_id: EntityId, after_id: str | None) -> list[RunEvent]:
        events = self.events.get(run_id, [])
        if after_id is None:
            return list(events)
        after = int(after_id.split("-")[0])
        return [event for event in events if int(event.id.split("-")[0]) > after]


class InMemoryIdempotencyStore:
    def __init__(self) -> None:
        self.available = True
        self.entries: dict[str, EntityId] = {}

    async def get(self, key: str) -> EntityId | None:
        return self.entries.get(key) if self.available else None

    async def put_if_absent(self, key: str, run_id: EntityId, *, ttl: timedelta) -> bool:
        if not self.available or key in self.entries:
            return False
        self.entries[key] = run_id
        return True

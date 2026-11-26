"""Run progress events on a Redis Stream per run (FONTE §9 and §13).

Stream ``run:{<run_id>}:events`` (``MAXLEN ~ 1000``). The event id *is* the stream entry id,
which is monotonic, so the SSE endpoint resumes from ``Last-Event-ID`` with ``XREAD`` after
that id. Once the run ends, the stream expires (24 h by default, set by the caller).

Degraded: the publisher silently drops events (the run state in Postgres is the truth) and
the reader raises :class:`EventStreamUnavailableError`, which the API answers with 503.
"""

import json
import time
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from app.modules.orchestration.application.ports.outbound.messaging import (
    EventStreamUnavailableError,
    RunEvent,
    RunEventType,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands, StreamEntry, block_slice_ms
from app.shared.infrastructure.cache.keys import KeyBuilder

from .streams import parse_xread

RUN_EVENTS_MAXLEN = 1_000
_START = "0-0"


class RedisRunEventPublisher:
    def __init__(
        self,
        client: RedisCommands,
        keys: KeyBuilder,
        breaker: CircuitBreaker,
        *,
        maxlen: int = RUN_EVENTS_MAXLEN,
    ) -> None:
        self._client = client
        self._keys = keys
        self._breaker = breaker
        self._maxlen = maxlen

    async def publish(
        self, run_id: UUID, type: RunEventType, data: JsonObject, *, timestamp: datetime
    ) -> RunEvent | None:
        fields = {
            "type": type.value,
            "run_id": str(run_id),
            "timestamp": timestamp.isoformat(),
            "data": json.dumps(data, ensure_ascii=False, separators=(",", ":")),
        }

        async def append() -> RunEvent | None:
            entry_id = await self._client.xadd(
                self._keys.run_events(run_id), fields, maxlen=self._maxlen, approximate=True
            )
            return RunEvent(
                id=str(entry_id), type=type, run_id=run_id, timestamp=timestamp, data=data
            )

        return await self._breaker.call(append, _no_event)

    async def expire(self, run_id: UUID, *, after: timedelta) -> None:
        seconds = max(int(after.total_seconds()), 1)

        async def set_ttl() -> None:
            await self._client.expire(self._keys.run_events(run_id), seconds)

        await self._breaker.call(set_ttl, _noop)


class RedisRunEventReader:
    def __init__(self, client: RedisCommands, keys: KeyBuilder, breaker: CircuitBreaker) -> None:
        self._client = client
        self._keys = keys
        self._breaker = breaker

    async def read(
        self,
        run_id: UUID,
        *,
        after_id: str | None,
        block_seconds: float,
        limit: int = 100,
    ) -> list[RunEvent]:
        key = self._keys.run_events(run_id)
        cursor = after_id or _START
        deadline = time.monotonic() + max(block_seconds, 0)
        slice_ms = block_slice_ms(self._breaker.operation_timeout_seconds)
        while True:
            remaining_ms = int((deadline - time.monotonic()) * 1000)
            block_ms = min(slice_ms, remaining_ms) if remaining_ms > 0 else None

            async def fetch(b: int | None = block_ms) -> list[StreamEntry] | None:
                response: Any = await self._client.xread({key: cursor}, count=limit, block=b)
                return parse_xread(response, key)

            entries = await self._breaker.call(fetch, _unavailable)
            if entries is None:
                raise EventStreamUnavailableError("run event stream is unavailable")
            if entries or block_ms is None:
                return [_to_event(entry, run_id) for entry in entries]


def _to_event(entry: StreamEntry, run_id: UUID) -> RunEvent:
    entry_id, fields = entry
    data = json.loads(fields.get("data", "{}"))
    if not isinstance(data, dict):
        data = {"value": data}
    return RunEvent(
        id=entry_id,
        type=RunEventType(fields["type"]),
        run_id=run_id,
        timestamp=datetime.fromisoformat(fields["timestamp"]),
        data=data,
    )


async def _no_event() -> RunEvent | None:
    return None


async def _noop() -> None:
    return None


async def _unavailable() -> list[StreamEntry] | None:
    return None

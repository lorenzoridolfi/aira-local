"""``WorkNotifier`` on a Redis Stream (FONTE §9 and §11).

``notify`` appends to ``{orchestration}:work`` (``MAXLEN ~ 10000``); every worker reads the
stream with ``XREAD BLOCK`` from the last id it saw, so a notification sent while a worker was
busy is still delivered on its next wait. A notification only *wakes* workers: the claim in
Postgres (``FOR UPDATE SKIP LOCKED``) decides who runs what. A stream is used instead of
pub/sub because it lives on a single key of the cluster and is resumable.

Degraded (Redis down or breaker open), ``notify`` is a no-op and ``wait_for_work`` sleeps for
the whole timeout, which turns the worker into a Postgres poller.
"""

import asyncio
import time
from typing import Any
from uuid import UUID

from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands, block_slice_ms
from app.shared.infrastructure.cache.keys import KeyBuilder

from .streams import parse_xread

WORK_STREAM_MAXLEN = 10_000


class RedisWorkNotifier:
    def __init__(
        self,
        client: RedisCommands,
        keys: KeyBuilder,
        breaker: CircuitBreaker,
        *,
        maxlen: int = WORK_STREAM_MAXLEN,
    ) -> None:
        self._client = client
        self._key = keys.work_stream()
        self._breaker = breaker
        self._maxlen = maxlen
        self._last_id: str | None = None

    async def notify(self, run_id: UUID) -> None:
        async def append() -> None:
            await self._client.xadd(
                self._key, {"run_id": str(run_id)}, maxlen=self._maxlen, approximate=True
            )

        await self._breaker.call(append, _noop)

    async def wait_for_work(self, timeout_seconds: float) -> bool:
        deadline = time.monotonic() + timeout_seconds
        slice_ms = block_slice_ms(self._breaker.operation_timeout_seconds)
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return False
            block_ms = max(1, min(slice_ms, int(remaining * 1000)))

            async def read(b: int = block_ms) -> bool | None:
                return await self._read(b)

            outcome = await self._breaker.call(read, _degraded)
            if outcome is None:
                # Degraded: behave like the polling interval and let Postgres decide.
                await asyncio.sleep(max(deadline - time.monotonic(), 0))
                return False
            if outcome:
                return True

    async def _read(self, block_ms: int) -> bool:
        if self._last_id is None:
            self._last_id = await self._latest_id()
        response: Any = await self._client.xread({self._key: self._last_id}, block=block_ms)
        entries = parse_xread(response, self._key)
        if not entries:
            return False
        self._last_id = entries[-1][0]
        return True

    async def _latest_id(self) -> str:
        """Start after the newest entry: notifications older than this worker are irrelevant,
        the claim query picks those runs up anyway.
        """
        latest = await self._client.xrevrange(self._key, count=1)
        return latest[0][0] if latest else "0-0"


async def _noop() -> None:
    return None


async def _degraded() -> bool | None:
    return None

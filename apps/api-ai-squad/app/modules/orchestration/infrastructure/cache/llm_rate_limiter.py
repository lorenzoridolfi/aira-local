"""Global limit of concurrent LLM calls across instances (FONTE §9 and §11).

A distributed semaphore on one sorted set: each permit is a member scored with its expiry
(server time), so a permit held by an instance that died frees itself. Acquisition is one Lua
script on that single key (prune expired, count, add), which keeps it atomic and slot-safe in
cluster mode.

The per-instance ``asyncio.Semaphore`` is always taken first, so an instance never exceeds the
limit alone. Without Redis (breaker open, errors) only that local limit applies.
"""

import asyncio
import random
import uuid
from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager

from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands
from app.shared.infrastructure.cache.keys import KeyBuilder

# KEYS[1] = semaphore; ARGV = permit ttl (ms), limit, permit id. Returns 1 when acquired.
_ACQUIRE = """
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local ttl = tonumber(ARGV[1])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
if redis.call('ZCARD', KEYS[1]) < tonumber(ARGV[2]) then
  redis.call('ZADD', KEYS[1], now + ttl, ARGV[3])
  redis.call('PEXPIRE', KEYS[1], ttl)
  return 1
end
return 0
"""

_MAX_BACKOFF_SECONDS = 1.0


class RedisLlmRateLimiter:
    def __init__(
        self,
        client: RedisCommands,
        keys: KeyBuilder,
        breaker: CircuitBreaker,
        *,
        max_concurrency: int,
        permit_ttl_seconds: float,
    ) -> None:
        if max_concurrency < 1:
            raise ValueError("max_concurrency must be >= 1")
        self._client = client
        self._key = keys.llm_semaphore()
        self._breaker = breaker
        self._limit = max_concurrency
        self._permit_ttl_ms = max(int(permit_ttl_seconds * 1000), 1)
        self._local = asyncio.Semaphore(max_concurrency)

    def slot(self) -> AbstractAsyncContextManager[None]:
        return self._slot()

    @asynccontextmanager
    async def _slot(self) -> AsyncIterator[None]:
        async with self._local:
            permit = await self._acquire()
            try:
                yield
            finally:
                if permit is not None:
                    await self._release(permit)

    async def _acquire(self) -> str | None:
        """The distributed permit id, or ``None`` when running on the local limit only."""
        permit = uuid.uuid4().hex
        attempt = 0
        while True:
            acquired = await self._breaker.call(lambda: self._try_acquire(permit), _degraded)
            if acquired is None:
                return None
            if acquired:
                return permit
            attempt += 1
            backoff = min(0.02 * 2**attempt, _MAX_BACKOFF_SECONDS)
            await asyncio.sleep(backoff * (0.5 + random.random() / 2))  # noqa: S311

    async def _try_acquire(self, permit: str) -> bool:
        result = await self._client.eval(
            _ACQUIRE, 1, self._key, self._permit_ttl_ms, self._limit, permit
        )
        return int(result) == 1

    async def _release(self, permit: str) -> None:
        async def remove() -> None:
            await self._client.zrem(self._key, permit)

        await self._breaker.call(remove, _noop)


async def _degraded() -> bool | None:
    return None


async def _noop() -> None:
    return None

"""``Idempotency-Key`` → run id in Redis (``SET NX EX``, FONTE §9).

Only a shortcut: the unique ``client_request_id`` column in Postgres is what guarantees one run
per key. Degraded, ``get`` answers ``None`` and ``put_if_absent`` ``False``.
"""

from datetime import timedelta
from uuid import UUID

from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands
from app.shared.infrastructure.cache.keys import KeyBuilder


class RedisIdempotencyStore:
    def __init__(self, client: RedisCommands, keys: KeyBuilder, breaker: CircuitBreaker) -> None:
        self._client = client
        self._keys = keys
        self._breaker = breaker

    async def get(self, key: str) -> UUID | None:
        async def read() -> UUID | None:
            value = await self._client.get(self._keys.idempotency(key))
            if value is None:
                return None
            try:
                return UUID(value)
            except ValueError:
                return None

        return await self._breaker.call(read, _none)

    async def put_if_absent(self, key: str, run_id: UUID, *, ttl: timedelta) -> bool:
        seconds = max(int(ttl.total_seconds()), 1)

        async def write() -> bool:
            stored = await self._client.set(
                self._keys.idempotency(key), str(run_id), ex=seconds, nx=True
            )
            return bool(stored)

        return await self._breaker.call(write, _false)


async def _none() -> UUID | None:
    return None


async def _false() -> bool:
    return False

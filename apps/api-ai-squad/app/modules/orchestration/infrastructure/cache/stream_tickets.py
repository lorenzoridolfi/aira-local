"""Single-use tickets of the session SSE in Redis (SSC-03..05).

``issue`` stores the grant under a random ticket with ``SET NX EX``; ``redeem`` reads and
deletes it in one Lua call, so two requests racing with the same ticket never both open the
stream. Without Redis (or with the breaker open) both raise ``StreamTicketsUnavailableError``:
a stream that cannot check its ticket must not open.

``namespace`` separates the tickets of another stream (the attachment events, ``rag-attachment``,
wired in the composition root) from the session's, whose keys stay as they were.
"""

import json
import secrets
from datetime import timedelta
from uuid import UUID

from app.modules.orchestration.application.ports.outbound.stream_tickets import (
    StreamTicketsUnavailableError,
)
from app.modules.orchestration.domain.session_stream import StreamGrant
from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands
from app.shared.infrastructure.cache.keys import KeyBuilder

TICKET_BYTES = 32

_REDEEM = """
local value = redis.call('GET', KEYS[1])
if value then redis.call('DEL', KEYS[1]) end
return value
"""


class RedisStreamTicketStore:
    def __init__(
        self,
        client: RedisCommands,
        keys: KeyBuilder,
        breaker: CircuitBreaker,
        *,
        namespace: str | None = None,
    ) -> None:
        self._client = client
        self._keys = keys
        self._breaker = breaker
        self._namespace = namespace

    async def issue(self, grant: StreamGrant, *, ttl: timedelta) -> str:
        ticket = secrets.token_urlsafe(TICKET_BYTES)
        value = json.dumps({"run_id": str(grant.run_id), "tenant_id": grant.tenant_id})
        seconds = max(int(ttl.total_seconds()), 1)

        async def write() -> bool:
            stored = await self._client.set(
                self._keys.stream_ticket(ticket, self._namespace), value, ex=seconds, nx=True
            )
            return bool(stored)

        if not await self._breaker.call(write, _unavailable_bool):
            raise StreamTicketsUnavailableError("stream ticket was not stored")
        return ticket

    async def redeem(self, ticket: str) -> StreamGrant | None:
        async def consume() -> object:
            key = self._keys.stream_ticket(ticket, self._namespace)
            return await self._client.eval(_REDEEM, 1, key)

        raw = await self._breaker.call(consume, _unavailable_object)
        if raw is None:
            return None
        try:
            data = json.loads(raw.decode() if isinstance(raw, bytes) else str(raw))
            return StreamGrant(run_id=UUID(data["run_id"]), tenant_id=str(data["tenant_id"]))
        except (ValueError, KeyError, TypeError):
            return None


class DisabledStreamTicketStore:
    """No Redis configured: the session stream is unavailable (503), never unauthenticated."""

    async def issue(self, grant: StreamGrant, *, ttl: timedelta) -> str:
        raise StreamTicketsUnavailableError("stream tickets disabled: no Redis configured")

    async def redeem(self, ticket: str) -> StreamGrant | None:
        raise StreamTicketsUnavailableError("stream tickets disabled: no Redis configured")


async def _unavailable_bool() -> bool:
    raise StreamTicketsUnavailableError("redis unavailable")


async def _unavailable_object() -> object:
    raise StreamTicketsUnavailableError("redis unavailable")

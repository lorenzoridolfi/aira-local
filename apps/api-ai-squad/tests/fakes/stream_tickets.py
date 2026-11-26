"""In-memory single-use stream tickets, with the ``available`` switch of the other fakes."""

from datetime import timedelta

from app.modules.orchestration.application.ports.outbound.stream_tickets import (
    StreamTicketStore,
    StreamTicketsUnavailableError,
)
from app.modules.orchestration.domain.session_stream import StreamGrant


class InMemoryStreamTicketStore:
    def __init__(self) -> None:
        self.available = True
        self.grants: dict[str, StreamGrant] = {}
        self._issued = 0

    async def issue(self, grant: StreamGrant, *, ttl: timedelta) -> str:
        if not self.available:
            raise StreamTicketsUnavailableError("down")
        self._issued += 1
        ticket = f"ticket-{self._issued}"
        self.grants[ticket] = grant
        return ticket

    async def redeem(self, ticket: str) -> StreamGrant | None:
        if not self.available:
            raise StreamTicketsUnavailableError("down")
        return self.grants.pop(ticket, None)


def bind_stream_tickets() -> StreamTicketStore:
    """Bind the fake to ``StreamTicketStore`` (checked by mypy)."""
    return InMemoryStreamTicketStore()

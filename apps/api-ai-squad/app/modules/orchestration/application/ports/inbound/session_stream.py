"""Inbound ports of the session SSE of the web front (SSC-03..10)."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Protocol

from app.modules.orchestration.domain.session_stream import Frame, SessionDetail, StreamGrant
from app.shared.application.principal import Principal
from app.shared.domain.ids import EntityId


@dataclass(frozen=True, slots=True)
class StreamTicket:
    ticket: str
    expires_in: int
    """Seconds the ticket stays valid."""


class IssueStreamTicket(Protocol):
    async def execute(self, run_id: EntityId, principal: Principal) -> StreamTicket: ...


class SessionStream(Protocol):
    async def redeem(self, run_id: EntityId, ticket: str) -> StreamGrant:
        """Validate and consume ``ticket`` for ``run_id``; ``UnauthorizedError`` otherwise."""
        ...

    def frames(self, grant: StreamGrant) -> AsyncIterator[Frame]:
        """The frames of the session until ``ended`` (catch-up first, then live)."""
        ...


class GetSessionDetail(Protocol):
    async def execute(self, run_id: EntityId, principal: Principal) -> SessionDetail:
        """The session of the caller's tenant; ``NotFoundError`` otherwise."""
        ...

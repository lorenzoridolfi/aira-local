"""Single-use tickets that open the session SSE (SSC-03..05).

The browser's ``EventSource`` sends no ``Authorization`` header, so the stream is opened with a
short-lived ticket in the query string, minted by an authenticated ``POST``. The ticket is an
opaque random string; what it allows (:class:`StreamGrant`) lives in the store, never in it.
"""

from datetime import timedelta
from typing import Protocol

from app.modules.orchestration.domain.session_stream import StreamGrant


class StreamTicketsUnavailableError(Exception):
    """The ticket store cannot be reached (Redis down or not configured). The API answers 503."""


class StreamTicketStore(Protocol):
    async def issue(self, grant: StreamGrant, *, ttl: timedelta) -> str:
        """Store ``grant`` under a new random ticket valid for ``ttl``; return the ticket.

        Raises :class:`StreamTicketsUnavailableError` when degraded."""
        ...

    async def redeem(self, ticket: str) -> StreamGrant | None:
        """The grant of ``ticket``, deleting it atomically: a ticket opens ONE stream.

        ``None`` when unknown, expired or already redeemed. Raises
        :class:`StreamTicketsUnavailableError` when degraded."""
        ...

"""Adapts the orchestration's single-use ticket store to the dossiers ``AttachmentTicketStore``
port (the attachment events SSE, design §3.7).

The modules are independent (import-linter), so only the composition root sees both: the
Redis store of the session tickets, under its own namespace (``rag-attachment``), keeps the
attachment's grant in its ``{run_id, tenant_id}`` value — the document id in ``run_id``. The
namespace keeps the two kinds apart: a session ticket never opens an attachment stream nor
the reverse.
"""

from datetime import timedelta

from app.modules.dossiers.application.ports.providers import (
    AttachmentGrant,
    AttachmentTicketsUnavailableError,
)
from app.modules.orchestration.application.ports.outbound.stream_tickets import (
    StreamTicketStore,
    StreamTicketsUnavailableError,
)
from app.modules.orchestration.domain.session_stream import StreamGrant

NAMESPACE = "rag-attachment"


class AttachmentTicketsBridge:
    def __init__(self, inner: StreamTicketStore) -> None:
        self._inner = inner

    async def issue(self, grant: AttachmentGrant, *, ttl: timedelta) -> str:
        try:
            return await self._inner.issue(
                StreamGrant(run_id=grant.document_id, tenant_id=grant.tenant_id), ttl=ttl
            )
        except StreamTicketsUnavailableError as error:
            raise AttachmentTicketsUnavailableError(str(error)) from None

    async def redeem(self, ticket: str) -> AttachmentGrant | None:
        try:
            grant = await self._inner.redeem(ticket)
        except StreamTicketsUnavailableError as error:
            raise AttachmentTicketsUnavailableError(str(error)) from None
        if grant is None:
            return None
        return AttachmentGrant(document_id=grant.run_id, tenant_id=grant.tenant_id)

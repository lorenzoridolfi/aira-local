"""In-memory single-use tickets of the attachment events stream (``available`` switch as the
other fakes)."""

from datetime import timedelta

from app.modules.dossiers.application.ports.providers import (
    AttachmentGrant,
    AttachmentTicketStore,
    AttachmentTicketsUnavailableError,
)


class InMemoryAttachmentTicketStore:
    def __init__(self) -> None:
        self.available = True
        self.grants: dict[str, AttachmentGrant] = {}
        self.ttls: list[timedelta] = []
        self._issued = 0

    async def issue(self, grant: AttachmentGrant, *, ttl: timedelta) -> str:
        if not self.available:
            raise AttachmentTicketsUnavailableError("down")
        self._issued += 1
        ticket = f"attachment-ticket-{self._issued}"
        self.grants[ticket] = grant
        self.ttls.append(ttl)
        return ticket

    async def redeem(self, ticket: str) -> AttachmentGrant | None:
        if not self.available:
            raise AttachmentTicketsUnavailableError("down")
        return self.grants.pop(ticket, None)


def bind_attachment_tickets() -> AttachmentTicketStore:
    """Bind the fake to ``AttachmentTicketStore`` (checked by mypy)."""
    return InMemoryAttachmentTicketStore()

"""The attachment events stream (ANX-02, 25-30, design §3.7).

``IssueAttachmentTicket`` is the authenticated half: it checks the document is an attachment
of the caller's tenant (404 otherwise, RAG-07) and stores a single-use ticket that freezes
``{tenant, document}``. ``AttachmentEventsUseCase`` is the public half (the ``EventSource``
sends no header): ``redeem`` consumes the ticket BEFORE the stream opens and ``frames`` polls
the stored state, so the stream works on any task, whichever one ingests (ANX-30).

The state becomes an event (design §3.7): ``PENDING`` with a stage → ``stage``; ``READY`` →
``ready`` when the summary is ``READY``, else ``ready_without_summary`` (``NULL`` covers old
attachments); ``FAILED`` → ``failed`` with the failure code (``internal`` without one). The
current state goes first, then only changes; a terminal state closes the stream, and so does
the ceiling (``failed{timeout}``) or a document that is gone (``failed{internal}``).
"""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from datetime import timedelta
from uuid import UUID

from app.modules.dossiers.application.ports.providers import (
    AttachmentGrant,
    AttachmentTicketStore,
    AttachmentTicketsUnavailableError,
)
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.application.use_cases.knowledge import (
    DOCUMENT_NOT_FOUND,
    require_customer,
)
from app.modules.dossiers.domain.document import (
    AttachmentState,
    DocumentStatus,
    FailureCode,
    SummaryStatus,
)
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock
from app.shared.domain.errors import (
    NotFoundError,
    ServiceUnavailableError,
    UnauthorizedError,
)

#: Same lifetime as the ticket of the session stream.
TICKET_TTL = timedelta(seconds=60)
POLL_SECONDS = 1.0
MAX_SECONDS = 600.0
TIMEOUT = "timeout"

INVALID_TICKET = "ticket inválido ou expirado"
TICKETS_UNAVAILABLE = "acompanhamento do anexo indisponível agora"


@dataclass(frozen=True, slots=True)
class AttachmentTicket:
    ticket: str
    expires_in: int


@dataclass(frozen=True, slots=True)
class AttachmentFrame:
    event: str
    data: dict[str, str] = field(default_factory=dict)


def _failed(code: str) -> AttachmentFrame:
    return AttachmentFrame("failed", {"code": code})


def frame_of(state: AttachmentState) -> AttachmentFrame | None:
    """The event of a stored state; ``None`` for a ``PENDING`` without stage (nothing to say)."""
    if state.status is DocumentStatus.FAILED:
        return _failed((state.failure_code or FailureCode.INTERNAL).value)
    if state.status is DocumentStatus.READY:
        if state.summary_status is SummaryStatus.READY:
            return AttachmentFrame("ready")
        return AttachmentFrame("ready_without_summary")
    if state.stage is None:
        return None
    return AttachmentFrame("stage", {"stage": state.stage.value})


class IssueAttachmentTicket:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        tickets: AttachmentTicketStore,
        ttl: timedelta = TICKET_TTL,
    ) -> None:
        self._uow_factory = uow_factory
        self._tickets = tickets
        self._ttl = ttl

    async def execute(self, document_id: UUID, principal: Principal) -> AttachmentTicket:
        tenant_id = require_customer(principal)
        async with self._uow_factory() as uow:
            state = await uow.documents.get_attachment_state(document_id, tenant_id=tenant_id)
        if state is None:
            raise NotFoundError(DOCUMENT_NOT_FOUND)
        grant = AttachmentGrant(document_id=document_id, tenant_id=tenant_id)
        try:
            ticket = await self._tickets.issue(grant, ttl=self._ttl)
        except AttachmentTicketsUnavailableError:
            raise ServiceUnavailableError(TICKETS_UNAVAILABLE) from None
        return AttachmentTicket(ticket=ticket, expires_in=int(self._ttl.total_seconds()))


class AttachmentEventsUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        tickets: AttachmentTicketStore,
        clock: Clock | None = None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        poll_seconds: float = POLL_SECONDS,
        max_seconds: float = MAX_SECONDS,
    ) -> None:
        self._uow_factory = uow_factory
        self._tickets = tickets
        self._clock = clock
        self._sleep = sleep
        self._poll_seconds = poll_seconds
        self._max_seconds = max_seconds

    async def redeem(self, document_id: UUID, ticket: str) -> AttachmentGrant:
        if not ticket:
            raise UnauthorizedError(INVALID_TICKET)
        try:
            grant = await self._tickets.redeem(ticket)
        except AttachmentTicketsUnavailableError:
            raise ServiceUnavailableError(TICKETS_UNAVAILABLE) from None
        if grant is None or grant.document_id != document_id:
            raise UnauthorizedError(INVALID_TICKET)
        return grant

    async def frames(self, grant: AttachmentGrant) -> AsyncIterator[AttachmentFrame]:
        deadline = self._elapsed() + self._max_seconds
        last: AttachmentFrame | None = None
        while True:
            async with self._uow_factory() as uow:
                state = await uow.documents.get_attachment_state(
                    grant.document_id, tenant_id=grant.tenant_id
                )
            if state is None:
                yield _failed(FailureCode.INTERNAL.value)
                return
            frame = frame_of(state)
            if frame is not None and frame != last:
                yield frame
                last = frame
            if state.status is not DocumentStatus.PENDING:
                return
            if self._elapsed() >= deadline:
                yield _failed(TIMEOUT)
                return
            await self._sleep(self._poll_seconds)

    def _elapsed(self) -> float:
        """Seconds on the injected clock (tests), else on the event loop's monotonic clock."""
        if self._clock is not None:
            return self._clock.now().timestamp()
        return asyncio.get_running_loop().time()

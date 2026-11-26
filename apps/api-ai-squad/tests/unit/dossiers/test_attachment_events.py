"""The attachment events stream (ANX-02, 25-30, design §3.7): the ticket and the generator
that polls the stored state, over the in-memory store, a fake clock and a fake sleep."""

from collections.abc import Callable
from dataclasses import dataclass, field
from uuid import UUID, uuid4

import pytest

from app.modules.dossiers.application.ports.providers import AttachmentGrant
from app.modules.dossiers.application.use_cases.attachment_events import (
    AttachmentEventsUseCase,
    AttachmentFrame,
    IssueAttachmentTicket,
)
from app.modules.dossiers.domain.document import (
    AttachmentStage,
    ContentType,
    Document,
    DocumentKind,
    DocumentStatus,
    FailureCode,
    SummaryStatus,
)
from app.shared.application.principal import Principal
from app.shared.domain.errors import (
    BadRequestError,
    NotFoundError,
    ServiceUnavailableError,
    UnauthorizedError,
)
from tests.fakes.attachment_tickets import InMemoryAttachmentTicketStore
from tests.unit.dossiers.conftest import Env

POLL = 1.0
MAX = 10.0


@dataclass
class Ticker:
    """The fake ``sleep``: advances the clock and runs the next scripted change, if any."""

    env: Env
    steps: list[Callable[[Document], None]] = field(default_factory=list)
    sleeps: int = 0

    async def __call__(self, seconds: float) -> None:
        self.sleeps += 1
        self.env.clock.advance(seconds)
        if self.steps:
            step = self.steps.pop(0)
            for document in list(self.env.store.state.documents.values()):
                step(document)


def _seed(env: Env, *, tenant: str = "t1", kind: DocumentKind = DocumentKind.ATTACHMENT) -> UUID:
    document = Document(
        id=uuid4(),
        dossier_id=None,
        title="contrato.pdf",
        content_type=ContentType.PLAIN,
        checksum="x",
        size_bytes=1,
        content="",
        status=DocumentStatus.PENDING,
        error=None,
        created_at=env.clock.now(),
        tenant_id=tenant,
        kind=kind,
        stage=AttachmentStage.STORED if kind is DocumentKind.ATTACHMENT else None,
    )
    env.store.state.documents[document.id] = document
    return document.id


def _events(env: Env, ticker: Ticker) -> AttachmentEventsUseCase:
    return AttachmentEventsUseCase(
        uow_factory=env.store.uow,
        tickets=InMemoryAttachmentTicketStore(),
        clock=env.clock,
        sleep=ticker,
        poll_seconds=POLL,
        max_seconds=MAX,
    )


async def _frames(env: Env, ticker: Ticker, document_id: UUID) -> list[AttachmentFrame]:
    grant = AttachmentGrant(document_id=document_id, tenant_id="t1")
    return [frame async for frame in _events(env, ticker).frames(grant)]


def _ready(summary: SummaryStatus | None) -> Callable[[Document], None]:
    def step(document: Document) -> None:
        document.summary_status = summary
        document.mark_ready()

    return step


async def test_stored_then_extracting_then_ready_gives_three_events_and_closes(env: Env) -> None:
    document_id = _seed(env)
    ticker = Ticker(
        env,
        [
            lambda d: d.advance(AttachmentStage.STORED),  # no change: nothing emitted
            lambda d: d.advance(AttachmentStage.EXTRACTING),
            _ready(SummaryStatus.READY),
        ],
    )
    frames = await _frames(env, ticker, document_id)
    assert frames == [
        AttachmentFrame("stage", {"stage": "stored"}),
        AttachmentFrame("stage", {"stage": "extracting"}),
        AttachmentFrame("ready", {}),
    ]
    assert ticker.sleeps == 3


async def test_an_attachment_already_ready_gives_one_event_and_closes(env: Env) -> None:
    document_id = _seed(env)
    _ready(SummaryStatus.READY)(env.store.state.documents[document_id])
    ticker = Ticker(env)
    assert await _frames(env, ticker, document_id) == [AttachmentFrame("ready", {})]
    assert ticker.sleeps == 0


@pytest.mark.parametrize("summary", [None, SummaryStatus.FAILED])
async def test_ready_without_a_summary_is_ready_without_summary(
    env: Env, summary: SummaryStatus | None
) -> None:
    document_id = _seed(env)
    _ready(summary)(env.store.state.documents[document_id])
    frames = await _frames(env, Ticker(env), document_id)
    assert frames == [AttachmentFrame("ready_without_summary", {})]


async def test_failed_gives_its_code_or_internal(env: Env) -> None:
    coded, bare = _seed(env), _seed(env)
    env.store.state.documents[coded].mark_failed("NoText", FailureCode.NO_TEXT)
    env.store.state.documents[bare].mark_failed("Boom")
    assert await _frames(env, Ticker(env), coded) == [
        AttachmentFrame("failed", {"code": "no_text"})
    ]
    assert await _frames(env, Ticker(env), bare) == [
        AttachmentFrame("failed", {"code": "internal"})
    ]


async def test_after_the_ceiling_it_emits_failed_timeout_and_closes(env: Env) -> None:
    document_id = _seed(env)
    ticker = Ticker(env)
    frames = await _frames(env, ticker, document_id)
    assert frames == [
        AttachmentFrame("stage", {"stage": "stored"}),
        AttachmentFrame("failed", {"code": "timeout"}),
    ]
    assert ticker.sleeps == int(MAX / POLL)


async def test_a_document_gone_mid_stream_is_failed_internal(env: Env) -> None:
    document_id = _seed(env)

    def gone(document: Document) -> None:
        del env.store.state.documents[document.id]

    ticker = Ticker(env, [gone])
    frames = await _frames(env, ticker, document_id)
    assert frames[-1] == AttachmentFrame("failed", {"code": "internal"})
    assert len(frames) == 2


async def test_frames_read_only_the_grant_tenant(env: Env) -> None:
    document_id = _seed(env, tenant="t2")
    assert await _frames(env, Ticker(env), document_id) == [
        AttachmentFrame("failed", {"code": "internal"})
    ]


# ── ticket ──────────────────────────────────────────────────────────────────


def _issue(env: Env, tickets: InMemoryAttachmentTicketStore) -> IssueAttachmentTicket:
    return IssueAttachmentTicket(uow_factory=env.store.uow, tickets=tickets)


async def test_the_ticket_freezes_tenant_and_document_and_opens_once(
    env: Env, alice: Principal
) -> None:
    tickets = InMemoryAttachmentTicketStore()
    document_id = _seed(env)
    issued = await _issue(env, tickets).execute(document_id, alice)
    assert issued.expires_in == 60
    events = AttachmentEventsUseCase(uow_factory=env.store.uow, tickets=tickets)
    grant = await events.redeem(document_id, issued.ticket)
    assert grant == AttachmentGrant(document_id=document_id, tenant_id="t1")
    with pytest.raises(UnauthorizedError):
        await events.redeem(document_id, issued.ticket)  # single use


async def test_a_ticket_of_another_document_is_401(env: Env, alice: Principal) -> None:
    tickets = InMemoryAttachmentTicketStore()
    first, second = _seed(env), _seed(env)
    issued = await _issue(env, tickets).execute(first, alice)
    events = AttachmentEventsUseCase(uow_factory=env.store.uow, tickets=tickets)
    with pytest.raises(UnauthorizedError):
        await events.redeem(second, issued.ticket)
    with pytest.raises(UnauthorizedError):
        await events.redeem(second, "")


async def test_no_ticket_for_a_document_outside_the_tenant_or_not_an_attachment(
    env: Env, alice: Principal, bob: Principal
) -> None:
    tickets = InMemoryAttachmentTicketStore()
    issue = _issue(env, tickets)
    with pytest.raises(NotFoundError):
        await issue.execute(_seed(env), bob)
    with pytest.raises(NotFoundError):
        await issue.execute(_seed(env, kind=DocumentKind.DELIVERABLE), alice)
    assert tickets.grants == {}


async def test_unscoped_mjv_is_400_and_a_store_down_is_503(env: Env, alice: Principal) -> None:
    tickets = InMemoryAttachmentTicketStore()
    unscoped = Principal(sub="m", tenant_id="mjv", scopes=alice.scopes, unscoped=True)
    with pytest.raises(BadRequestError):
        await _issue(env, tickets).execute(_seed(env), unscoped)
    tickets.available = False
    with pytest.raises(ServiceUnavailableError):
        await _issue(env, tickets).execute(_seed(env), alice)
    events = AttachmentEventsUseCase(uow_factory=env.store.uow, tickets=tickets)
    with pytest.raises(ServiceUnavailableError):
        await events.redeem(uuid4(), "x")

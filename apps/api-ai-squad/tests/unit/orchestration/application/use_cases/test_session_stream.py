"""Session stream ticket and frames (spec ``api-ai-squad-v4-session-stream-cancel``, SSC-03..10)."""

import asyncio
from datetime import timedelta
from uuid import uuid4

import pytest

from app.modules.orchestration.application.ports.inbound.runs import StartRunCommand
from app.modules.orchestration.application.use_cases.session_stream import (
    GetSessionDetailUseCase,
    IssueStreamTicketUseCase,
    SessionStreamUseCase,
)
from app.modules.orchestration.domain.session_stream import Frame, StreamGrant
from app.modules.orchestration.domain.session_summary import SessionStatus
from app.shared.domain.errors import (
    ForbiddenError,
    NotFoundError,
    ServiceUnavailableError,
    UnauthorizedError,
)
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts
from tests.fakes.stream_tickets import InMemoryStreamTicketStore

from .conftest import OTHER_TENANT, TENANT, UseCases, principal


@pytest.fixture
def tickets() -> InMemoryStreamTicketStore:
    return InMemoryStreamTicketStore()


@pytest.fixture
def issue(ports: FakePorts, tickets: InMemoryStreamTicketStore) -> IssueStreamTicketUseCase:
    return IssueStreamTicketUseCase(uow_factory=ports.uow_factory, tickets=tickets)


@pytest.fixture
def stream(ports: FakePorts, tickets: InMemoryStreamTicketStore) -> SessionStreamUseCase:
    return SessionStreamUseCase(
        uow_factory=ports.uow_factory,
        workflows=ports.workflows,
        events=ports.events,
        tickets=tickets,
        block_seconds=0.05,
        poll_seconds=0.01,
    )


async def started(uc: UseCases) -> EntityId:
    command = StartRunCommand(workflow_key="squad-exemplo", dossier_ids=(), input={"x": "y"})
    return (await uc.start.execute(command, principal())).run_id


async def collect(stream: SessionStreamUseCase, grant: StreamGrant, n: int) -> list[Frame]:
    frames: list[Frame] = []
    async for frame in stream.frames(grant):
        frames.append(frame)
        if len(frames) == n:
            break
    return frames


async def test_ticket_is_single_use_and_bound_to_the_run(
    uc: UseCases, issue: IssueStreamTicketUseCase, stream: SessionStreamUseCase
) -> None:
    run_id = await started(uc)
    issued = await issue.execute(run_id, principal())
    assert issued.expires_in == 60

    with pytest.raises(UnauthorizedError):
        await stream.redeem(uuid4(), issued.ticket)  # other run: consumed and refused
    with pytest.raises(UnauthorizedError):
        await stream.redeem(run_id, issued.ticket)

    fresh = await issue.execute(run_id, principal())
    assert await stream.redeem(run_id, fresh.ticket) == StreamGrant(run_id, TENANT)
    with pytest.raises(UnauthorizedError):
        await stream.redeem(run_id, fresh.ticket)
    with pytest.raises(UnauthorizedError):
        await stream.redeem(run_id, "")


async def test_ticket_of_another_tenants_run_is_not_found(
    uc: UseCases, issue: IssueStreamTicketUseCase
) -> None:
    run_id = await started(uc)
    with pytest.raises(NotFoundError):
        await issue.execute(run_id, principal(OTHER_TENANT))
    with pytest.raises(ForbiddenError):
        await issue.execute(run_id, principal(scopes=frozenset({"runs:write"})))


async def test_ticket_store_down_is_503(
    uc: UseCases,
    issue: IssueStreamTicketUseCase,
    stream: SessionStreamUseCase,
    tickets: InMemoryStreamTicketStore,
) -> None:
    run_id = await started(uc)
    tickets.available = False
    with pytest.raises(ServiceUnavailableError):
        await issue.execute(run_id, principal())
    with pytest.raises(ServiceUnavailableError):
        await stream.redeem(run_id, "qualquer")


async def test_frames_follow_the_run_until_it_ends(
    uc: UseCases, stream: SessionStreamUseCase, ports: FakePorts
) -> None:
    run_id = await started(uc)
    received: list[Frame] = []

    async def follow() -> None:
        async for frame in stream.frames(StreamGrant(run_id, TENANT)):
            received.append(frame)

    task = asyncio.create_task(follow())
    await asyncio.sleep(0.05)
    # A queued run is already shown running (as in the session list): its first phase too.
    assert [f.event for f in received] == ["plan", "progress"]

    await uc.cancel.execute(run_id, principal())
    await asyncio.wait_for(task, 1)

    assert received[-1] == Frame("ended", {"status": "interrupted"})


async def test_frames_poll_the_database_when_the_event_stream_is_down(
    uc: UseCases, stream: SessionStreamUseCase, ports: FakePorts
) -> None:
    ports.events.available = False
    run_id = await started(uc)
    task = asyncio.create_task(collect(stream, StreamGrant(run_id, TENANT), 3))
    await asyncio.sleep(0.03)
    await uc.cancel.execute(run_id, principal())

    frames = await asyncio.wait_for(task, 1)

    assert [f.event for f in frames] == ["plan", "progress", "ended"]


async def test_run_of_another_tenant_ends_as_not_found(
    uc: UseCases, stream: SessionStreamUseCase
) -> None:
    run_id = await started(uc)

    frames = await collect(stream, StreamGrant(run_id, OTHER_TENANT), 5)

    assert frames == [Frame("ended", {"status": "error", "error": "sessão não encontrada"})]


# --- FILA-10/11: the detail of a run waiting in its tenant's queue ---------------------------


@pytest.fixture
def detail(ports: FakePorts) -> GetSessionDetailUseCase:
    return GetSessionDetailUseCase(uow_factory=ports.uow_factory, workflows=ports.workflows)


async def test_detail_of_a_run_waiting_behind_others_is_queued_with_its_position(
    uc: UseCases, detail: GetSessionDetailUseCase, ports: FakePorts
) -> None:
    await started(uc)
    second = await started(uc)
    third = await started(uc)
    await ports.lease.claim(owner="w", limit=5, ttl=timedelta(seconds=120))  # the first one

    waiting = await detail.execute(third, principal())
    behind = await detail.execute(second, principal())

    assert (waiting.status, waiting.queue_position) == (SessionStatus.QUEUED, 2)
    assert (behind.status, behind.queue_position) == (SessionStatus.QUEUED, 1)


async def test_detail_out_of_the_queue_has_position_zero(
    uc: UseCases, detail: GetSessionDetailUseCase, ports: FakePorts
) -> None:
    head = await started(uc)
    nobody_ahead = await detail.execute(head, principal())
    assert (nobody_ahead.status, nobody_ahead.queue_position) == (SessionStatus.RUNNING, 0)

    await ports.lease.claim(owner="w", limit=5, ttl=timedelta(seconds=120))

    running = await detail.execute(head, principal())
    assert (running.status, running.queue_position) == (SessionStatus.RUNNING, 0)


async def test_the_stream_of_a_run_in_the_queue_follows_it_until_it_starts(
    uc: UseCases, stream: SessionStreamUseCase, ports: FakePorts
) -> None:
    """FILA-12: the queue moves and the run starts without the client reconnecting."""
    first = await started(uc)
    second = await started(uc)
    received: list[Frame] = []

    async def follow() -> None:
        async for frame in stream.frames(StreamGrant(second, TENANT)):
            received.append(frame)

    task = asyncio.create_task(follow())
    await asyncio.sleep(0.03)
    assert received == [Frame("queue", {"status": "queued", "position": 1})]

    await uc.cancel.execute(first, principal())  # the queue moves: ``second`` is the head
    await asyncio.sleep(0.15)
    await uc.cancel.execute(second, principal())
    await asyncio.wait_for(task, 1)

    assert [f.event for f in received] == ["queue", "queue", "plan", "progress", "ended"]
    assert received[1] == Frame("queue", {"status": "running", "position": 0})

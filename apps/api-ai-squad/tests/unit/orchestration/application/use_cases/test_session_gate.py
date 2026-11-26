"""The phase gate of a ``graph`` session: the detail and the stream while it waits, and the
approval that requeues it (HITL-06, HITL-08..11)."""

from datetime import timedelta

import pytest

from app.modules.orchestration.application.ports.inbound.session_actions import (
    ApproveGateCommand,
)
from app.modules.orchestration.application.use_cases.cancel_run import CancelRunUseCase
from app.modules.orchestration.application.use_cases.session_actions import (
    ApproveSessionGateUseCase,
)
from app.modules.orchestration.application.use_cases.session_stream import (
    GetSessionDetailUseCase,
    SessionStreamUseCase,
)
from app.modules.orchestration.domain.human import HumanRequest, HumanRequestStatus
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.domain.session_stream import StreamGrant
from app.modules.orchestration.domain.session_summary import SessionStatus
from app.modules.orchestration.domain.step import StepKind
from app.shared.domain.errors import InvalidTransitionError, NotFoundError
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts
from tests.fakes.stream_tickets import InMemoryStreamTicketStore

from .conftest import OTHER_TENANT, TENANT, principal
from .test_session_stream_graph import FRAME, all_frames, close_phase, start_graph_run


@pytest.fixture
def stream(ports: FakePorts) -> SessionStreamUseCase:
    return SessionStreamUseCase(
        uow_factory=ports.uow_factory,
        workflows=ports.workflows,
        events=ports.events,
        tickets=InMemoryStreamTicketStore(),
        block_seconds=0.01,
        poll_seconds=0.01,
    )


@pytest.fixture
def detail(ports: FakePorts) -> GetSessionDetailUseCase:
    return GetSessionDetailUseCase(uow_factory=ports.uow_factory, workflows=ports.workflows)


def approve(ports: FakePorts) -> ApproveSessionGateUseCase:
    return ApproveSessionGateUseCase(
        uow_factory=ports.uow_factory, notifier=ports.notifier, clock=ports.clock
    )


async def paused_run(ports: FakePorts) -> EntityId:
    """What ``PhaseSteps.succeed(pause_question=…)`` leaves: the first phase closed, the gate
    open on its PHASE step and the run ``WAITING_HUMAN``."""
    run_id = await start_graph_run(ports)
    await close_phase(ports, run_id, "abertura", 100, FRAME.to_json())
    async with ports.uow_factory() as uow:
        [step] = [s for s in await uow.steps.list_for_run(run_id) if s.kind is StepKind.PHASE]
        now = ports.clock.now()
        await uow.human_requests.add(
            HumanRequest.open(
                request_id=ports.ids.new_id(),
                run_id=run_id,
                step_id=step.id,
                question="Revise a fase abertura antes de seguir.",
                now=now,
            )
        )
        run = await uow.runs.get(run_id)
        assert run is not None
        run.wait_for_human(now=now)
        await uow.runs.save(run, owner=None)
        await uow.commit()
    return run_id


async def test_the_detail_of_a_paused_session_carries_the_gate(
    ports: FakePorts, detail: GetSessionDetailUseCase
) -> None:
    run_id = await paused_run(ports)

    found = await detail.execute(run_id, principal())

    assert found.status is SessionStatus.AWAITING
    assert found.paused_gate is not None
    # The step of the fake workflow has no ``gate``: a generic review (HITL-07).
    assert found.paused_gate.to_json() == {"kind": "review", "phase_id": "abertura"}


async def test_the_stream_of_a_paused_session_sends_the_gate_and_stays_open(
    ports: FakePorts, stream: SessionStreamUseCase
) -> None:
    run_id = await paused_run(ports)
    events: list[str] = []

    async for frame in stream.frames(StreamGrant(run_id, TENANT)):
        events.append(frame.event)
        if frame.event == "gate":
            assert frame.data == {"kind": "review", "phase_id": "abertura"}
            break

    assert events == ["plan", "phase", "gate"]


async def test_approve_answers_the_gate_requeues_and_wakes_the_workers(
    ports: FakePorts, detail: GetSessionDetailUseCase
) -> None:
    run_id = await paused_run(ports)
    ports.notifier.notified.clear()

    status = await approve(ports).execute(
        ApproveGateCommand(run_id=run_id, adjustment="Foque em PMEs.", winner=None), principal()
    )

    assert status is SessionStatus.RUNNING
    async with ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)
        [request] = await uow.human_requests.list_for_run(run_id)
    assert run is not None and run.status is RunStatus.QUEUED
    assert request.status is HumanRequestStatus.ANSWERED
    assert (request.answer, request.answered_by) == ("Foque em PMEs.", "user-1")
    assert ports.notifier.notified == [run_id]
    assert (await detail.execute(run_id, principal())).paused_gate is None


async def test_a_second_approval_is_a_conflict(ports: FakePorts) -> None:
    run_id = await paused_run(ports)
    command = ApproveGateCommand(run_id=run_id)
    await approve(ports).execute(command, principal())

    with pytest.raises(InvalidTransitionError):
        await approve(ports).execute(command, principal())


async def test_approve_a_session_that_is_not_waiting_is_a_conflict(ports: FakePorts) -> None:
    run_id = await start_graph_run(ports)

    with pytest.raises(InvalidTransitionError):
        await approve(ports).execute(ApproveGateCommand(run_id=run_id), principal())


async def test_approve_another_tenants_session_is_not_found(ports: FakePorts) -> None:
    run_id = await paused_run(ports)

    with pytest.raises(NotFoundError):
        await approve(ports).execute(
            ApproveGateCommand(run_id=run_id), principal(tenant_id=OTHER_TENANT)
        )


async def test_cancel_of_a_paused_session_closes_the_gate(
    ports: FakePorts, stream: SessionStreamUseCase
) -> None:
    run_id = await paused_run(ports)

    await CancelRunUseCase(
        uow_factory=ports.uow_factory,
        clock=ports.clock,
        events=ports.events,
        notifier=ports.notifier,
        event_stream_ttl=timedelta(hours=1),
    ).execute(run_id, principal())

    async with ports.uow_factory() as uow:
        [request] = await uow.human_requests.list_for_run(run_id)
    assert request.status is HumanRequestStatus.CANCELLED
    frames = await all_frames(stream, run_id)
    assert frames[-1].event == "ended" and frames[-1].data["status"] == "interrupted"
    assert "gate" not in [f.event for f in frames]

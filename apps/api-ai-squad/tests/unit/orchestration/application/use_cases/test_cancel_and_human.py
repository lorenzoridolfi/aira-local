"""CancelRun (RUN-04), ListHumanRequests and AnswerHumanRequest (HUM-02, HUM-03)."""

from collections.abc import Awaitable, Callable
from datetime import timedelta
from typing import Self

import pytest

from app.modules.orchestration.application.ports.inbound.human import (
    AnswerHumanRequestCommand,
)
from app.modules.orchestration.application.ports.inbound.runs import StartRunCommand
from app.modules.orchestration.application.ports.outbound.messaging import RunEventType
from app.modules.orchestration.application.use_cases.cancel_run import CancelRunUseCase
from app.modules.orchestration.domain.human import HumanRequest, HumanRequestStatus
from app.modules.orchestration.domain.run import Run, RunStatus, Usage
from app.modules.orchestration.domain.step import RunStep, StepKind
from app.shared.domain.errors import (
    ForbiddenError,
    InvalidTransitionError,
    NotFoundError,
    ValidationError,
)
from app.shared.domain.ids import EntityId
from tests.fakes.orchestration_store import InMemoryUnitOfWork, OrchestrationState

from .conftest import EVENT_STREAM_TTL, OTHER_TENANT, UseCases, principal

OWNER = "worker-1"


async def start(uc: UseCases) -> EntityId:
    result = await uc.start.execute(
        StartRunCommand(workflow_key="squad-exemplo", dossier_ids=(), input={}), principal()
    )
    uc.ports.notifier.notified.clear()
    return result.run_id


def stored(uc: UseCases, run_id: EntityId) -> Run:
    return uc.ports.uow_factory.state.runs[run_id]


async def make_running(uc: UseCases, run_id: EntityId) -> None:
    claimed = await uc.ports.lease.claim(owner=OWNER, limit=10, ttl=timedelta(seconds=120))
    assert run_id in claimed


async def make_waiting_human(uc: UseCases, run_id: EntityId) -> HumanRequest:
    await make_running(uc, run_id)
    now = uc.ports.clock.now()
    step = RunStep.begin(
        step_id=uc.ports.ids.new_id(),
        run_id=run_id,
        sequence=0,
        kind=StepKind.ORCHESTRATION,
        workflow_step_key="abertura",
        now=now,
    )
    request = HumanRequest.open(
        request_id=uc.ports.ids.new_id(),
        run_id=run_id,
        step_id=step.id,
        question="Qual o orçamento?",
        now=now,
    )
    async with uc.ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)
        assert run is not None
        run.wait_for_human(now=now)
        await uow.runs.save(run, owner=OWNER)
        await uow.steps.add(step)
        await uow.human_requests.add(request)
        await uow.commit()
    return request


# --- CancelRun ------------------------------------------------------------------------------


@pytest.mark.parametrize("state", ["queued", "running", "waiting_human"])
async def test_cancel_active_run(uc: UseCases, state: str) -> None:
    run_id = await start(uc)
    if state == "running":
        await make_running(uc, run_id)
    elif state == "waiting_human":
        await make_waiting_human(uc, run_id)

    run = await uc.cancel.execute(run_id, principal())

    assert run.status is RunStatus.CANCELLED
    persisted = stored(uc, run_id)
    assert persisted.status is RunStatus.CANCELLED
    assert persisted.finished_at is not None
    assert persisted.lease_owner is None
    assert uc.ports.events.types(run_id)[-1] is RunEventType.RUN_CANCELLED
    assert uc.ports.events.expirations[run_id] == EVENT_STREAM_TTL


@pytest.mark.parametrize(
    ("state", "notifies"), [("queued", True), ("waiting_human", True), ("running", False)]
)
async def test_cancel_wakes_the_workers_when_the_tenant_queue_may_move(
    uc: UseCases, state: str, notifies: bool
) -> None:
    """FILA-03/08/16: a cancelled WAITING_HUMAN frees the tenant's slot and a cancelled QUEUED
    leaves the queue; a RUNNING one is let go by its worker, which notifies when it stops."""
    run_id = await start(uc)
    if state == "running":
        await make_running(uc, run_id)
    elif state == "waiting_human":
        await make_waiting_human(uc, run_id)

    await uc.cancel.execute(run_id, principal())

    assert uc.ports.notifier.notified == ([run_id] if notifies else [])


async def test_cancel_notifier_failure_does_not_fail(uc: UseCases) -> None:
    run_id = await start(uc)

    async def broken(run_id: object) -> None:
        raise RuntimeError("redis down")

    uc.ports.notifier.notify = broken  # type: ignore[method-assign]

    run = await uc.cancel.execute(run_id, principal())

    assert run.status is RunStatus.CANCELLED


async def test_cancel_closes_the_open_human_request(uc: UseCases) -> None:
    run_id = await start(uc)
    request = await make_waiting_human(uc, run_id)

    await uc.cancel.execute(run_id, principal())

    closed = uc.ports.uow_factory.state.human_requests[request.id]
    assert closed.status is HumanRequestStatus.CANCELLED


async def test_cancel_terminal_run_is_invalid_transition(uc: UseCases) -> None:
    run_id = await start(uc)
    await uc.cancel.execute(run_id, principal())

    with pytest.raises(InvalidTransitionError):
        await uc.cancel.execute(run_id, principal())


async def test_cancel_run_of_another_tenant_is_not_found(uc: UseCases) -> None:
    run_id = await start(uc)

    with pytest.raises(NotFoundError):
        await uc.cancel.execute(run_id, principal(tenant_id=OTHER_TENANT))
    assert stored(uc, run_id).status is RunStatus.QUEUED


async def test_cancel_requires_write_scope(uc: UseCases) -> None:
    run_id = await start(uc)

    with pytest.raises(ForbiddenError):
        await uc.cancel.execute(run_id, principal(scopes=frozenset({"runs:read"})))


class _RacingUnitOfWork(InMemoryUnitOfWork):
    """On its first read of a run, lets the "engine" commit a change to that run first,
    so the caller's copy is stale by the time it saves."""

    def __init__(
        self, state: OrchestrationState, engine_write: Callable[[EntityId], Awaitable[None]]
    ) -> None:
        super().__init__(state)
        self._engine_write = engine_write

    async def __aenter__(self) -> Self:
        await super().__aenter__()
        read = self.runs.get

        async def get_then_race(run_id: EntityId) -> Run | None:
            found = await read(run_id)
            await self._engine_write(run_id)
            return found

        self.runs.get = get_then_race  # type: ignore[method-assign]
        return self


async def test_cancel_retries_when_the_engine_wrote_concurrently(uc: UseCases) -> None:
    run_id = await start(uc)
    await make_running(uc, run_id)
    state = uc.ports.uow_factory.state
    races = 0

    async def engine_write(target: EntityId) -> None:
        nonlocal races
        races += 1
        async with uc.ports.uow_factory() as uow:
            current = await uow.runs.get(target)
            assert current is not None
            current.add_usage(Usage(input_tokens=10), now=uc.ports.clock.now())
            await uow.runs.save(current, owner=OWNER)
            await uow.commit()

    first = True

    def factory() -> InMemoryUnitOfWork:
        nonlocal first
        if first:
            first = False
            return _RacingUnitOfWork(state, engine_write)
        return InMemoryUnitOfWork(state)

    cancel = CancelRunUseCase(
        uow_factory=factory,
        events=uc.ports.events,
        notifier=uc.ports.notifier,
        clock=uc.ports.clock,
        event_stream_ttl=EVENT_STREAM_TTL,
    )

    run = await cancel.execute(run_id, principal())

    assert races == 1
    assert run.status is RunStatus.CANCELLED
    persisted = stored(uc, run_id)
    assert persisted.status is RunStatus.CANCELLED
    assert persisted.usage.input_tokens == 10


# --- ListHumanRequests ----------------------------------------------------------------------


async def test_list_human_requests(uc: UseCases) -> None:
    run_id = await start(uc)
    request = await make_waiting_human(uc, run_id)

    found = await uc.list_humans.execute(run_id, principal())

    assert [r.id for r in found] == [request.id]


async def test_list_human_requests_of_another_tenant_is_not_found(uc: UseCases) -> None:
    run_id = await start(uc)

    with pytest.raises(NotFoundError):
        await uc.list_humans.execute(run_id, principal(tenant_id=OTHER_TENANT))


# --- AnswerHumanRequest ---------------------------------------------------------------------


def answer(
    run_id: EntityId, request_id: EntityId, text: str = "R$ 10 mil"
) -> AnswerHumanRequestCommand:
    return AnswerHumanRequestCommand(run_id=run_id, request_id=request_id, answer=text)


async def test_answer_requeues_the_run_and_notifies(uc: UseCases) -> None:
    run_id = await start(uc)
    request = await make_waiting_human(uc, run_id)

    answered = await uc.answer.execute(answer(run_id, request.id), principal(sub="ana"))

    assert answered.status is HumanRequestStatus.ANSWERED
    assert answered.answer == "R$ 10 mil"
    assert answered.answered_by == "ana"
    persisted = uc.ports.uow_factory.state.human_requests[request.id]
    assert persisted.status is HumanRequestStatus.ANSWERED
    assert stored(uc, run_id).status is RunStatus.QUEUED
    assert uc.ports.notifier.notified == [run_id]


async def test_answer_twice_is_invalid_transition(uc: UseCases) -> None:
    run_id = await start(uc)
    request = await make_waiting_human(uc, run_id)
    await uc.answer.execute(answer(run_id, request.id), principal())

    with pytest.raises(InvalidTransitionError):
        await uc.answer.execute(answer(run_id, request.id), principal())


async def test_answer_when_run_is_not_waiting_is_invalid_transition(uc: UseCases) -> None:
    run_id = await start(uc)
    request = await make_waiting_human(uc, run_id)
    await uc.cancel.execute(run_id, principal())

    with pytest.raises(InvalidTransitionError):
        await uc.answer.execute(answer(run_id, request.id), principal())


async def test_answer_blank_is_validation_error(uc: UseCases) -> None:
    run_id = await start(uc)
    request = await make_waiting_human(uc, run_id)

    with pytest.raises(ValidationError):
        await uc.answer.execute(answer(run_id, request.id, "   "), principal())
    assert stored(uc, run_id).status is RunStatus.WAITING_HUMAN


async def test_answer_request_of_another_run_is_not_found(uc: UseCases) -> None:
    run_b = await start(uc)  # first: the head of the tenant's queue is the one claimed (FILA)
    run_a = await start(uc)
    request = await make_waiting_human(uc, run_b)

    with pytest.raises(NotFoundError):
        await uc.answer.execute(answer(run_a, request.id), principal())


async def test_answer_of_another_tenant_is_not_found(uc: UseCases) -> None:
    run_id = await start(uc)
    request = await make_waiting_human(uc, run_id)

    with pytest.raises(NotFoundError):
        await uc.answer.execute(answer(run_id, request.id), principal(tenant_id=OTHER_TENANT))


async def test_answer_notifier_failure_does_not_fail(uc: UseCases) -> None:
    run_id = await start(uc)
    request = await make_waiting_human(uc, run_id)

    async def broken(run_id: object) -> None:
        raise RuntimeError("redis down")

    uc.ports.notifier.notify = broken  # type: ignore[method-assign]

    await uc.answer.execute(answer(run_id, request.id), principal())

    assert stored(uc, run_id).status is RunStatus.QUEUED

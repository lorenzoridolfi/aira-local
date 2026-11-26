"""The in-memory fakes mirror the Postgres adapters for the rewind (C2 of spec
``api-ai-squad-v4-pausar-sessao``): ``tests/integration/runs/test_lease.py``,
``test_run_context.py`` and ``test_in_progress_statuses.py`` are the same cases over SQL."""

from datetime import timedelta

from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.run import Run, RunStatus
from app.modules.orchestration.domain.run_context import RunContext, RunContextStatus
from app.modules.orchestration.domain.step import DELIVERABLE_PHASE_KEY, RunStep, StepKind
from tests.fakes.clock import FakeClock, SequentialIdGenerator
from tests.fakes.lease import InMemoryLeaseManager
from tests.fakes.orchestration_store import InMemoryUnitOfWorkFactory
from tests.unit.orchestration.domain.conftest import make_run

TTL = timedelta(seconds=120)


def setup() -> tuple[InMemoryUnitOfWorkFactory, InMemoryLeaseManager, FakeClock]:
    factory = InMemoryUnitOfWorkFactory()
    clock = FakeClock()
    return factory, InMemoryLeaseManager(factory.state, clock), clock


async def add(factory: InMemoryUnitOfWorkFactory, run: Run) -> None:
    async with factory() as uow:
        await uow.runs.add(run)
        await uow.commit()


async def rewind(
    factory: InMemoryUnitOfWorkFactory, run: Run, phase: int, clock: FakeClock
) -> None:
    async with factory() as uow:
        stored = await uow.runs.get(run.id)
        assert stored is not None
        stored.request_rewind(phase, now=clock.now())
        await uow.runs.save(stored, owner=None)
        await uow.commit()


async def test_a_rewind_keeps_the_lease_and_the_release_requeues_the_run() -> None:
    factory, lease, clock = setup()
    run = make_run()
    await add(factory, run)
    assert await lease.acquire(run.id, owner="a", ttl=TTL)
    await rewind(factory, run, 1, clock)
    stored = factory.state.runs[run.id]
    assert (stored.status, stored.lease_owner, stored.version) == (RunStatus.REWINDING, "a", 3)

    await lease.release(run.id, owner="a")

    stored = factory.state.runs[run.id]
    assert (stored.status, stored.lease_owner, stored.version) == (RunStatus.QUEUED, None, 4)
    assert stored.rewind_from_phase == 1


async def test_an_expired_rewinding_run_is_recovered() -> None:
    factory, lease, clock = setup()
    run = make_run()
    await add(factory, run)
    await lease.acquire(run.id, owner="a", ttl=TTL)
    await rewind(factory, run, 0, clock)
    assert await lease.recover_expired() == []

    clock.advance(TTL.total_seconds() + 1)

    assert await lease.recover_expired() == [run.id]
    assert factory.state.runs[run.id].status is RunStatus.QUEUED


async def test_a_tenant_with_a_rewinding_run_is_not_claimed_and_counts_ahead() -> None:
    factory, lease, clock = setup()
    ids = SequentialIdGenerator()
    busy = make_run(run_id=ids.new_id())
    behind = make_run(run_id=ids.new_id(), now=clock.now() + timedelta(seconds=1))
    await add(factory, busy)
    await add(factory, behind)
    await lease.acquire(busy.id, owner="a", ttl=TTL)
    await rewind(factory, busy, 0, clock)

    assert await lease.claim(owner="b", limit=5, ttl=TTL) == []
    async with factory() as uow:
        assert await uow.runs.queue_positions([behind.id]) == {behind.id: 1}


def _step(run: Run, ids: SequentialIdGenerator, seq: int, kind: StepKind, phase: str) -> RunStep:
    parts: tuple[str | int, ...] = ("lente",) if kind is StepKind.LENS else ()
    return RunStep.begin_phase_scoped(
        step_id=ids.new_id(),
        run_id=run.id,
        sequence=seq,
        kind=kind,
        phase_key=phase,
        now=run.created_at,
        key_parts=parts,
        participant_key="lente" if parts else None,
    )


async def test_delete_for_phases_cascades_and_lets_the_phase_be_recreated() -> None:
    factory, _, _ = setup()
    ids = SequentialIdGenerator()
    run = make_run()
    await add(factory, run)
    kept = _step(run, ids, 0, StepKind.PHASE, "diagnostico")
    redo = _step(run, ids, 10, StepKind.PHASE, "concorrentes")
    deliverable = _step(run, ids, 99, StepKind.DELIVERABLE, DELIVERABLE_PHASE_KEY)
    artifact = Artifact.create(
        artifact_id=ids.new_id(), run_id=run.id, step_id=redo.id, content={}, now=run.created_at
    )
    gate = HumanRequest.open(
        request_id=ids.new_id(), run_id=run.id, step_id=redo.id, question="?", now=run.created_at
    )
    async with factory() as uow:
        for step in (kept, redo, deliverable):
            await uow.steps.add(step)
        await uow.artifacts.put(artifact)
        await uow.human_requests.add(gate)
        await uow.commit()

    async with factory() as uow:
        keys = ["concorrentes", DELIVERABLE_PHASE_KEY]
        assert await uow.steps.delete_for_phases(run.id, keys) == 2
        assert [s.id for s in await uow.steps.list_for_run(run.id)] == [kept.id]
        # The phase is recreated with the same key and sequence in the same unit of work.
        await uow.steps.add(_step(run, ids, 10, StepKind.PHASE, "concorrentes"))
        await uow.commit()

    assert len(factory.state.steps) == 2  # kept + recreated
    assert redo.id not in factory.state.steps
    assert factory.state.artifacts == {}
    assert factory.state.human_requests == {}


async def test_contexts_list_accepted_in_order_and_expire_the_open_ones() -> None:
    factory, _, clock = setup()
    ids = SequentialIdGenerator()
    run = make_run()
    await add(factory, run)

    def proposed() -> RunContext:
        return RunContext.propose(
            context_id=ids.new_id(),
            run_id=run.id,
            text="x",
            summary="x",
            suggested_phase_key=None,
            reason=None,
            phase_index_at_proposal=0,
            now=clock.now(),
        )

    late, early, ahead, still_open = proposed(), proposed(), proposed(), proposed()
    late.accept_ahead(0, by="u", now=clock.now() + timedelta(minutes=2))
    early.accept_redo(1, by="u", now=clock.now() + timedelta(minutes=1))
    ahead.accept_ahead(3, by="u", now=clock.now() + timedelta(minutes=3))
    async with factory() as uow:
        for context in (late, early, ahead, still_open):
            await uow.contexts.add(context)
        await uow.commit()

    async with factory() as uow:
        assert [c.id for c in await uow.contexts.list_accepted(run.id, up_to_phase=1)] == [
            early.id,
            late.id,
        ]
        assert await uow.contexts.get_for_run(run.id, still_open.id) == still_open
        assert await uow.contexts.expire_open(run.id, now=clock.now()) == 1
        await uow.commit()

    assert factory.state.contexts[still_open.id].status is RunContextStatus.EXPIRED
    async with factory() as uow:
        await uow.runs.delete(run.id)
        await uow.commit()
    assert factory.state.contexts == {}

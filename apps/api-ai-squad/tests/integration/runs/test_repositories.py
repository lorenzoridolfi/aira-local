"""PERS-06 / RUN-03: SQLAlchemy repositories behave like the in-memory fakes.

Same scenarios as ``tests/unit/orchestration/application/test_fakes.py`` (the executable
specification), run against the real ``orch_*`` tables. Lease columns are set here with
plain SQL so the repository tests do not depend on the lease manager.
"""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.human import HumanRequest, HumanRequestStatus
from app.modules.orchestration.domain.run import (
    FailureReason,
    Run,
    RunEngineKind,
    RunStatus,
    Usage,
)
from app.modules.orchestration.domain.step import (
    RunStep,
    StepKind,
    StepStatus,
    phase_idempotency_key,
)
from app.modules.orchestration.infrastructure.persistence.unit_of_work import (
    SqlAlchemyOrchestrationUnitOfWork,
)
from app.shared.application.pagination import PageRequest
from app.shared.domain.errors import (
    ConcurrentModificationError,
    ConflictError,
    LeaseLostError,
    NotFoundError,
    ValidationError,
)
from app.shared.infrastructure.clock import UuidV7Generator
from app.shared.infrastructure.db.unit_of_work import SqlAlchemyUnitOfWorkFactory
from tests.integration.runs.conftest import RunsDatabase
from tests.unit.orchestration.domain.conftest import make_run

type UowFactory = SqlAlchemyUnitOfWorkFactory[SqlAlchemyOrchestrationUnitOfWork]

TENANT = "tenant-a"
NOW = datetime(2026, 10, 5, 12, 0, tzinfo=UTC)
IDS = UuidV7Generator()


def new_run(db: RunsDatabase, **overrides: object) -> Run:
    values: dict[str, object] = {
        "run_id": IDS.new_id(),
        "workflow_id": db.squad_version_id,
        "now": NOW,
    }
    values.update(overrides)
    return make_run(**values)


async def insert(uow_factory: UowFactory, run: Run) -> None:
    async with uow_factory() as uow:
        await uow.runs.add(run)
        await uow.commit()


async def set_lease(
    session_factory: async_sessionmaker[AsyncSession], run_id: UUID, owner: str
) -> None:
    """Simulate a worker holding the lease (what PostgresRunLeaseManager.claim does)."""
    async with session_factory() as session:
        await session.execute(
            text(
                "UPDATE ai_crew.orch_run SET status = 'RUNNING', lease_owner = :owner, "
                "lease_expires_at = now() + interval '2 minutes', version = version + 1 "
                "WHERE id = :id"
            ),
            {"owner": owner, "id": run_id},
        )
        await session.commit()


async def load(uow_factory: UowFactory, run_id: UUID) -> Run:
    async with uow_factory() as uow:
        run = await uow.runs.get(run_id)
    assert run is not None
    return run


# --- unit of work ---------------------------------------------------------------------------


async def test_round_trip_preserves_every_run_field(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(
        runs_database,
        client_request_id="t:req",
        input={"a": [1, {"b": None}]},
        created_by_name="Ana Souza",
    )
    run.limits = run.limits.override(max_cost_usd=Decimal("1.2345"))
    await insert(uow_factory, run)

    loaded = await load(uow_factory, run.id)

    assert loaded == run
    assert loaded.created_by_name == "Ana Souza"
    assert loaded.created_at.tzinfo is not None


async def test_run_without_display_name_round_trips_as_none(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)

    assert (await load(uow_factory, run.id)).created_by_name is None


async def test_engine_round_trips_and_defaults_to_loop_in_the_column(
    uow_factory: UowFactory,
    runs_database: RunsDatabase,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    graph = new_run(runs_database, engine=RunEngineKind.GRAPH)
    loop = new_run(runs_database)
    await insert(uow_factory, graph)
    await insert(uow_factory, loop)

    assert (await load(uow_factory, graph.id)).engine is RunEngineKind.GRAPH
    assert (await load(uow_factory, loop.id)).engine is RunEngineKind.LOOP
    async with session_factory() as session:
        default = await session.execute(
            text(
                "SELECT column_default FROM information_schema.columns WHERE "
                "table_schema = 'ai_crew' AND table_name = 'orch_run' AND column_name = 'engine'"
            )
        )
        assert "'loop'" in str(default.scalar_one())


async def test_leaving_without_commit_discards_writes(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    async with uow_factory() as uow:
        await uow.runs.add(run)
    async with uow_factory() as uow:
        assert await uow.runs.get(run.id) is None


async def test_exception_inside_block_discards_writes(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    with pytest.raises(RuntimeError):
        async with uow_factory() as uow:
            await uow.runs.add(run)
            raise RuntimeError("boom")
    async with uow_factory() as uow:
        assert await uow.runs.get(run.id) is None


async def test_rollback_discards_pending_writes_and_keeps_the_uow_usable(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    discarded, kept = new_run(runs_database), new_run(runs_database)
    async with uow_factory() as uow:
        await uow.runs.add(discarded)
        await uow.rollback()
        await uow.runs.add(kept)
        await uow.commit()
    async with uow_factory() as uow:
        assert await uow.runs.get(discarded.id) is None
        assert await uow.runs.get(kept.id) is not None


# --- optimistic locking and fencing ---------------------------------------------------------


async def test_save_increments_version(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    async with uow_factory() as uow:
        loaded = await uow.runs.get(run.id)
        assert loaded is not None
        await uow.runs.save(loaded, owner=None)
        assert loaded.version == 2
        await uow.runs.save(loaded, owner=None)
        assert loaded.version == 3
        await uow.commit()
    assert (await load(uow_factory, run.id)).version == 3


async def test_saving_a_run_added_in_the_same_uow_keeps_its_version(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    async with uow_factory() as uow:
        await uow.runs.add(run)
        run.cancel(now=NOW)
        await uow.runs.save(run, owner=None)
        await uow.commit()
    stored = await load(uow_factory, run.id)
    assert stored.status is RunStatus.CANCELLED and stored.version == 1


async def test_stale_version_is_rejected_on_save(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    async with uow_factory() as first, uow_factory() as second:
        a = await first.runs.get(run.id)
        b = await second.runs.get(run.id)
        assert a is not None and b is not None
        a.cancel(now=NOW)
        await first.runs.save(a, owner=None)
        await first.commit()
        b.cancel(now=NOW)
        with pytest.raises(ConcurrentModificationError):
            await second.runs.save(b, owner=None)


async def test_save_of_missing_run_is_not_found(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    async with uow_factory() as uow:
        with pytest.raises(NotFoundError):
            await uow.runs.save(new_run(runs_database), owner=None)


async def test_engine_write_by_non_owner_is_fenced(
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    await set_lease(session_factory, run.id, "worker-a")
    async with uow_factory() as uow:
        loaded = await uow.runs.get(run.id)
        assert loaded is not None
        with pytest.raises(LeaseLostError):
            await uow.runs.save(loaded, owner="worker-b")
        await uow.runs.save(loaded, owner="worker-a")
        await uow.commit()


async def test_save_never_writes_lease_columns_while_running(
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    await set_lease(session_factory, run.id, "w")
    loaded = await load(uow_factory, run.id)
    loaded.lease_owner = "someone-else"
    loaded.lease_expires_at = NOW - timedelta(days=1)
    async with uow_factory() as uow:
        await uow.runs.save(loaded, owner="w")
        await uow.commit()
    stored = await load(uow_factory, run.id)
    assert stored.lease_owner == "w"
    assert stored.lease_expires_at is not None and stored.lease_expires_at > NOW


async def test_leaving_running_clears_lease_columns(
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    await set_lease(session_factory, run.id, "w")
    loaded = await load(uow_factory, run.id)
    loaded.fail(FailureReason.LOOP_DETECTED, "same delegation", now=NOW)
    async with uow_factory() as uow:
        await uow.runs.save(loaded, owner="w")
        await uow.commit()
    stored = await load(uow_factory, run.id)
    assert stored.status is RunStatus.FAILED
    assert stored.error is not None and stored.error.reason == "loop_detected"
    assert stored.lease_owner is None and stored.lease_expires_at is None


async def test_duplicate_client_request_id_conflicts_and_uow_stays_usable(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    await insert(uow_factory, new_run(runs_database, client_request_id="req-1"))
    async with uow_factory() as uow:
        with pytest.raises(ConflictError):
            await uow.runs.add(new_run(runs_database, client_request_id="req-1"))
        assert await uow.runs.get_by_client_request_id("req-1") is not None


async def test_runs_are_listed_per_tenant_newest_first_with_cursor(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    mine = [new_run(runs_database) for _ in range(3)]
    for run in [*mine, new_run(runs_database, tenant_id="tenant-b")]:
        await insert(uow_factory, run)
    async with uow_factory() as uow:
        first = await uow.runs.list_for_tenant(tenant_id=TENANT, page=PageRequest(limit=2))
        assert [r.id for r in first.items] == [mine[2].id, mine[1].id]
        assert first.next_cursor is not None
        second = await uow.runs.list_for_tenant(
            tenant_id=TENANT, page=PageRequest(cursor=first.next_cursor, limit=2)
        )
        assert [r.id for r in second.items] == [mine[0].id]
        assert second.next_cursor is None
        completed = await uow.runs.list_for_tenant(
            tenant_id=TENANT, page=PageRequest(), status=RunStatus.COMPLETED
        )
        assert completed.items == ()
        by_key = await uow.runs.list_for_tenant(
            tenant_id=TENANT, page=PageRequest(), workflow_key="other"
        )
        assert by_key.items == ()
        with pytest.raises(ValidationError):
            await uow.runs.list_for_tenant(
                tenant_id=TENANT, page=PageRequest(cursor="eyJpZCI6Im5vIn0")
            )


async def test_queued_ids_are_oldest_first(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    older = new_run(runs_database, now=NOW)
    newer = new_run(runs_database, now=NOW + timedelta(seconds=5))
    for run in (newer, older):
        await insert(uow_factory, run)
    async with uow_factory() as uow:
        assert await uow.runs.list_queued_ids(limit=10) == [older.id, newer.id]
        assert await uow.runs.list_queued_ids(limit=1) == [older.id]


# --- steps, artifacts, human requests --------------------------------------------------------


def new_step(run_id: UUID, sequence: int) -> RunStep:
    return RunStep.begin(
        step_id=IDS.new_id(),
        run_id=run_id,
        sequence=sequence,
        kind=StepKind.ORCHESTRATION,
        workflow_step_key="s1",
        now=NOW,
        prompt_version="orchestrator_system@v1",
    )


async def test_steps_are_unique_by_idempotency_key_and_paginated(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    async with uow_factory() as uow:
        for sequence in range(3):
            await uow.steps.add(new_step(run.id, sequence))
        await uow.commit()
    async with uow_factory() as uow:
        with pytest.raises(ConflictError):
            await uow.steps.add(new_step(run.id, 1))
        found = await uow.steps.get_by_idempotency_key(f"{run.id}:2")
        assert found is not None and found.sequence == 2
        page = await uow.steps.page_for_run(run.id, PageRequest(limit=2))
        assert [s.sequence for s in page.items] == [0, 1]
        rest = await uow.steps.page_for_run(run.id, PageRequest(cursor=page.next_cursor))
        assert [s.sequence for s in rest.items] == [2]
        assert rest.next_cursor is None
        assert [s.sequence for s in await uow.steps.list_for_run(run.id)] == [0, 1, 2]


async def test_finished_steps_and_artifacts_round_trip(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    decision = OrchestratorDecision(
        action=DecisionAction.DELEGATE,
        rationale="precisa de dados",
        participant_key="analista",
        method_key="analise",
        instructions="Analise o mercado",
        dossier_ids=(1, 2),
    )
    orchestration = new_step(run.id, 0)
    usage = Usage(input_tokens=10, output_tokens=5, cached_tokens=2, cost_usd=Decimal("0.0012"))
    orchestration.succeed_orchestration(decision, summary="delegou", usage=usage, now=NOW)
    task = RunStep.begin(
        step_id=IDS.new_id(),
        run_id=run.id,
        sequence=1,
        kind=StepKind.TASK,
        workflow_step_key="s1",
        now=NOW,
        decision=decision,
        participant_key="analista",
        participant_version=3,
        method_key="analise",
    )
    artifact = Artifact.create(
        artifact_id=IDS.new_id(),
        run_id=run.id,
        step_id=task.id,
        content={"result": {"texto": "ok"}, "summary": "s", "citations": ["c1"]},
        now=NOW,
    )
    async with uow_factory() as uow:
        await uow.steps.add(orchestration)
        await uow.steps.add(task)
        await uow.artifacts.put(artifact)
        task.succeed_task(
            summary="feito", citations=("c1", "c2"), artifact_id=artifact.id, usage=usage, now=NOW
        )
        await uow.steps.save(task)
        await uow.commit()
    async with uow_factory() as uow:
        assert await uow.steps.get(orchestration.id) == orchestration
        assert await uow.steps.get(task.id) == task
        assert await uow.artifacts.get(artifact.id) == artifact
        with pytest.raises(ConflictError):
            await uow.artifacts.put(artifact)
        missing = new_step(run.id, 9)
        with pytest.raises(NotFoundError):
            await uow.steps.save(missing)


def graph_step(run_id: UUID, sequence: int, kind: StepKind, phase: str, *parts: str) -> RunStep:
    return RunStep.begin_phase_scoped(
        step_id=IDS.new_id(),
        run_id=run_id,
        sequence=sequence,
        kind=kind,
        phase_key=phase,
        key_parts=parts,
        participant_key=parts[-1] if parts else None,
        participant_version=1 if parts else None,
        prompt_version="lens_system.v1",
        now=NOW,
    )


async def test_phase_scoped_steps_round_trip_and_are_found_by_phase(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database, engine=RunEngineKind.GRAPH)
    await insert(uow_factory, run)
    cfo = graph_step(run.id, 0, StepKind.LENS, "diagnostico", "cfo")
    cmo = graph_step(run.id, 1, StepKind.LENS, "diagnostico", "cmo")
    phase = graph_step(run.id, 2, StepKind.PHASE, "diagnostico")
    turn = graph_step(run.id, 3, StepKind.TURN, "debate", "1", "cfo")
    lens_artifact = Artifact.create(
        artifact_id=IDS.new_id(),
        run_id=run.id,
        step_id=cfo.id,
        content={"text": "margem", "ok": True, "agent_name": "CFO", "role": "finanças"},
        now=NOW,
    )
    usage = Usage(input_tokens=7, output_tokens=3, cost_usd=Decimal("0.0001"))
    async with uow_factory() as uow:
        for step in (cfo, cmo, phase, turn):
            await uow.steps.add(step)
        await uow.artifacts.put(lens_artifact)
        cfo.succeed_with_artifact(summary="CFO", artifact_id=lens_artifact.id, usage=usage, now=NOW)
        await uow.steps.save(cfo)
        cmo.fail("llm_error", "timeout", usage=Usage.zero(), now=NOW)
        await uow.steps.save(cmo)
        await uow.commit()

    async with uow_factory() as uow:
        assert await uow.steps.get(cfo.id) == cfo
        assert await uow.steps.get(cmo.id) == cmo
        assert await uow.steps.get(phase.id) == phase
        assert await uow.steps.get(turn.id) == turn
        lenses = await uow.steps.list_for_phase(
            run.id, workflow_step_key="diagnostico", kind=StepKind.LENS
        )
        assert [(s.participant_key, s.status) for s in lenses] == [
            ("cfo", StepStatus.SUCCEEDED),
            ("cmo", StepStatus.FAILED),
        ]
        whole = await uow.steps.list_for_phase(run.id, workflow_step_key="diagnostico")
        assert [s.kind for s in whole] == [StepKind.LENS, StepKind.LENS, StepKind.PHASE]
        key = phase_idempotency_key(
            run.id, phase_key="debate", kind=StepKind.TURN, parts=(1, "cfo")
        )
        found = await uow.steps.get_by_idempotency_key(key)
        assert found == turn
        with pytest.raises(ConflictError):
            await uow.steps.add(graph_step(run.id, 9, StepKind.LENS, "diagnostico", "cfo"))


async def test_failed_step_keeps_its_error(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    step = new_step(run.id, 0)
    async with uow_factory() as uow:
        await uow.steps.add(step)
        step.retry(now=NOW)
        step.fail("invalid_decision", "bad", usage=Usage.zero(), now=NOW, summary="falhou")
        await uow.steps.save(step)
        await uow.commit()
    async with uow_factory() as uow:
        stored = await uow.steps.get(step.id)
    assert stored == step
    assert stored is not None and stored.status is StepStatus.FAILED and stored.attempts == 2


async def test_open_human_request_lookup(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    step = new_step(run.id, 0)
    request = HumanRequest.open(
        request_id=IDS.new_id(),
        run_id=run.id,
        step_id=step.id,
        question="Qual o orçamento?",
        now=NOW,
    )
    async with uow_factory() as uow:
        await uow.steps.add(step)
        await uow.human_requests.add(request)
        await uow.commit()
    async with uow_factory() as uow:
        assert await uow.human_requests.get_open_for_run(run.id) == request
        request.answer_with("100k", answered_by="u", now=NOW)
        await uow.human_requests.save(request)
        await uow.commit()
    async with uow_factory() as uow:
        assert await uow.human_requests.get_open_for_run(run.id) is None
        listed = await uow.human_requests.list_for_run(run.id)
        assert [r.status for r in listed] == [HumanRequestStatus.ANSWERED]
        assert await uow.human_requests.get(request.id) == request

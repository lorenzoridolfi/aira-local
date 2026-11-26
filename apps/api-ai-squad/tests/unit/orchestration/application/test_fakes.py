"""Behaviour of the in-memory adapters the engine and use case tests rely on."""

import asyncio
from datetime import timedelta
from uuid import UUID

import pytest

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmMessage,
    LlmRequest,
    LlmResponseFormat,
    MessageRole,
)
from app.modules.orchestration.application.ports.outbound.messaging import (
    EventStreamUnavailableError,
    RunEventType,
)
from app.modules.orchestration.application.ports.outbound.prompts import PromptTemplate
from app.modules.orchestration.domain.catalog import DEFAULT_OUTPUT_SCHEMA, Method, Participant
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.run import Run, RunStatus
from app.modules.orchestration.domain.step import RunStep, StepKind, phase_idempotency_key
from app.shared.application.pagination import PageRequest
from app.shared.domain.errors import (
    ConcurrentModificationError,
    ConflictError,
    LeaseLostError,
    NotFoundError,
    ValidationError,
)
from tests.fakes.conformance import FakePorts, build_fake_ports, check_conformance
from tests.fakes.llm import LocalLlmRateLimiter, structured
from tests.fakes.schema_prompts import InMemoryPromptRepository
from tests.unit.orchestration.domain.conftest import make_run

TTL = timedelta(seconds=120)
TENANT = "tenant-a"


@pytest.fixture
def ports() -> FakePorts:
    return build_fake_ports()


def new_run(ports: FakePorts, **overrides: object) -> Run:
    values: dict[str, object] = {"run_id": ports.ids.new_id(), "now": ports.clock.now()}
    values.update(overrides)
    return make_run(**values)


async def insert(ports: FakePorts, run: Run) -> None:
    async with ports.uow_factory() as uow:
        await uow.runs.add(run)
        await uow.commit()


def test_every_fake_binds_to_its_port(ports: FakePorts) -> None:
    assert check_conformance(ports) == 23


# --- unit of work ---------------------------------------------------------------------------


async def test_commit_makes_writes_visible(ports: FakePorts) -> None:
    run = new_run(ports)
    await insert(ports, run)
    async with ports.uow_factory() as uow:
        assert await uow.runs.get(run.id) is not None


async def test_leaving_without_commit_discards_writes(ports: FakePorts) -> None:
    run = new_run(ports)
    async with ports.uow_factory() as uow:
        await uow.runs.add(run)
    async with ports.uow_factory() as uow:
        assert await uow.runs.get(run.id) is None


async def test_exception_inside_block_discards_writes(ports: FakePorts) -> None:
    run = new_run(ports)
    with pytest.raises(RuntimeError):
        async with ports.uow_factory() as uow:
            await uow.runs.add(run)
            raise RuntimeError("boom")
    assert run.id not in ports.uow_factory.state.runs


async def test_rollback_discards_pending_writes(ports: FakePorts) -> None:
    run = new_run(ports)
    async with ports.uow_factory() as uow:
        await uow.runs.add(run)
        await uow.rollback()
        await uow.commit()
    assert run.id not in ports.uow_factory.state.runs


async def test_returned_entities_are_copies(ports: FakePorts) -> None:
    run = new_run(ports)
    await insert(ports, run)
    async with ports.uow_factory() as uow:
        loaded = await uow.runs.get(run.id)
        assert loaded is not None
        loaded.cancel(now=ports.clock.now())
    assert ports.uow_factory.state.runs[run.id].status is RunStatus.QUEUED


# --- optimistic locking and fencing ---------------------------------------------------------


async def test_stale_version_is_rejected_on_save(ports: FakePorts) -> None:
    run = new_run(ports)
    await insert(ports, run)
    async with ports.uow_factory() as first, ports.uow_factory() as second:
        a = await first.runs.get(run.id)
        b = await second.runs.get(run.id)
        assert a is not None and b is not None
        a.cancel(now=ports.clock.now())
        await first.runs.save(a, owner=None)
        await first.commit()
        b.cancel(now=ports.clock.now())
        with pytest.raises(ConcurrentModificationError):
            await second.runs.save(b, owner=None)


async def test_concurrent_change_between_save_and_commit_is_rejected(ports: FakePorts) -> None:
    run = new_run(ports)
    await insert(ports, run)
    async with ports.uow_factory() as uow:
        loaded = await uow.runs.get(run.id)
        assert loaded is not None
        await uow.runs.save(loaded, owner=None)
        await ports.lease.acquire(run.id, owner="other", ttl=TTL)
        with pytest.raises(ConcurrentModificationError):
            await uow.commit()


async def test_save_increments_version(ports: FakePorts) -> None:
    run = new_run(ports)
    await insert(ports, run)
    async with ports.uow_factory() as uow:
        loaded = await uow.runs.get(run.id)
        assert loaded is not None
        await uow.runs.save(loaded, owner=None)
        assert loaded.version == 2
        await uow.commit()
    assert ports.uow_factory.state.runs[run.id].version == 2


async def test_engine_write_by_non_owner_is_fenced(ports: FakePorts) -> None:
    run = new_run(ports)
    await insert(ports, run)
    assert await ports.lease.acquire(run.id, owner="worker-a", ttl=TTL)
    async with ports.uow_factory() as uow:
        loaded = await uow.runs.get(run.id)
        assert loaded is not None
        with pytest.raises(LeaseLostError):
            await uow.runs.save(loaded, owner="worker-b")
        await uow.runs.save(loaded, owner="worker-a")
        await uow.commit()


async def test_save_keeps_lease_columns_renewed_meanwhile(ports: FakePorts) -> None:
    run = new_run(ports)
    await insert(ports, run)
    await ports.lease.acquire(run.id, owner="w", ttl=TTL)
    async with ports.uow_factory() as uow:
        loaded = await uow.runs.get(run.id)
        assert loaded is not None
        ports.clock.advance(60)
        assert await ports.lease.renew(run.id, owner="w", ttl=TTL)
        renewed_until = ports.uow_factory.state.runs[run.id].lease_expires_at
        await uow.runs.save(loaded, owner="w")
        await uow.commit()
    assert ports.uow_factory.state.runs[run.id].lease_expires_at == renewed_until


async def test_leaving_running_clears_lease_columns(ports: FakePorts) -> None:
    run = new_run(ports)
    await insert(ports, run)
    await ports.lease.acquire(run.id, owner="w", ttl=TTL)
    async with ports.uow_factory() as uow:
        loaded = await uow.runs.get(run.id)
        assert loaded is not None
        loaded.complete(now=ports.clock.now())
        await uow.runs.save(loaded, owner="w")
        await uow.commit()
    stored = ports.uow_factory.state.runs[run.id]
    assert stored.status is RunStatus.COMPLETED
    assert stored.lease_owner is None and stored.lease_expires_at is None


async def test_duplicate_client_request_id_conflicts(ports: FakePorts) -> None:
    await insert(ports, new_run(ports, client_request_id="req-1"))
    with pytest.raises(ConflictError):
        await insert(ports, new_run(ports, client_request_id="req-1"))
    async with ports.uow_factory() as uow:
        assert await uow.runs.get_by_client_request_id("req-1") is not None


async def test_runs_are_listed_per_tenant_with_cursor(ports: FakePorts) -> None:
    mine = [new_run(ports) for _ in range(3)]
    for run in [*mine, new_run(ports, tenant_id="tenant-b")]:
        await insert(ports, run)
    async with ports.uow_factory() as uow:
        first = await uow.runs.list_for_tenant(tenant_id=TENANT, page=PageRequest(limit=2))
        assert [r.id for r in first.items] == [mine[2].id, mine[1].id]
        assert first.next_cursor is not None
        second = await uow.runs.list_for_tenant(
            tenant_id=TENANT, page=PageRequest(cursor=first.next_cursor, limit=2)
        )
        assert [r.id for r in second.items] == [mine[0].id]
        assert second.next_cursor is None
        queued = await uow.runs.list_for_tenant(
            tenant_id=TENANT, page=PageRequest(), status=RunStatus.COMPLETED
        )
        assert queued.items == ()


# --- steps, artifacts, human requests --------------------------------------------------------


def new_step(ports: FakePorts, run_id: UUID, sequence: int) -> RunStep:
    return RunStep.begin(
        step_id=ports.ids.new_id(),
        run_id=run_id,
        sequence=sequence,
        kind=StepKind.ORCHESTRATION,
        workflow_step_key="s1",
        now=ports.clock.now(),
    )


async def test_steps_are_unique_by_idempotency_key_and_paginated(ports: FakePorts) -> None:
    run_id = ports.ids.new_id()
    async with ports.uow_factory() as uow:
        for sequence in range(3):
            await uow.steps.add(new_step(ports, run_id, sequence))
        await uow.commit()
    async with ports.uow_factory() as uow:
        with pytest.raises(ConflictError):
            await uow.steps.add(new_step(ports, run_id, 1))
        found = await uow.steps.get_by_idempotency_key(f"{run_id}:2")
        assert found is not None and found.sequence == 2
        page = await uow.steps.page_for_run(run_id, PageRequest(limit=2))
        assert [s.sequence for s in page.items] == [0, 1]
        rest = await uow.steps.page_for_run(run_id, PageRequest(cursor=page.next_cursor))
        assert [s.sequence for s in rest.items] == [2]


def graph_step(
    ports: FakePorts, run_id: UUID, sequence: int, kind: StepKind, phase: str, *parts: str
) -> RunStep:
    return RunStep.begin_phase_scoped(
        step_id=ports.ids.new_id(),
        run_id=run_id,
        sequence=sequence,
        kind=kind,
        phase_key=phase,
        key_parts=parts,
        participant_key=parts[-1] if parts else None,
        now=ports.clock.now(),
    )


async def test_phase_scoped_steps_are_found_by_phase_and_key(ports: FakePorts) -> None:
    run_id = ports.ids.new_id()
    async with ports.uow_factory() as uow:
        await uow.steps.add(graph_step(ports, run_id, 0, StepKind.LENS, "diag", "cfo"))
        await uow.steps.add(graph_step(ports, run_id, 1, StepKind.LENS, "diag", "cmo"))
        await uow.steps.add(graph_step(ports, run_id, 2, StepKind.PHASE, "diag"))
        await uow.steps.add(graph_step(ports, run_id, 3, StepKind.TURN, "debate", "1", "cfo"))
        await uow.commit()
    async with ports.uow_factory() as uow:
        with pytest.raises(ConflictError):
            await uow.steps.add(graph_step(ports, run_id, 9, StepKind.LENS, "diag", "cfo"))
        lenses = await uow.steps.list_for_phase(
            run_id, workflow_step_key="diag", kind=StepKind.LENS
        )
        assert [s.participant_key for s in lenses] == ["cfo", "cmo"]
        whole = await uow.steps.list_for_phase(run_id, workflow_step_key="diag")
        assert [s.sequence for s in whole] == [0, 1, 2]
        key = phase_idempotency_key(
            run_id, phase_key="debate", kind=StepKind.TURN, parts=(1, "cfo")
        )
        found = await uow.steps.get_by_idempotency_key(key)
        assert found is not None and found.kind is StepKind.TURN
        assert await uow.steps.list_for_phase(run_id, workflow_step_key="other") == []


async def test_open_human_request_lookup(ports: FakePorts) -> None:
    run_id = ports.ids.new_id()
    request = HumanRequest.open(
        request_id=ports.ids.new_id(),
        run_id=run_id,
        step_id=ports.ids.new_id(),
        question="Qual o orçamento?",
        now=ports.clock.now(),
    )
    async with ports.uow_factory() as uow:
        await uow.human_requests.add(request)
        await uow.commit()
    async with ports.uow_factory() as uow:
        assert await uow.human_requests.get_open_for_run(run_id) is not None
        request.answer_with("100k", answered_by="u", now=ports.clock.now())
        await uow.human_requests.save(request)
        await uow.commit()
    async with ports.uow_factory() as uow:
        assert await uow.human_requests.get_open_for_run(run_id) is None
        assert len(await uow.human_requests.list_for_run(run_id)) == 1


async def test_queue_positions_count_in_progress_and_older_queued_of_the_tenant(
    ports: FakePorts,
) -> None:
    """FILA-11 (same scenario as tests/integration/runs/test_queue_positions.py)."""
    runs = []
    for tenant in ("tenant-a", "tenant-a", "tenant-a", "tenant-b", "tenant-a"):
        run = new_run(ports, tenant_id=tenant)
        runs.append(run)
        await insert(ports, run)
        ports.clock.advance(1)
    running, first, second, other, finished = runs
    assert await ports.lease.claim(owner="w", limit=5, ttl=TTL) == [running.id, other.id]
    async with ports.uow_factory() as uow:
        stored = await uow.runs.get(finished.id)
        assert stored is not None
        stored.cancel(now=ports.clock.now())
        await uow.runs.save(stored, owner=None)
        await uow.commit()

    async with ports.uow_factory() as uow:
        positions = await uow.runs.queue_positions([r.id for r in runs])

    assert positions == {first.id: 1, second.id: 2}


# --- lease ----------------------------------------------------------------------------------


async def test_claim_takes_oldest_queued_up_to_limit(ports: FakePorts) -> None:
    runs = []
    for i in range(3):
        # One run per tenant: this test is about the limit, not the per-tenant queue.
        run = new_run(ports, tenant_id=f"tenant-{i}")
        runs.append(run)
        await insert(ports, run)
        ports.clock.advance(1)
    claimed = await ports.lease.claim(owner="w", limit=2, ttl=TTL)
    assert claimed == [runs[0].id, runs[1].id]
    assert await ports.lease.claim(owner="w2", limit=5, ttl=TTL) == [runs[2].id]
    assert await ports.lease.claim(owner="w3", limit=5, ttl=TTL) == []


async def test_lease_of_another_owner_cannot_be_taken_or_renewed(ports: FakePorts) -> None:
    run = new_run(ports)
    await insert(ports, run)
    assert await ports.lease.acquire(run.id, owner="a", ttl=TTL)
    assert await ports.lease.acquire(run.id, owner="a", ttl=TTL)
    assert not await ports.lease.acquire(run.id, owner="b", ttl=TTL)
    assert not await ports.lease.renew(run.id, owner="b", ttl=TTL)


async def test_release_of_running_run_requeues_it(ports: FakePorts) -> None:
    run = new_run(ports)
    await insert(ports, run)
    await ports.lease.acquire(run.id, owner="a", ttl=TTL)
    await ports.lease.release(run.id, owner="a")
    stored = ports.uow_factory.state.runs[run.id]
    assert stored.status is RunStatus.QUEUED and stored.lease_owner is None
    assert not await ports.lease.renew(run.id, owner="a", ttl=TTL)


async def test_expired_lease_is_recovered_and_stale_owner_cannot_write(ports: FakePorts) -> None:
    run = new_run(ports)
    await insert(ports, run)
    await ports.lease.acquire(run.id, owner="a", ttl=TTL)
    async with ports.uow_factory() as uow:
        stale = await uow.runs.get(run.id)
    assert stale is not None
    ports.clock.advance(60)
    assert await ports.lease.recover_expired() == []
    ports.clock.advance(61)
    assert await ports.lease.recover_expired() == [run.id]
    assert ports.uow_factory.state.runs[run.id].status is RunStatus.QUEUED
    async with ports.uow_factory() as uow:
        with pytest.raises((ConcurrentModificationError, LeaseLostError)):
            await uow.runs.save(stale, owner="a")


# --- catalog --------------------------------------------------------------------------------


def participant(key: str, method: str, version: int = 1) -> Participant:
    return Participant(
        id=version,
        key=key,
        version=version,
        name=key,
        description="",
        system_prompt="Você é um analista.",
        max_tool_calls=3,
        methods=(
            Method(
                id=version,
                key=method,
                name=method,
                description="",
                instructions="Faça.",
                output_schema=DEFAULT_OUTPUT_SCHEMA,
                uses_dossier=True,
            ),
        ),
    )


async def test_tenant_participant_wins_over_shared(ports: FakePorts) -> None:
    shared = participant("analyst", "a")
    own = participant("analyst", "b", version=2)
    ports.catalog.add(shared, tenant_id=None)
    ports.catalog.add(own, tenant_id=TENANT)
    assert await ports.catalog.get_participant("analyst", tenant_id=TENANT) == own
    assert await ports.catalog.get_participant("analyst", tenant_id="tenant-b") == shared
    listed = await ports.catalog.list_participants(tenant_id=TENANT)
    assert listed == [own]


# --- llm ------------------------------------------------------------------------------------


def llm_request(role: LlmCallRole) -> LlmRequest:
    return LlmRequest(
        call_role=role,
        messages=(LlmMessage(role=MessageRole.USER, content="oi"),),
        response_format=LlmResponseFormat(name="x", schema={"type": "object"}),
    )


async def test_fake_llm_replays_script_per_role(ports: FakePorts) -> None:
    ports.llm.script(LlmCallRole.ORCHESTRATOR, structured({"n": 1}), LlmError("throttled"))
    ports.llm.script(LlmCallRole.PARTICIPANT, lambda req: structured({"echo": len(req.messages)}))
    assert (await ports.llm.complete(llm_request(LlmCallRole.ORCHESTRATOR))).output == {"n": 1}
    assert (await ports.llm.complete(llm_request(LlmCallRole.PARTICIPANT))).output == {"echo": 1}
    with pytest.raises(LlmError):
        await ports.llm.complete(llm_request(LlmCallRole.ORCHESTRATOR))
    with pytest.raises(AssertionError):
        await ports.llm.complete(llm_request(LlmCallRole.ORCHESTRATOR))
    assert len(ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)) == 3


async def test_rate_limiter_caps_concurrency() -> None:
    limiter = LocalLlmRateLimiter(max_concurrency=2)

    async def call() -> None:
        async with limiter.slot():
            await asyncio.sleep(0.01)

    await asyncio.gather(*(call() for _ in range(6)))
    assert limiter.peak == 2


# --- messaging ------------------------------------------------------------------------------


async def test_event_stream_orders_and_resumes(ports: FakePorts) -> None:
    run_id = ports.ids.new_id()
    now = ports.clock.now()
    first = await ports.events.publish(run_id, RunEventType.RUN_STARTED, {}, timestamp=now)
    await ports.events.publish(run_id, RunEventType.STEP_STARTED, {"s": 0}, timestamp=now)
    assert first is not None
    all_events = await ports.events.read(run_id, after_id=None, block_seconds=0)
    assert [e.type for e in all_events] == [RunEventType.RUN_STARTED, RunEventType.STEP_STARTED]
    resumed = await ports.events.read(run_id, after_id=first.id, block_seconds=0)
    assert [e.type for e in resumed] == [RunEventType.STEP_STARTED]


async def test_event_reader_waits_for_new_events(ports: FakePorts) -> None:
    run_id = ports.ids.new_id()

    async def later() -> None:
        await asyncio.sleep(0.01)
        await ports.events.publish(
            run_id, RunEventType.RUN_COMPLETED, {}, timestamp=ports.clock.now()
        )

    task = asyncio.create_task(later())
    events = await ports.events.read(run_id, after_id=None, block_seconds=1)
    await task
    assert [e.type for e in events] == [RunEventType.RUN_COMPLETED]
    assert await ports.events.read(run_id, after_id=events[0].id, block_seconds=0.01) == []


async def test_degraded_event_stream(ports: FakePorts) -> None:
    ports.events.available = False
    run_id = ports.ids.new_id()
    assert (
        await ports.events.publish(
            run_id, RunEventType.RUN_STARTED, {}, timestamp=ports.clock.now()
        )
        is None
    )
    with pytest.raises(EventStreamUnavailableError):
        await ports.events.read(run_id, after_id=None, block_seconds=0)


async def test_work_notifier_wakes_or_times_out(ports: FakePorts) -> None:
    assert not await ports.notifier.wait_for_work(0.01)
    run_id = ports.ids.new_id()
    await ports.notifier.notify(run_id)
    assert await ports.notifier.wait_for_work(0.01)
    ports.notifier.available = False
    await ports.notifier.notify(run_id)
    assert not await ports.notifier.wait_for_work(0.01)
    assert ports.notifier.notified == [run_id]


async def test_idempotency_store(ports: FakePorts) -> None:
    run_id = ports.ids.new_id()
    assert await ports.idempotency.put_if_absent("k", run_id, ttl=timedelta(hours=24))
    assert not await ports.idempotency.put_if_absent("k", ports.ids.new_id(), ttl=TTL)
    assert await ports.idempotency.get("k") == run_id
    ports.idempotency.available = False
    assert await ports.idempotency.get("k") is None


# --- dossiers, schema, prompts --------------------------------------------------------------


async def test_dossier_index_never_crosses_dossiers(ports: FakePorts) -> None:
    ports.dossiers.add_dossier(1, "A", ["receita cresceu 10%", "custos caíram"])
    ports.dossiers.add_dossier(2, "B", ["receita cresceu 10%"])
    ports.dossiers.add_dossier(3, "C", ["receita"], tenant_id="tenant-b")
    chunks = await ports.dossiers.retrieve("receita", dossier_ids=[1], tenant_id=TENANT, top_k=8)
    assert {c.dossier_id for c in chunks} == {1}
    assert chunks[0].content == "receita cresceu 10%"
    assert (
        await ports.dossiers.retrieve("receita", dossier_ids=[3], tenant_id=TENANT, top_k=8) == []
    )
    with pytest.raises(ValidationError):
        await ports.dossiers.retrieve("x", dossier_ids=[], tenant_id=TENANT, top_k=8)
    summaries = await ports.dossiers.get_summaries([1, 2, 3], tenant_id=TENANT)
    assert [s.id for s in summaries] == [1, 2]


def test_schema_validator(ports: FakePorts) -> None:
    schema = {
        "type": "object",
        "properties": {"text": {"type": "string"}, "n": {"type": "integer"}},
        "required": ["text"],
        "additionalProperties": False,
    }
    assert ports.schema_validator.validate({"text": "ok", "n": 1}, schema) == []
    errors = ports.schema_validator.validate({"n": True, "x": 1}, schema)
    assert len(errors) == 3


def test_prompt_repository() -> None:
    template = PromptTemplate(name="orchestrator_system", version=1, text="...")
    repo = InMemoryPromptRepository(template)
    assert repo.get("orchestrator_system").id == "orchestrator_system@v1"
    with pytest.raises(NotFoundError):
        repo.get("missing")

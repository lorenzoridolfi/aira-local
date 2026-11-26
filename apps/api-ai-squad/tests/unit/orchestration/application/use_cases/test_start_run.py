"""StartRun (RUN-01, RUN-02 and the start edge cases of the spec)."""

from dataclasses import replace
from decimal import Decimal

import pytest

from app.modules.orchestration.application.ports.inbound.runs import (
    RunLimitsOverride,
    StartRunCommand,
)
from app.modules.orchestration.application.use_cases.start_run import StartRunUseCase
from app.modules.orchestration.domain.errors import SquadUnavailableError
from app.modules.orchestration.domain.run import RunEngineKind, RunStatus
from app.shared.domain.errors import (
    ForbiddenError,
    NotFoundError,
    PayloadTooLargeError,
    ValidationError,
)
from tests.fakes.conformance import FakePorts

from .conftest import (
    ANALYST,
    DEFAULT_LIMITS,
    MAX_INPUT_BYTES,
    OTHER_TENANT,
    TENANT,
    UseCases,
    make_workflow,
    principal,
    step,
)


def command(**overrides: object) -> StartRunCommand:
    values: dict[str, object] = {
        "workflow_key": "squad-exemplo",
        "dossier_ids": (1, 2),
        "input": {"briefing": "lançar produto"},
    }
    values.update(overrides)
    return StartRunCommand(**values)  # type: ignore[arg-type]


async def stored_runs(ports: FakePorts) -> int:
    return len(ports.uow_factory.state.runs)


async def test_creates_queued_run_and_notifies_after_commit(uc: UseCases) -> None:
    result = await uc.start.execute(command(), principal())

    assert result.status is RunStatus.QUEUED
    assert result.created is True
    run = uc.ports.uow_factory.state.runs[result.run_id]
    assert run.status is RunStatus.QUEUED
    assert run.tenant_id == TENANT
    assert run.created_by == "user-1"
    assert run.created_by_name is None
    assert run.workflow_id == 10
    assert run.workflow_key == "squad-exemplo"
    assert run.workflow_version == 1
    assert run.dossier_ids == (1, 2)
    assert run.input == {"briefing": "lançar produto"}
    assert run.limits == DEFAULT_LIMITS
    assert run.engine is RunEngineKind.LOOP
    assert uc.ports.notifier.notified == [result.run_id]


async def test_run_records_the_display_name_of_the_principal(uc: UseCases) -> None:
    named = replace(principal(), name="Ana Souza")

    result = await uc.start.execute(command(), named)

    run = uc.ports.uow_factory.state.runs[result.run_id]
    assert run.created_by == "user-1"
    assert run.created_by_name == "Ana Souza"


@pytest.mark.parametrize("engine", list(RunEngineKind))
async def test_run_records_the_configured_engine_default(
    uc: UseCases, engine: RunEngineKind
) -> None:
    # D-7/LG-01: the engine comes from RUN_ENGINE_DEFAULT, injected in the constructor.
    ports = uc.ports
    start = StartRunUseCase(
        uow_factory=ports.uow_factory,
        workflows=ports.workflows,
        audience=ports.audience,
        dossiers=ports.dossiers,
        notifier=ports.notifier,
        idempotency=ports.idempotency,
        clock=ports.clock,
        ids=ports.ids,
        default_limits=DEFAULT_LIMITS,
        max_input_bytes=MAX_INPUT_BYTES,
        engine_default=engine,
    )

    result = await start.execute(command(), principal())

    assert ports.uow_factory.state.runs[result.run_id].engine is engine


async def test_notifier_failure_does_not_fail_the_request(uc: UseCases) -> None:
    async def broken(run_id: object) -> None:
        raise RuntimeError("redis down")

    uc.ports.notifier.notify = broken  # type: ignore[method-assign]

    result = await uc.start.execute(command(), principal())

    assert result.run_id in uc.ports.uow_factory.state.runs


async def test_limit_override_is_merged_with_defaults(uc: UseCases) -> None:
    limits = RunLimitsOverride(max_steps=7, max_cost_usd=Decimal("1.50"))

    result = await uc.start.execute(command(limits=limits), principal())

    run = uc.ports.uow_factory.state.runs[result.run_id]
    assert run.limits.max_steps == 7
    assert run.limits.max_cost_usd == Decimal("1.50")
    assert run.limits.max_total_tokens == DEFAULT_LIMITS.max_total_tokens
    assert run.limits.max_repeated_delegations == DEFAULT_LIMITS.max_repeated_delegations


async def test_invalid_limit_override_is_a_validation_error(uc: UseCases) -> None:
    with pytest.raises(ValidationError):
        await uc.start.execute(command(limits=RunLimitsOverride(max_steps=0)), principal())


async def test_unknown_workflow_is_not_found(uc: UseCases) -> None:
    with pytest.raises(NotFoundError):
        await uc.start.execute(command(workflow_key="nao-existe"), principal())


async def test_workflow_of_another_tenant_is_not_found(ports: FakePorts, uc: UseCases) -> None:
    ports.workflows.add(make_workflow(key="squad-do-b", workflow_id=20), tenant_id=OTHER_TENANT)

    with pytest.raises(NotFoundError):
        await uc.start.execute(command(workflow_key="squad-do-b"), principal())


# ── squad audience (AUD-10/AUD-11, D-10) ──────────────────────────────────────


async def test_squad_out_of_the_tenant_audience_is_forbidden(
    ports: FakePorts, uc: UseCases
) -> None:
    ports.audience.set("squad-exemplo", tenant_ids=(OTHER_TENANT,))

    with pytest.raises(SquadUnavailableError) as raised:
        await uc.start.execute(command(), principal())

    assert raised.value.code == "squad_indisponivel_para_o_cliente"
    assert isinstance(raised.value, ForbiddenError)  # → 403
    assert await stored_runs(ports) == 0


async def test_internal_squad_is_forbidden_to_a_customer(ports: FakePorts, uc: UseCases) -> None:
    ports.audience.set("squad-exemplo")  # Interno: no customer, not all_clients

    with pytest.raises(SquadUnavailableError):
        await uc.start.execute(command(), principal())


@pytest.mark.parametrize(
    ("tenant_ids", "all_clients"), [((TENANT,), False), ((), True), ((OTHER_TENANT,), True)]
)
async def test_associated_or_general_squad_runs(
    ports: FakePorts, uc: UseCases, tenant_ids: tuple[str, ...], all_clients: bool
) -> None:
    ports.audience.set("squad-exemplo", tenant_ids=tenant_ids, all_clients=all_clients)

    result = await uc.start.execute(command(), principal())

    assert result.created


async def test_mjv_without_customer_runs_an_internal_squad(ports: FakePorts, uc: UseCases) -> None:
    ports.audience.set("squad-exemplo")
    unscoped = replace(principal(), roles=frozenset({"mjv-admin"}), unscoped=True)

    result = await uc.start.execute(command(), unscoped)

    assert result.created


async def test_missing_squad_is_not_found_before_the_audience(uc: UseCases) -> None:
    with pytest.raises(NotFoundError):
        await uc.start.execute(command(workflow_key="nao-existe"), principal())


async def test_idempotent_replay_does_not_recheck_the_audience(
    ports: FakePorts, uc: UseCases
) -> None:
    first = await uc.start.execute(command(idempotency_key="k-1"), principal())
    ports.audience.set("squad-exemplo")  # the customer lost the squad afterwards (AUD-11)

    again = await uc.start.execute(command(idempotency_key="k-1"), principal())

    assert again.run_id == first.run_id
    assert again.created is False


async def test_step_without_pairs_is_valid_when_another_step_has_one(uc: UseCases) -> None:
    # MAP-1: the default workflow has an orchestrator-only first step.
    result = await uc.start.execute(command(), principal())

    assert result.created


async def test_workflow_without_any_pair_is_rejected(ports: FakePorts, uc: UseCases) -> None:
    ports.workflows.add(
        make_workflow(key="vazio", workflow_id=30, steps=(step(0, "a"), step(1, "b")))
    )

    with pytest.raises(ValidationError, match="no step"):
        await uc.start.execute(command(workflow_key="vazio"), principal())
    assert await stored_runs(ports) == 0


async def test_unknown_dossier_is_a_validation_error(uc: UseCases) -> None:
    with pytest.raises(ValidationError, match="99"):
        await uc.start.execute(command(dossier_ids=(1, 99)), principal())


async def test_dossier_of_another_tenant_is_a_validation_error(uc: UseCases) -> None:
    with pytest.raises(ValidationError, match="3"):
        await uc.start.execute(command(dossier_ids=(3,)), principal())


async def test_dossier_still_ingesting_is_a_validation_error(
    ports: FakePorts, uc: UseCases
) -> None:
    ports.dossiers.add_dossier(4, "Em ingestão", ["x"], ready=False)

    with pytest.raises(ValidationError, match="not ready"):
        await uc.start.execute(command(dossier_ids=(4,)), principal())


async def test_duplicated_dossier_ids_are_rejected(uc: UseCases) -> None:
    with pytest.raises(ValidationError):
        await uc.start.execute(command(dossier_ids=(1, 1)), principal())


async def test_run_without_dossiers_is_allowed(uc: UseCases) -> None:
    result = await uc.start.execute(command(dossier_ids=()), principal())

    assert uc.ports.uow_factory.state.runs[result.run_id].dossier_ids == ()


async def test_input_above_limit_is_payload_too_large(ports: FakePorts, uc: UseCases) -> None:
    with pytest.raises(PayloadTooLargeError):
        await uc.start.execute(command(input={"text": "x" * 2000}), principal())
    assert await stored_runs(ports) == 0


async def test_requires_write_scope(uc: UseCases) -> None:
    with pytest.raises(ForbiddenError):
        await uc.start.execute(command(), principal(scopes=frozenset({"runs:read"})))


# --- idempotency (RUN-02) -----------------------------------------------------------------


async def test_same_idempotency_key_returns_same_run(uc: UseCases) -> None:
    first = await uc.start.execute(command(idempotency_key="k-1"), principal())
    second = await uc.start.execute(command(idempotency_key="k-1"), principal())

    assert second.run_id == first.run_id
    assert second.created is False
    assert len(uc.ports.uow_factory.state.runs) == 1
    assert uc.ports.notifier.notified == [first.run_id]


async def test_idempotency_without_redis_falls_back_to_postgres(uc: UseCases) -> None:
    uc.ports.idempotency.available = False

    first = await uc.start.execute(command(idempotency_key="k-1"), principal())
    second = await uc.start.execute(command(idempotency_key="k-1"), principal())

    assert second.run_id == first.run_id
    assert second.created is False
    assert len(uc.ports.uow_factory.state.runs) == 1


async def test_idempotency_store_raising_falls_back_to_postgres(uc: UseCases) -> None:
    async def boom(*args: object, **kwargs: object) -> None:
        raise RuntimeError("redis down")

    uc.ports.idempotency.get = boom  # type: ignore[method-assign]
    uc.ports.idempotency.put_if_absent = boom  # type: ignore[method-assign,assignment]

    first = await uc.start.execute(command(idempotency_key="k-1"), principal())
    second = await uc.start.execute(command(idempotency_key="k-1"), principal())

    assert second.run_id == first.run_id


async def test_idempotency_key_is_scoped_by_tenant(ports: FakePorts, uc: UseCases) -> None:
    ports.workflows.add(make_workflow(key="squad-exemplo", workflow_id=11), tenant_id=OTHER_TENANT)

    mine = await uc.start.execute(command(idempotency_key="k-1"), principal())
    theirs = await uc.start.execute(
        command(idempotency_key="k-1", dossier_ids=()), principal(tenant_id=OTHER_TENANT)
    )

    assert theirs.run_id != mine.run_id
    assert theirs.created is True


async def test_idempotency_key_stale_in_redis_for_missing_run_creates_new(
    uc: UseCases,
) -> None:
    uc.ports.idempotency.entries[f"{TENANT}:k-9"] = uc.ports.ids.new_id()

    result = await uc.start.execute(command(idempotency_key="k-9"), principal())

    assert result.created is True
    assert result.run_id in uc.ports.uow_factory.state.runs


async def test_without_idempotency_key_every_call_creates_a_run(uc: UseCases) -> None:
    first = await uc.start.execute(command(), principal())
    second = await uc.start.execute(command(), principal())

    assert first.run_id != second.run_id
    assert uc.ports.uow_factory.state.runs[first.run_id].client_request_id is None


async def test_blank_idempotency_key_is_rejected(uc: UseCases) -> None:
    with pytest.raises(ValidationError):
        await uc.start.execute(command(idempotency_key="  "), principal())


async def test_uses_the_tenants_own_workflow_over_the_shared_one(
    ports: FakePorts, uc: UseCases
) -> None:
    ports.workflows.add(
        make_workflow(workflow_id=99, steps=(step(0, "x", ANALYST),)), tenant_id=TENANT
    )

    result = await uc.start.execute(command(), principal())

    assert uc.ports.uow_factory.state.runs[result.run_id].workflow_id == 99

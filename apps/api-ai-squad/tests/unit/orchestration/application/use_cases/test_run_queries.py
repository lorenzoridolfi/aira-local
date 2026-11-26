"""GetRun, ListRuns, ListRunSteps and GetArtifact (RUN-03, RUN-06)."""

from datetime import timedelta

import pytest

from app.modules.orchestration.application.ports.inbound.runs import (
    ListRunsQuery,
    StartRunCommand,
)
from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.run import Run, RunStatus
from app.modules.orchestration.domain.step import RunStep, StepKind
from app.shared.application.pagination import PageRequest
from app.shared.domain.errors import ForbiddenError, NotFoundError
from app.shared.domain.ids import EntityId

from .conftest import OTHER_TENANT, UseCases, principal


async def start(uc: UseCases, *, workflow_key: str = "squad-exemplo") -> EntityId:
    result = await uc.start.execute(
        StartRunCommand(workflow_key=workflow_key, dossier_ids=(1,), input={"a": 1}),
        principal(),
    )
    return result.run_id


async def add_step(uc: UseCases, run_id: EntityId, sequence: int) -> RunStep:
    step = RunStep.begin(
        step_id=uc.ports.ids.new_id(),
        run_id=run_id,
        sequence=sequence,
        kind=StepKind.ORCHESTRATION,
        workflow_step_key="abertura",
        now=uc.ports.clock.now(),
    )
    async with uc.ports.uow_factory() as uow:
        await uow.steps.add(step)
        await uow.commit()
    return step


async def add_artifact(uc: UseCases, run_id: EntityId, step_id: EntityId) -> Artifact:
    artifact = Artifact.create(
        artifact_id=uc.ports.ids.new_id(),
        run_id=run_id,
        step_id=step_id,
        content={"result": "ok"},
        now=uc.ports.clock.now(),
    )
    async with uc.ports.uow_factory() as uow:
        await uow.artifacts.put(artifact)
        await uow.commit()
    return artifact


def stored(uc: UseCases, run_id: EntityId) -> Run:
    return uc.ports.uow_factory.state.runs[run_id]


# --- GetRun ---------------------------------------------------------------------------------


async def test_get_run_returns_state_and_current_step(uc: UseCases) -> None:
    run_id = await start(uc)

    view = await uc.get.execute(run_id, principal())

    assert view.run.id == run_id
    assert view.run.status is RunStatus.QUEUED
    assert view.current_step_key == "abertura"
    assert view.open_human_request is None


async def test_get_run_reports_open_human_request(uc: UseCases) -> None:
    run_id = await start(uc)
    step = await add_step(uc, run_id, 0)
    request = HumanRequest.open(
        request_id=uc.ports.ids.new_id(),
        run_id=run_id,
        step_id=step.id,
        question="Qual o público?",
        now=uc.ports.clock.now(),
    )
    async with uc.ports.uow_factory() as uow:
        await uow.human_requests.add(request)
        await uow.commit()

    view = await uc.get.execute(run_id, principal())

    assert view.open_human_request is not None
    assert view.open_human_request.id == request.id


async def test_get_completed_run_has_no_current_step(uc: UseCases) -> None:
    run_id = await start(uc)
    await uc.ports.lease.claim(owner="w", limit=1, ttl=timedelta(seconds=60))
    async with uc.ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)
        assert run is not None
        now = uc.ports.clock.now()
        run.advance_step(total_steps=2, now=now)
        run.advance_step(total_steps=2, now=now)
        await uow.runs.save(run, owner="w")
        await uow.commit()

    view = await uc.get.execute(run_id, principal())

    assert view.run.status is RunStatus.COMPLETED
    assert view.current_step_key is None


async def test_get_run_of_another_tenant_is_not_found(uc: UseCases) -> None:
    run_id = await start(uc)

    with pytest.raises(NotFoundError):
        await uc.get.execute(run_id, principal(tenant_id=OTHER_TENANT))


async def test_get_unknown_run_is_not_found(uc: UseCases) -> None:
    with pytest.raises(NotFoundError):
        await uc.get.execute(uc.ports.ids.new_id(), principal())


async def test_get_run_requires_read_scope(uc: UseCases) -> None:
    run_id = await start(uc)

    with pytest.raises(ForbiddenError):
        await uc.get.execute(run_id, principal(scopes=frozenset({"runs:write"})))


# --- ListRuns -------------------------------------------------------------------------------


async def test_list_runs_only_shows_the_callers_tenant(uc: UseCases) -> None:
    mine = await start(uc)

    page = await uc.list_runs.execute(ListRunsQuery(), principal())
    theirs = await uc.list_runs.execute(ListRunsQuery(), principal(tenant_id=OTHER_TENANT))

    assert [run.id for run in page.items] == [mine]
    assert theirs.items == ()


async def test_list_runs_filters_and_paginates(uc: UseCases) -> None:
    ids = [await start(uc) for _ in range(3)]
    cancelled = await uc.cancel.execute(ids[0], principal())

    first = await uc.list_runs.execute(ListRunsQuery(page=PageRequest(limit=2)), principal())
    second = await uc.list_runs.execute(
        ListRunsQuery(page=PageRequest(cursor=first.next_cursor, limit=2)), principal()
    )
    only_cancelled = await uc.list_runs.execute(
        ListRunsQuery(status=RunStatus.CANCELLED), principal()
    )
    other_workflow = await uc.list_runs.execute(ListRunsQuery(workflow_key="outro"), principal())

    assert len(first.items) == 2
    assert first.next_cursor is not None
    assert {r.id for r in first.items} | {r.id for r in second.items} == set(ids)
    assert [r.id for r in only_cancelled.items] == [cancelled.id]
    assert other_workflow.items == ()


# --- ListRunSteps / GetArtifact -------------------------------------------------------------


async def test_list_steps_in_sequence_order(uc: UseCases) -> None:
    run_id = await start(uc)
    await add_step(uc, run_id, 1)
    await add_step(uc, run_id, 0)

    page = await uc.list_steps.execute(run_id, PageRequest(), principal())

    assert [s.sequence for s in page.items] == [0, 1]


async def test_list_steps_of_another_tenant_is_not_found(uc: UseCases) -> None:
    run_id = await start(uc)

    with pytest.raises(NotFoundError):
        await uc.list_steps.execute(run_id, PageRequest(), principal(tenant_id=OTHER_TENANT))


async def test_get_artifact_of_the_run(uc: UseCases) -> None:
    run_id = await start(uc)
    step = await add_step(uc, run_id, 0)
    artifact = await add_artifact(uc, run_id, step.id)

    found = await uc.get_artifact.execute(run_id, artifact.id, principal())

    assert found.content == {"result": "ok"}


async def test_artifact_of_another_run_is_not_found(uc: UseCases) -> None:
    run_a = await start(uc)
    run_b = await start(uc)
    step = await add_step(uc, run_b, 0)
    artifact = await add_artifact(uc, run_b, step.id)

    with pytest.raises(NotFoundError):
        await uc.get_artifact.execute(run_a, artifact.id, principal())


async def test_artifact_of_another_tenant_is_not_found(uc: UseCases) -> None:
    run_id = await start(uc)
    step = await add_step(uc, run_id, 0)
    artifact = await add_artifact(uc, run_id, step.id)

    with pytest.raises(NotFoundError):
        await uc.get_artifact.execute(run_id, artifact.id, principal(tenant_id=OTHER_TENANT))


async def test_unknown_artifact_is_not_found(uc: UseCases) -> None:
    run_id = await start(uc)

    with pytest.raises(NotFoundError):
        await uc.get_artifact.execute(run_id, uc.ports.ids.new_id(), principal())

"""Session stream and detail of ``graph`` runs read from the PHASE artifacts (LG-50..52), the
DELIVERABLE artifact and the ``__deliverable__`` plan tail (wave 2, ST-01, ST-02).

The graph engine does not exist yet in these tests: the PHASE steps and artifacts it writes
are seeded straight into the fake unit of work.
"""

import json
from datetime import timedelta
from typing import Any, cast

import pytest

from app.modules.orchestration.application.ports.inbound.runs import StartRunCommand
from app.modules.orchestration.application.use_cases.phase_versions import (
    ListPhaseVersionsUseCase,
)
from app.modules.orchestration.application.use_cases.session_stream import (
    GetSessionDetailUseCase,
    SessionStreamUseCase,
)
from app.modules.orchestration.application.use_cases.start_run import StartRunUseCase
from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.run import RunEngineKind, Usage
from app.modules.orchestration.domain.session_stream import Frame, StreamGrant
from app.modules.orchestration.domain.step import DELIVERABLE_PHASE_KEY, RunStep, StepKind
from app.shared.domain.errors import NotFoundError
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts
from tests.fakes.deliverable_catalog import InMemoryDeliverableCatalog
from tests.fakes.stream_tickets import InMemoryStreamTicketStore

from .conftest import (
    DEFAULT_LIMITS,
    MAX_INPUT_BYTES,
    TENANT,
    principal,
)

OWNER = "host:1:graph"
FRAME = PhaseArtifactContent(text="Pergunta afiada.", primitive="frame-challenge")
SYNTHESIS = PhaseArtifactContent(
    text="# Decisão\n\nVá.",
    primitive="synthesis",
    contributors=("Sintetizador",),
    contributors_ok=1,
    contributors_total=1,
)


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


async def start_graph_run(ports: FakePorts) -> EntityId:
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
        engine_default=RunEngineKind.GRAPH,
    )
    command = StartRunCommand(workflow_key="squad-exemplo", dossier_ids=(), input={"x": "y"})
    run_id = (await start.execute(command, principal())).run_id
    async with ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)
        assert run is not None and run.engine is RunEngineKind.GRAPH
        now = ports.clock.now()
        run.start(owner=OWNER, lease_expires_at=now + timedelta(minutes=1), now=now)
        await uow.runs.save(run, owner=None)
        await uow.commit()
    return run_id


async def close_phase(
    ports: FakePorts, run_id: EntityId, phase_key: str, sequence: int, content: JsonObject
) -> None:
    """What the graph engine's ``close_phase`` writes: the PHASE step, its artifact and the
    run moved past the phase."""
    now = ports.clock.now()
    step = RunStep.begin_phase_scoped(
        step_id=ports.ids.new_id(),
        run_id=run_id,
        sequence=sequence,
        kind=StepKind.PHASE,
        phase_key=phase_key,
        now=now,
    )
    artifact = Artifact.create(
        artifact_id=ports.ids.new_id(), run_id=run_id, step_id=step.id, content=content, now=now
    )
    async with ports.uow_factory() as uow:
        await uow.steps.add(step)
        await uow.artifacts.put(artifact)
        step.succeed_with_artifact(
            summary=phase_key, artifact_id=artifact.id, usage=Usage.zero(), now=now
        )
        await uow.steps.save(step)
        run = await uow.runs.get(run_id)
        assert run is not None
        run.advance_step(total_steps=2, now=now)
        await uow.runs.save(run, owner=None)
        await uow.commit()


async def all_frames(stream: SessionStreamUseCase, run_id: EntityId) -> list[Frame]:
    return [frame async for frame in stream.frames(StreamGrant(run_id, TENANT))]


async def test_completed_graph_run_streams_phase_artifacts_and_the_synthesis(
    ports: FakePorts, stream: SessionStreamUseCase, detail: GetSessionDetailUseCase
) -> None:
    run_id = await start_graph_run(ports)
    await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())
    await close_phase(ports, run_id, "analise", 1, SYNTHESIS.to_json() | {"model": "gpt-x"})

    frames = await all_frames(stream, run_id)

    phases = [f.data for f in frames if f.event == "phase"]
    assert phases == [
        {"phase_id": "abertura", "name": "abertura", "version": 1, **FRAME.to_json()},
        {"phase_id": "analise", "name": "analise", "version": 1, **SYNTHESIS.to_json()},
    ]
    assert frames[-1] == Frame(
        "ended", {"status": "done", "readout": "# Decisão\n\nVá.", "readout_format": "markdown"}
    )
    assert "gpt-x" not in json.dumps([f.data for f in frames])

    session = await detail.execute(run_id, principal())
    assert session.readout == "# Decisão\n\nVá."
    assert session.readout_format == "markdown"
    assert [p.text for p in session.phases] == ["Pergunta afiada.", "# Decisão\n\nVá."]


async def test_unreadable_phase_artifact_shows_the_phase_empty_and_degraded(
    ports: FakePorts, stream: SessionStreamUseCase
) -> None:
    run_id = await start_graph_run(ports)
    await close_phase(ports, run_id, "abertura", 0, {"result": "formato do loop"})
    async with ports.uow_factory() as uow:  # stop the run so the stream ends
        run = await uow.runs.get(run_id)
        assert run is not None
        run.cancel(now=ports.clock.now())
        await uow.runs.save(run, owner=None)
        await uow.commit()

    frames = await all_frames(stream, run_id)

    (phase,) = [f.data for f in frames if f.event == "phase"]
    assert phase["text"] == "" and phase["phase_ok"] is False
    assert frames[-1] == Frame("ended", {"status": "interrupted"})


# ── versão da fase refeita (spec versao-da-fase-refeita, VER-02/VER-03) ──────


async def _archive(ports: FakePorts, run_id: EntityId, phase_key: str, text: str) -> None:
    """What the rewind keeps (VER-01), seeded straight into the fake."""
    now = ports.clock.now()
    async with ports.uow_factory() as uow:
        await uow.phase_versions.archive(
            run_id,
            phase_key,
            PhaseArtifactContent(text=text, primitive="frame-challenge").to_json(),
            created_at=now - timedelta(minutes=5),
            superseded_at=now,
        )
        await uow.commit()


async def test_the_detail_numbers_a_redone_phase_after_its_superseded_versions(
    ports: FakePorts, detail: GetSessionDetailUseCase
) -> None:
    run_id = await start_graph_run(ports)
    await _archive(ports, run_id, "abertura", "Pergunta v1.")
    await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())

    session = await detail.execute(run_id, principal())

    assert [(p.phase_id, p.version) for p in session.phases] == [("abertura", 2)]


async def test_phase_versions_list_the_current_then_the_superseded(ports: FakePorts) -> None:
    run_id = await start_graph_run(ports)
    await _archive(ports, run_id, "abertura", "Pergunta v1.")
    await _archive(ports, run_id, "abertura", "Pergunta v2.")
    await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())
    use_case = ListPhaseVersionsUseCase(uow_factory=ports.uow_factory)

    versions = await use_case.execute(run_id, "abertura", principal())

    assert [(v.version, v.text, v.superseded_at is None) for v in versions] == [
        (3, "Pergunta afiada.", True),
        (2, "Pergunta v2.", False),
        (1, "Pergunta v1.", False),
    ]
    assert await use_case.execute(run_id, "analise", principal()) == []


async def test_phase_versions_of_another_tenant_are_not_found(ports: FakePorts) -> None:
    run_id = await start_graph_run(ports)
    use_case = ListPhaseVersionsUseCase(uow_factory=ports.uow_factory)

    with pytest.raises(NotFoundError):
        await use_case.execute(run_id, "abertura", principal(tenant_id="outro-cliente"))


# ── wave 2: DELIVERABLE artifact (ST-01) and the plan tail (ST-02) ───────────

DELIVERABLE = DeliverableArtifactContent(
    html="<html>Crédito PME</html>",
    data={"meta": {"recipe": "opportunity-committee"}, "titulo": "Crédito PME"},
    degraded=False,
    panel_ok=2,
    panel_total=2,
)
READOUT_PATH = "readouts/readout-teste.html"


def template_catalog(workflow_id: int | None) -> InMemoryDeliverableCatalog:
    catalog = InMemoryDeliverableCatalog()
    catalog.add_artifact(READOUT_PATH, "<html>{{ titulo }}</html>", category="readout")
    if workflow_id is not None:
        catalog.add_squad(workflow_id, readout_path=READOUT_PATH, recipe="opportunity-committee")
    return catalog


async def workflow_id_of(ports: FakePorts, run_id: EntityId) -> int:
    async with ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)
    assert run is not None
    return run.workflow_id


async def store_deliverable(
    ports: FakePorts, run_id: EntityId, content: JsonObject, *, complete: bool = True
) -> None:
    """What the ``deliverable`` node then ``finish`` write: the DELIVERABLE step and its
    artifact, then the run completed."""
    now = ports.clock.now()
    step = RunStep.begin_phase_scoped(
        step_id=ports.ids.new_id(),
        run_id=run_id,
        sequence=20_000,
        kind=StepKind.DELIVERABLE,
        phase_key=DELIVERABLE_PHASE_KEY,
        now=now,
    )
    artifact = Artifact.create(
        artifact_id=ports.ids.new_id(), run_id=run_id, step_id=step.id, content=content, now=now
    )
    async with ports.uow_factory() as uow:
        await uow.steps.add(step)
        await uow.artifacts.put(artifact)
        step.succeed_with_artifact(
            summary="entregável", artifact_id=artifact.id, usage=Usage.zero(), now=now
        )
        await uow.steps.save(step)
        run = await uow.runs.get(run_id)
        assert run is not None
        if complete:
            run.complete(now=now)
        await uow.runs.save(run, owner=None)
        await uow.commit()


async def close_phases_leaving_the_run_running(ports: FakePorts, run_id: EntityId) -> None:
    """Both phases closed the W6 way: the run stays RUNNING at index == len(phases)."""
    for sequence, (key, content) in enumerate((("abertura", FRAME), ("analise", SYNTHESIS))):
        now = ports.clock.now()
        step = RunStep.begin_phase_scoped(
            step_id=ports.ids.new_id(),
            run_id=run_id,
            sequence=sequence,
            kind=StepKind.PHASE,
            phase_key=key,
            now=now,
        )
        artifact = Artifact.create(
            artifact_id=ports.ids.new_id(),
            run_id=run_id,
            step_id=step.id,
            content=content.to_json(),
            now=now,
        )
        async with ports.uow_factory() as uow:
            await uow.steps.add(step)
            await uow.artifacts.put(artifact)
            step.succeed_with_artifact(
                summary=key, artifact_id=artifact.id, usage=Usage.zero(), now=now
            )
            await uow.steps.save(step)
            run = await uow.runs.get(run_id)
            assert run is not None
            run.advance_step(total_steps=3, now=now)
            await uow.runs.save(run, owner=None)
            await uow.commit()


def plan_of(frames: list[Frame]) -> dict[str, Any]:
    (plan,) = [f.data for f in frames if f.event == "plan"]
    return cast(dict[str, Any], plan)


def stream_with(ports: FakePorts, catalog: InMemoryDeliverableCatalog) -> SessionStreamUseCase:
    return SessionStreamUseCase(
        uow_factory=ports.uow_factory,
        workflows=ports.workflows,
        events=ports.events,
        tickets=InMemoryStreamTicketStore(),
        deliverables=catalog,
        block_seconds=0.01,
        poll_seconds=0.01,
    )


def detail_with(ports: FakePorts, catalog: InMemoryDeliverableCatalog) -> GetSessionDetailUseCase:
    return GetSessionDetailUseCase(
        uow_factory=ports.uow_factory, workflows=ports.workflows, deliverables=catalog
    )


async def test_a_rendered_deliverable_ends_the_stream_in_html_and_fills_the_detail(
    ports: FakePorts,
) -> None:
    run_id = await start_graph_run(ports)
    catalog = template_catalog(await workflow_id_of(ports, run_id))
    await close_phases_leaving_the_run_running(ports, run_id)
    await store_deliverable(ports, run_id, DELIVERABLE.to_json())

    frames = await all_frames(stream_with(ports, catalog), run_id)

    plan = plan_of(frames)
    assert plan["total"] == 3
    assert plan["phases"][-1] == {
        "phase_id": "__deliverable__",
        "name": "Entregável",
        "index": 3,
        "status": "done",
    }
    assert [f.data["phase_id"] for f in frames if f.event == "phase"] == ["abertura", "analise"]
    assert frames[-1] == Frame(
        "ended",
        {
            "status": "done",
            "readout": "<html>Crédito PME</html>",
            "readout_format": "html",
            "degraded": False,
            "panel_ok": 2,
            "panel_total": 2,
            "data": {"meta": {"recipe": "opportunity-committee"}, "titulo": "Crédito PME"},
        },
    )
    assert catalog.loads == []  # the DELIVERABLE step settles the tail

    session = await detail_with(ports, catalog).execute(run_id, principal())
    assert session.readout == "<html>Crédito PME</html>"
    assert session.readout_format == "html"
    assert session.deliverable == DELIVERABLE
    assert [p.phase_id for p in session.phases] == ["abertura", "analise"]


async def test_the_tail_is_announced_from_the_template_before_the_deliverable_exists(
    ports: FakePorts,
) -> None:
    run_id = await start_graph_run(ports)
    workflow_id = await workflow_id_of(ports, run_id)
    catalog = template_catalog(workflow_id)
    await close_phases_leaving_the_run_running(ports, run_id)
    async with ports.uow_factory() as uow:  # cancelled while the deliverable was built
        run = await uow.runs.get(run_id)
        assert run is not None
        run.cancel(now=ports.clock.now())
        await uow.runs.save(run, owner=None)
        await uow.commit()

    frames = await all_frames(stream_with(ports, catalog), run_id)

    plan = plan_of(frames)
    assert [p["status"] for p in plan["phases"]] == ["done", "done", "pending"]
    assert plan["phases"][-1]["phase_id"] == "__deliverable__"
    assert frames[-1] == Frame("ended", {"status": "interrupted"})
    assert catalog.loads == [workflow_id]


async def test_without_a_template_the_run_ends_in_markdown_without_a_tail(
    ports: FakePorts,
) -> None:
    run_id = await start_graph_run(ports)
    catalog = template_catalog(None)
    await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())
    await close_phase(ports, run_id, "analise", 1, SYNTHESIS.to_json())

    frames = await all_frames(stream_with(ports, catalog), run_id)

    plan = plan_of(frames)
    assert [p["phase_id"] for p in plan["phases"]] == ["abertura", "analise"]
    assert frames[-1] == Frame(
        "ended", {"status": "done", "readout": "# Decisão\n\nVá.", "readout_format": "markdown"}
    )
    session = await detail_with(ports, catalog).execute(run_id, principal())
    assert session.deliverable is None and session.readout_format == "markdown"


async def test_an_unreadable_deliverable_artifact_is_ignored(
    ports: FakePorts, detail: GetSessionDetailUseCase
) -> None:
    run_id = await start_graph_run(ports)
    await close_phases_leaving_the_run_running(ports, run_id)
    await store_deliverable(ports, run_id, {"html": 3, "degraded": "talvez"})

    session = await detail.execute(run_id, principal())

    assert session.readout == "# Decisão\n\nVá."
    assert session.readout_format == "markdown"
    assert session.deliverable is None

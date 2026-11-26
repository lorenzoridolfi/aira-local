"""Session stream of ``graph`` runs: PHASE artifacts and the synthesis readout (LG-50..52), the
template deliverable and the ``__deliverable__`` tail of the plan (wave 2, ST-01, ST-02)."""

import json
from collections.abc import Callable
from datetime import timedelta

import pytest

from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.run import FailureReason, Run, RunEngineKind
from app.modules.orchestration.domain.session_stream import (
    Frame,
    FrameTracker,
    SessionPhase,
    TaskOutput,
    build_detail,
    build_snapshot,
    deliverable_data,
    synthesis_readout,
)
from app.modules.orchestration.domain.workflow import Workflow, WorkflowStep
from app.shared.domain.errors import ValidationError

from .conftest import OWNER, T0, make_run


def wf_step(ordinal: int, key: str, name: str) -> WorkflowStep:
    return WorkflowStep(
        ordinal=ordinal,
        key=key,
        goal=f"goal {key}",
        allowed_methods=frozenset(),
        completion_criteria="ok",
        max_delegations=3,
        name=name,
    )


WORKFLOW = Workflow(
    id=10,
    key="squad-exemplo",
    version=1,
    name="Comitê",
    steps=(
        wf_step(0, "enquadrar", "Enquadrar"),
        wf_step(1, "diagnostico", "Diagnóstico"),
        wf_step(2, "readout", "Readout"),
    ),
    is_active=True,
)

FRAME = PhaseArtifactContent(text="Pergunta afiada.", primitive="frame-challenge")
DIAGNOSIS = PhaseArtifactContent(
    text="### CFO\nmargem\n\n### CMO\nmarca",
    primitive="lens",
    contributors=("CFO", "CMO", "COO"),
    contributors_ok=2,
    contributors_total=3,
    phase_ok=True,
)
SYNTHESIS = PhaseArtifactContent(text="# Decisão\n\nVá.", primitive="synthesis")
ARTIFACTS = {"enquadrar": FRAME, "diagnostico": DIAGNOSIS, "readout": SYNTHESIS}


def graph_run(at_step: int = 0) -> Run:
    run = make_run(engine=RunEngineKind.GRAPH)
    run.start(owner=OWNER, lease_expires_at=T0 + timedelta(minutes=5), now=T0)
    for _ in range(at_step):
        run.advance_step(total_steps=len(WORKFLOW.steps), now=T0)
    return run


def phase_frames(frames: list[Frame]) -> list[Frame]:
    return [f for f in frames if f.event == "phase"]


# ── PhaseArtifactContent ─────────────────────────────────────────────────────


def test_phase_artifact_content_round_trips_through_json() -> None:
    assert DIAGNOSIS.to_json() == {
        "text": "### CFO\nmargem\n\n### CMO\nmarca",
        "primitive": "lens",
        "contributors": ["CFO", "CMO", "COO"],
        "contributors_ok": 2,
        "contributors_total": 3,
        "phase_ok": True,
    }
    assert PhaseArtifactContent.from_json(DIAGNOSIS.to_json()) == DIAGNOSIS
    assert json.loads(json.dumps(SYNTHESIS.to_json())) == SYNTHESIS.to_json()


def test_phase_artifact_content_drops_unknown_keys() -> None:
    content = DIAGNOSIS.to_json() | {"model": "gpt-x", "usage": {"input_tokens": 9}}
    assert PhaseArtifactContent.from_json(content) == DIAGNOSIS


@pytest.mark.parametrize(
    "broken",
    [
        {"text": 1},
        {"primitive": None},
        {"contributors": "CFO"},
        {"contributors": ["CFO", 2]},
        {"contributors_ok": "2"},
        {"contributors_total": True},
        {"phase_ok": "sim"},
        {"contributors_ok": -1},
    ],
)
def test_phase_artifact_content_rejects_another_shape(broken: dict[str, object]) -> None:
    content = DIAGNOSIS.to_json() | broken
    with pytest.raises(ValidationError):
        PhaseArtifactContent.from_json(content)  # type: ignore[arg-type]


def test_phase_artifact_content_requires_every_key() -> None:
    content = DIAGNOSIS.to_json()
    del content["phase_ok"]
    with pytest.raises(ValidationError):
        PhaseArtifactContent.from_json(content)


# ── frames ───────────────────────────────────────────────────────────────────


def test_closed_graph_phase_is_its_phase_artifact_with_the_v2_fields() -> None:
    snapshot = build_snapshot(
        run=graph_run(at_step=2), workflow=WORKFLOW, tasks=(), phase_artifacts=ARTIFACTS
    )

    phases = phase_frames(FrameTracker().frames(snapshot))

    assert phases == [
        Frame(
            "phase",
            {
                "phase_id": "enquadrar",
                "name": "Enquadrar",
                "primitive": "frame-challenge",
                "text": "Pergunta afiada.",
                "contributors": [],
                "version": 1,
                "contributors_ok": 0,
                "contributors_total": 0,
                "phase_ok": True,
            },
        ),
        Frame(
            "phase",
            {
                "phase_id": "diagnostico",
                "name": "Diagnóstico",
                "primitive": "lens",
                "text": "### CFO\nmargem\n\n### CMO\nmarca",
                "contributors": ["CFO", "CMO", "COO"],
                "version": 1,
                "contributors_ok": 2,
                "contributors_total": 3,
                "phase_ok": True,
            },
        ),
    ]


def test_a_redone_phase_carries_its_document_version() -> None:
    """VER-02: 1 + the superseded versions the redo kept; a phase never redone is version 1."""
    snapshot = build_snapshot(
        run=graph_run(at_step=2),
        workflow=WORKFLOW,
        tasks=(),
        phase_artifacts=ARTIFACTS,
        phase_versions={"diagnostico": 2},
    )

    assert [p.version for p in snapshot.closed] == [1, 3]
    frames = phase_frames(FrameTracker().frames(snapshot))
    assert [f.data["version"] for f in frames] == [1, 3]


def test_graph_run_ignores_task_outputs() -> None:
    tasks = (TaskOutput("enquadrar", 0, "ana", "m", "não deve aparecer"),)
    snapshot = build_snapshot(
        run=graph_run(at_step=1), workflow=WORKFLOW, tasks=tasks, phase_artifacts=ARTIFACTS
    )
    assert [p.text for p in snapshot.closed] == ["Pergunta afiada."]


def test_closed_graph_phase_without_artifact_is_empty_and_degraded() -> None:
    snapshot = build_snapshot(run=graph_run(at_step=1), workflow=WORKFLOW, tasks=())

    (frame,) = phase_frames(FrameTracker().frames(snapshot))

    assert frame.data == {
        "phase_id": "enquadrar",
        "name": "Enquadrar",
        "primitive": "",
        "text": "",
        "contributors": [],
        "contributors_ok": 0,
        "contributors_total": 0,
        "phase_ok": False,
        "version": 1,
    }


def test_graph_phases_arrive_live_in_order_then_ended_with_the_synthesis() -> None:
    tracker = FrameTracker()
    run = graph_run()
    tracker.frames(build_snapshot(run=run, workflow=WORKFLOW, tasks=()))

    run.advance_step(total_steps=3, now=T0)
    first = tracker.frames(
        build_snapshot(run=run, workflow=WORKFLOW, tasks=(), phase_artifacts={"enquadrar": FRAME})
    )
    run.advance_step(total_steps=3, now=T0)
    run.advance_step(total_steps=3, now=T0)  # completes
    last = tracker.frames(
        build_snapshot(run=run, workflow=WORKFLOW, tasks=(), phase_artifacts=ARTIFACTS)
    )

    assert [(f.event, f.data.get("phase_id")) for f in first] == [
        ("phase", "enquadrar"),
        ("progress", "enquadrar"),
        ("progress", "diagnostico"),
    ]
    assert [(f.event, f.data.get("phase_id")) for f in last] == [
        ("phase", "diagnostico"),
        ("progress", "diagnostico"),
        ("phase", "readout"),
        ("progress", "readout"),
        ("ended", None),
    ]
    assert last[-1] == Frame(
        "ended", {"status": "done", "readout": "# Decisão\n\nVá.", "readout_format": "markdown"}
    )


def test_readout_is_the_last_synthesis_phase() -> None:
    def phase(key: str, primitive: str, text: str) -> SessionPhase:
        return SessionPhase(key, key.title(), primitive, text, ())

    phases = (
        phase("a", "synthesis", "primeira síntese"),
        phase("b", "lens", "lentes"),
        phase("c", "synthesis", "síntese final"),
        phase("d", "lens", "depois"),
    )
    assert synthesis_readout(phases) == "síntese final"


def test_readout_without_synthesis_concatenates_the_phases_in_markdown() -> None:
    run = graph_run(at_step=2)
    run.advance_step(total_steps=3, now=T0)
    artifacts = {"enquadrar": FRAME, "diagnostico": DIAGNOSIS, "readout": FRAME}

    snapshot = build_snapshot(run=run, workflow=WORKFLOW, tasks=(), phase_artifacts=artifacts)

    assert snapshot.ended is not None
    assert snapshot.ended.readout == (
        "## Enquadrar\n\nPergunta afiada.\n\n"
        "## Diagnóstico\n\n### CFO\nmargem\n\n### CMO\nmarca\n\n"
        "## Readout\n\nPergunta afiada."
    )
    assert snapshot.ended.readout_format == "markdown"


@pytest.mark.parametrize(
    ("finish", "ended"),
    [
        (lambda run: run.cancel(now=T0), {"status": "interrupted"}),
        (
            lambda run: run.fail(FailureReason.INVALID_DECISION, "caiu", now=T0),
            {"status": "error", "error": "caiu"},
        ),
    ],
)
def test_graph_run_interrupted_or_failed_ends_without_readout(
    finish: Callable[[Run], None], ended: JsonObject
) -> None:
    run = graph_run(at_step=1)
    finish(run)

    frames = FrameTracker().frames(
        build_snapshot(run=run, workflow=WORKFLOW, tasks=(), phase_artifacts=ARTIFACTS)
    )

    assert frames[-1] == Frame("ended", ended)


def test_graph_frames_never_carry_llm_details() -> None:
    run = graph_run(at_step=2)
    run.advance_step(total_steps=3, now=T0)
    leaky = PhaseArtifactContent.from_json(
        SYNTHESIS.to_json() | {"provider": "azure", "model": "gpt", "cost_usd": 1, "prompt": "p"}
    )

    frames = FrameTracker().frames(
        build_snapshot(
            run=run,
            workflow=WORKFLOW,
            tasks=(),
            phase_artifacts={**ARTIFACTS, "readout": leaky},
        )
    )

    body = json.dumps([f.data for f in frames])
    for secret in ("azure", "model", "cost", "prompt", "tokens", "tenant-a", '"briefing"'):
        assert secret not in body


def test_detail_of_a_graph_run_carries_the_phase_artifacts_and_the_synthesis() -> None:
    run = graph_run(at_step=2)
    run.advance_step(total_steps=3, now=T0)
    snapshot = build_snapshot(run=run, workflow=WORKFLOW, tasks=(), phase_artifacts=ARTIFACTS)

    detail = build_detail(run=run, workflow=WORKFLOW, snapshot=snapshot)

    assert detail.readout == "# Decisão\n\nVá."
    assert detail.readout_format == "markdown"
    assert [p.health for p in detail.phases][1] is not None
    assert detail.phases == snapshot.closed


def test_loop_run_is_unchanged_by_phase_artifacts() -> None:
    run = make_run()
    run.start(owner=OWNER, lease_expires_at=T0 + timedelta(minutes=5), now=T0)
    run.advance_step(total_steps=3, now=T0)
    tasks = (TaskOutput("enquadrar", 0, "ana", "m", "texto"),)

    snapshot = build_snapshot(run=run, workflow=WORKFLOW, tasks=tasks, phase_artifacts=ARTIFACTS)

    (frame,) = phase_frames(FrameTracker().frames(snapshot))
    assert frame.data == {
        "phase_id": "enquadrar",
        "name": "Enquadrar",
        "primitive": "m",
        "text": "### ana\n\ntexto",
        "contributors": ["ana"],
    }


# ── wave 2: template deliverable (ST-01) and the plan tail (ST-02) ───────────

DELIVERABLE = DeliverableArtifactContent(
    html="<html>Crédito PME</html>",
    data={"meta": {"recipe": "opportunity-committee"}, "titulo": "Crédito PME"},
    degraded=True,
    degraded_reason="painel incompleto",
    panel_ok=2,
    panel_total=3,
    missing_slots=("riscos",),
)
RENDER_FAILED = DeliverableArtifactContent(
    html=None, data=None, degraded=True, degraded_reason="render do readout falhou"
)


def past_last_phase() -> Run:
    """A run after its last close_phase (W6): RUNNING at index == len(phases)."""
    run = graph_run()
    for _ in WORKFLOW.steps:
        run.advance_step(total_steps=len(WORKFLOW.steps) + 1, now=T0)
    return run


def plan_of(frames: list[Frame]) -> list[tuple[object, ...]]:
    (plan,) = [f for f in frames if f.event == "plan"]
    phases = plan.data["phases"]
    assert isinstance(phases, list)
    return [
        (p["phase_id"], p["name"], p["index"], p["status"]) for p in phases if isinstance(p, dict)
    ]


def test_the_plan_gets_the_deliverable_tail_when_the_squad_has_a_template() -> None:
    frames = FrameTracker().frames(
        build_snapshot(run=graph_run(), workflow=WORKFLOW, tasks=(), deliverable_tail=True)
    )

    assert plan_of(frames)[-1] == ("__deliverable__", "Entregável", 4, "pending")
    assert frames[0].data["total"] == 4


def test_without_a_template_the_plan_has_no_tail() -> None:
    frames = FrameTracker().frames(build_snapshot(run=graph_run(), workflow=WORKFLOW, tasks=()))

    assert [entry[0] for entry in plan_of(frames)] == ["enquadrar", "diagnostico", "readout"]


def test_the_tail_runs_while_the_deliverable_is_built_then_is_done() -> None:
    tracker = FrameTracker()
    run = graph_run(at_step=2)
    tracker.frames(
        build_snapshot(
            run=run,
            workflow=WORKFLOW,
            tasks=(),
            phase_artifacts=ARTIFACTS,
            deliverable_tail=True,
        )
    )

    run.advance_step(total_steps=len(WORKFLOW.steps) + 1, now=T0)  # last close_phase
    building = tracker.frames(
        build_snapshot(
            run=run,
            workflow=WORKFLOW,
            tasks=(),
            phase_artifacts=ARTIFACTS,
            deliverable_tail=True,
        )
    )
    run.complete(now=T0)  # finish
    done = tracker.frames(
        build_snapshot(
            run=run,
            workflow=WORKFLOW,
            tasks=(),
            phase_artifacts=ARTIFACTS,
            deliverable=DELIVERABLE,
            deliverable_tail=True,
        )
    )

    assert [(f.event, f.data.get("phase_id"), f.data.get("status")) for f in building] == [
        ("phase", "readout", None),
        ("progress", "readout", "done"),
        ("progress", "__deliverable__", "running"),
    ]
    assert [(f.event, f.data.get("phase_id"), f.data.get("status")) for f in done] == [
        ("progress", "__deliverable__", "done"),
        ("ended", None, "done"),
    ]
    assert done[0].data["total"] == 4


def test_every_phase_is_done_while_the_deliverable_is_built() -> None:
    run = past_last_phase()

    snapshot = build_snapshot(
        run=run, workflow=WORKFLOW, tasks=(), phase_artifacts=ARTIFACTS, deliverable_tail=True
    )

    assert [entry.status.value for entry in snapshot.plan] == ["done", "done", "done", "running"]
    # The tail is never a closed phase (no phase frame, no artifacts entry, no chat context).
    assert [phase.phase_id for phase in snapshot.closed] == ["enquadrar", "diagnostico", "readout"]
    assert snapshot.ended is None


def test_a_rendered_deliverable_ends_in_html_with_the_v2_fields() -> None:
    run = past_last_phase()
    run.complete(now=T0)

    frames = FrameTracker().frames(
        build_snapshot(
            run=run,
            workflow=WORKFLOW,
            tasks=(),
            phase_artifacts=ARTIFACTS,
            deliverable=DELIVERABLE,
            deliverable_tail=True,
        )
    )

    assert frames[-1] == Frame(
        "ended",
        {
            "status": "done",
            "readout": "<html>Crédito PME</html>",
            "readout_format": "html",
            "degraded": True,
            "panel_ok": 2,
            "panel_total": 3,
            "data": {"meta": {"recipe": "opportunity-committee"}, "titulo": "Crédito PME"},
        },
    )


def test_a_render_failure_keeps_the_markdown_readout() -> None:
    run = past_last_phase()
    run.complete(now=T0)

    snapshot = build_snapshot(
        run=run,
        workflow=WORKFLOW,
        tasks=(),
        phase_artifacts=ARTIFACTS,
        deliverable=RENDER_FAILED,
        deliverable_tail=True,
    )

    frames = FrameTracker().frames(snapshot)
    assert frames[-1] == Frame(
        "ended", {"status": "done", "readout": "# Decisão\n\nVá.", "readout_format": "markdown"}
    )
    assert build_detail(run=run, workflow=WORKFLOW, snapshot=snapshot).deliverable is None


def test_a_deliverable_is_only_shown_once_the_run_is_done() -> None:
    run = past_last_phase()
    run.fail(FailureReason.UNRECOVERABLE_ERROR, "caiu", now=T0)

    frames = FrameTracker().frames(
        build_snapshot(
            run=run,
            workflow=WORKFLOW,
            tasks=(),
            phase_artifacts=ARTIFACTS,
            deliverable=DELIVERABLE,
            deliverable_tail=True,
        )
    )

    assert frames[-1] == Frame("ended", {"status": "error", "error": "caiu"})
    assert plan_of(frames)[-1][3] == "pending"


def test_detail_of_a_graph_run_with_a_deliverable() -> None:
    run = past_last_phase()
    run.complete(now=T0)
    snapshot = build_snapshot(
        run=run,
        workflow=WORKFLOW,
        tasks=(),
        phase_artifacts=ARTIFACTS,
        deliverable=DELIVERABLE,
        deliverable_tail=True,
    )

    detail = build_detail(run=run, workflow=WORKFLOW, snapshot=snapshot)

    assert detail.readout == "<html>Crédito PME</html>"
    assert detail.readout_format == "html"
    assert detail.deliverable == DELIVERABLE
    assert [phase.phase_id for phase in detail.phases] == ["enquadrar", "diagnostico", "readout"]
    assert deliverable_data(DELIVERABLE) == {
        "html": "<html>Crédito PME</html>",
        "degraded": True,
        "panel_ok": 2,
        "panel_total": 3,
        "data": {"meta": {"recipe": "opportunity-committee"}, "titulo": "Crédito PME"},
    }


def test_a_loop_run_ignores_the_deliverable_and_the_tail() -> None:
    run = make_run()
    run.start(owner=OWNER, lease_expires_at=T0 + timedelta(minutes=5), now=T0)
    for _ in WORKFLOW.steps:
        run.advance_step(total_steps=len(WORKFLOW.steps), now=T0)

    snapshot = build_snapshot(
        run=run, workflow=WORKFLOW, tasks=(), deliverable=DELIVERABLE, deliverable_tail=True
    )

    assert len(snapshot.plan) == 3
    assert snapshot.ended is not None and snapshot.ended.readout_format == "artefatos"
    assert snapshot.ended.deliverable is None

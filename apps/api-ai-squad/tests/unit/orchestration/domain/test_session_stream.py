"""Session stream frames (spec ``api-ai-squad-v4-session-stream-cancel``, SSC-06..09, D-1, D-2)."""

from datetime import timedelta

import pytest

from app.modules.orchestration.domain.run import FailureReason, Run, RunEngineKind, RunStatus
from app.modules.orchestration.domain.session_stream import (
    Frame,
    FrameTracker,
    PauseState,
    PhaseStatus,
    TaskOutput,
    build_detail,
    build_snapshot,
    pause_state,
    render_markdown,
)
from app.modules.orchestration.domain.session_summary import CHALLENGE_CONTEXT_KEY, CHALLENGE_KEY
from app.modules.orchestration.domain.workflow import Workflow, WorkflowStep

from .conftest import OWNER, RUN_ID, T0, make_run


def wf_step(ordinal: int, key: str, name: str = "") -> WorkflowStep:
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
    name="Squad",
    steps=(
        wf_step(0, "abertura", "Abertura"),
        wf_step(1, "analise", "Análise"),
        wf_step(2, "fecho"),
    ),
    is_active=True,
)

TASKS = (
    TaskOutput("abertura", 2, "ana", "enquadrar", "Contexto **claro**."),
    TaskOutput("abertura", 4, "bia", "riscos", {"riscos": ["prazo", "custo"], "nota": 7}),
    TaskOutput("abertura", 3, "ana", "enquadrar", "Segunda volta."),
)


def running(at_step: int = 0) -> Run:
    run = make_run()
    run.start(owner=OWNER, lease_expires_at=T0 + timedelta(minutes=5), now=T0)
    for _ in range(at_step):
        run.advance_step(total_steps=len(WORKFLOW.steps), now=T0)
    return run


def events(frames: list[Frame]) -> list[str]:
    return [f.event for f in frames]


def test_plan_lists_every_workflow_step_with_its_status() -> None:
    snapshot = build_snapshot(run=running(at_step=1), workflow=WORKFLOW, tasks=TASKS)

    plan = FrameTracker().frames(snapshot)[0]
    assert plan == Frame(
        "plan",
        {
            "session_id": str(RUN_ID),
            "total": 3,
            "phases": [
                {"phase_id": "abertura", "name": "Abertura", "index": 1, "status": "done"},
                {"phase_id": "analise", "name": "Análise", "index": 2, "status": "running"},
                {"phase_id": "fecho", "name": "fecho", "index": 3, "status": "pending"},
            ],
        },
    )


def test_closed_phase_joins_its_tasks_in_sequence_order() -> None:
    snapshot = build_snapshot(run=running(at_step=1), workflow=WORKFLOW, tasks=TASKS)

    (phase,) = snapshot.closed
    assert phase.phase_id == "abertura"
    assert phase.contributors == ("ana", "bia")
    assert phase.primitive == "enquadrar"
    assert phase.text == (
        "### ana\n\nContexto **claro**.\n\n"
        "### ana\n\nSegunda volta.\n\n"
        "### bia\n\n**riscos:**\n\n- prazo\n- custo\n\n**nota:** 7"
    )


def test_catch_up_sends_plan_closed_phases_then_the_running_progress() -> None:
    frames = FrameTracker().frames(
        build_snapshot(run=running(at_step=1), workflow=WORKFLOW, tasks=TASKS)
    )

    assert events(frames) == ["plan", "phase", "progress"]
    assert frames[2].data == {
        "phase_id": "analise",
        "name": "Análise",
        "index": 2,
        "total": 3,
        "status": "running",
    }


def test_live_transition_sends_phase_done_then_next_running_and_never_repeats() -> None:
    tracker = FrameTracker()
    run = running()
    assert events(tracker.frames(build_snapshot(run=run, workflow=WORKFLOW, tasks=()))) == [
        "plan",
        "progress",
    ]
    assert tracker.frames(build_snapshot(run=run, workflow=WORKFLOW, tasks=TASKS)) == []

    run.advance_step(total_steps=3, now=T0)
    frames = tracker.frames(build_snapshot(run=run, workflow=WORKFLOW, tasks=TASKS))

    assert events(frames) == ["phase", "progress", "progress"]
    assert [(f.data["phase_id"], f.data.get("status")) for f in frames[1:]] == [
        ("abertura", "done"),
        ("analise", "running"),
    ]
    assert tracker.frames(build_snapshot(run=run, workflow=WORKFLOW, tasks=TASKS)) == []


def test_completed_run_closes_every_phase_and_ends_with_the_artifacts_readout() -> None:
    run = running(at_step=2)
    run.advance_step(total_steps=3, now=T0)  # completes the run
    tracker = FrameTracker()

    frames = tracker.frames(build_snapshot(run=run, workflow=WORKFLOW, tasks=TASKS))

    assert events(frames) == ["plan", "phase", "phase", "phase", "ended"]
    empty = frames[2].data
    assert empty == {
        "phase_id": "analise",
        "name": "Análise",
        "primitive": "",
        "text": "",
        "contributors": [],
    }
    ended = frames[-1].data
    assert ended["status"] == "done"
    assert ended["readout_format"] == "artefatos"
    assert str(ended["readout"]).startswith("## Abertura\n\n### ana\n\nContexto")
    assert str(ended["readout"]).endswith("## Análise\n\n## fecho")
    assert tracker.finished
    assert tracker.frames(build_snapshot(run=run, workflow=WORKFLOW, tasks=TASKS)) == []


def test_failed_run_ends_with_the_error_and_without_readout() -> None:
    run = running(at_step=1)
    run.fail(FailureReason.LOOP_DETECTED, "loop detectado", now=T0)

    frames = FrameTracker().frames(build_snapshot(run=run, workflow=WORKFLOW, tasks=TASKS))

    assert events(frames) == ["plan", "phase", "ended"]
    assert frames[-1].data == {"status": "error", "error": "loop detectado"}
    assert [p["status"] for p in frames[0].data["phases"]] == ["done", "pending", "pending"]  # type: ignore[index, union-attr]


def test_cancelled_run_ends_interrupted() -> None:
    run = running()
    run.cancel(now=T0)

    frames = FrameTracker().frames(build_snapshot(run=run, workflow=WORKFLOW, tasks=()))

    assert frames[-1] == Frame("ended", {"status": "interrupted"})


def test_render_markdown() -> None:
    assert render_markdown(None) == ""
    assert render_markdown("  texto  ") == "texto"
    assert render_markdown(True) == "sim"
    assert render_markdown([{"a": 1}, "b", ""]) == "- **a:** 1\n- b"
    assert render_markdown({"vazio": "", "lista": ["x"]}) == "**lista:**\n\n- x"


# --- FILA-10/12/13: the ``queue`` frame of a run waiting in its tenant's queue ---------------


def in_queue(position: int) -> list[Frame]:
    return [Frame("queue", {"status": "queued", "position": position})]


def test_a_run_waiting_in_the_queue_gets_only_its_position() -> None:
    tracker = FrameTracker()
    waiting = build_snapshot(run=make_run(), workflow=WORKFLOW, tasks=(), queue_position=2)

    assert tracker.frames(waiting) == in_queue(2)  # no ``plan`` while it waits
    assert tracker.frames(waiting) == []


def test_a_new_queue_frame_goes_each_time_the_position_changes() -> None:
    tracker = FrameTracker()
    tracker.frames(build_snapshot(run=make_run(), workflow=WORKFLOW, tasks=(), queue_position=3))

    moved = build_snapshot(run=make_run(), workflow=WORKFLOW, tasks=(), queue_position=1)

    assert tracker.frames(moved) == in_queue(1)
    assert tracker.frames(moved) == []


def test_leaving_the_queue_sends_running_once_then_the_usual_frames() -> None:
    tracker = FrameTracker()
    tracker.frames(build_snapshot(run=make_run(), workflow=WORKFLOW, tasks=(), queue_position=1))

    frames = tracker.frames(build_snapshot(run=running(), workflow=WORKFLOW, tasks=()))

    assert frames[0] == Frame("queue", {"status": "running", "position": 0})
    assert events(frames) == ["queue", "plan", "progress"]
    assert tracker.frames(build_snapshot(run=running(), workflow=WORKFLOW, tasks=())) == []


def test_cancelled_in_the_queue_ends_interrupted() -> None:
    tracker = FrameTracker()
    tracker.frames(build_snapshot(run=make_run(), workflow=WORKFLOW, tasks=(), queue_position=1))
    run = make_run()
    run.cancel(now=T0)

    frames = tracker.frames(build_snapshot(run=run, workflow=WORKFLOW, tasks=()))

    assert "queue" not in events(frames)  # it never started
    assert frames[-1] == Frame("ended", {"status": "interrupted"})
    assert tracker.finished


def test_a_run_never_in_the_queue_gets_no_queue_frame() -> None:
    """FILA-15: a QUEUED run with nobody ahead is shown as running, as before the queue."""
    tracker = FrameTracker()

    first = tracker.frames(build_snapshot(run=make_run(), workflow=WORKFLOW, tasks=()))
    later = tracker.frames(build_snapshot(run=running(), workflow=WORKFLOW, tasks=()))

    assert events(first) == ["plan", "progress"]
    assert "queue" not in events(first + later)


# --- PAU-05/11/15: the ``pause`` frame and the detail of a paused session --------------------


def paused(*, worker_stopped: bool) -> Run:
    run = running(at_step=1)
    run.pause(now=T0)
    if worker_stopped:
        run.lease_owner = None
        run.lease_expires_at = None
    return run


def snap(run: Run):  # type: ignore[no-untyped-def]
    return build_snapshot(
        run=run, workflow=WORKFLOW, tasks=TASKS, pause=pause_state(run, T0 + timedelta(seconds=1))
    )


def pause_frame(status: str) -> Frame:
    return Frame("pause", {"status": status})


def test_pause_state_reads_the_lease() -> None:
    assert pause_state(running(), T0) is None
    assert pause_state(paused(worker_stopped=False), T0) is PauseState.PAUSING
    assert pause_state(paused(worker_stopped=True), T0) is PauseState.PAUSED
    expired = T0 + timedelta(minutes=6)  # the worker died: its lease ran out
    assert pause_state(paused(worker_stopped=False), expired) is PauseState.PAUSED


def test_the_current_phase_stays_running_while_paused_and_nothing_ends() -> None:
    snapshot = snap(paused(worker_stopped=True))

    assert [entry.status for entry in snapshot.plan] == [
        PhaseStatus.DONE,
        PhaseStatus.RUNNING,
        PhaseStatus.PENDING,
    ]
    assert snapshot.ended is None  # the stream stays open


def test_pausing_then_paused_then_resumed_sends_each_pause_once() -> None:
    tracker = FrameTracker()
    tracker.frames(snap(running(at_step=1)))

    assert tracker.frames(snap(paused(worker_stopped=False))) == [pause_frame("pausing")]
    assert tracker.frames(snap(paused(worker_stopped=False))) == []
    assert tracker.frames(snap(paused(worker_stopped=True))) == [pause_frame("paused")]
    assert tracker.frames(snap(running(at_step=1))) == [pause_frame("running")]
    assert tracker.frames(snap(running(at_step=1))) == []
    assert not tracker.finished


def test_a_late_subscriber_of_a_paused_session_gets_the_plan_then_the_pause() -> None:
    frames = FrameTracker().frames(snap(paused(worker_stopped=True)))

    assert events(frames) == ["plan", "phase", "progress", "pause"]
    assert frames[-1] == pause_frame("paused")


def test_a_paused_session_cancelled_only_ends() -> None:
    tracker = FrameTracker()
    tracker.frames(snap(paused(worker_stopped=True)))
    run = paused(worker_stopped=True)
    run.cancel(now=T0)

    frames = tracker.frames(snap(run))

    assert frames == [Frame("ended", {"status": "interrupted"})]


def test_resumed_into_the_queue_reads_as_running_without_a_pause() -> None:
    """Unpaused after the worker stopped: ``QUEUED`` with nobody ahead (it held the slot)."""
    tracker = FrameTracker()
    tracker.frames(snap(paused(worker_stopped=True)))
    run = paused(worker_stopped=True)
    run.unpause(now=T0)
    assert run.status is RunStatus.QUEUED

    assert tracker.frames(snap(run)) == [pause_frame("running")]


@pytest.mark.parametrize(("worker_stopped", "pausing"), [(False, True), (True, False)])
def test_the_detail_of_a_paused_session(worker_stopped: bool, pausing: bool) -> None:
    run = paused(worker_stopped=worker_stopped)

    detail = build_detail(run=run, workflow=WORKFLOW, snapshot=snap(run))

    assert detail.status.value == "paused"
    assert detail.pausing is pausing


def test_a_running_detail_is_not_pausing() -> None:
    run = running()

    assert build_detail(run=run, workflow=WORKFLOW, snapshot=snap(run)).pausing is False


# --- CTX-09/12 (AD-21): the mask of a pending rewind and the ``rewind`` frame ----------------


def rewinding(from_phase: int = 1, *, at_step: int = 2) -> Run:
    """Phases 1..at_step closed and the user asked to redo from ``from_phase`` (0-based)."""
    run = running(at_step=at_step)
    run.request_rewind(from_phase, now=T0)
    assert run.status is RunStatus.REWINDING
    return run


def applied(from_phase: int = 1) -> Run:
    """The same run once the worker let go, the next claim took it and removed the phases."""
    run = rewinding(from_phase)
    run.requeue(now=T0)
    run.start(owner=OWNER, lease_expires_at=T0 + timedelta(minutes=5), now=T0)
    assert run.apply_rewind(now=T0)
    return run


def rewind_frame(desde_fase: int, fase: str) -> Frame:
    return Frame("rewind", {"desde_fase": desde_fase, "fase": fase})


def statuses(run: Run) -> list[PhaseStatus]:
    return [entry.status for entry in snap(run).plan]


def test_a_pending_rewind_shows_the_phases_from_k_on_as_pending() -> None:
    run = rewinding(1)

    assert statuses(run) == [PhaseStatus.DONE, PhaseStatus.PENDING, PhaseStatus.PENDING]
    assert [phase.phase_id for phase in snap(run).closed] == ["abertura"]
    assert snap(run).ended is None
    assert snap(run).rewind_from == 1


def test_a_pending_rewind_masks_the_deliverable_tail_too() -> None:
    run = make_run(engine=RunEngineKind.GRAPH)
    run.start(owner=OWNER, lease_expires_at=T0 + timedelta(minutes=5), now=T0)
    for _ in range(3):  # every phase closed: the deliverable is being built
        run.advance_step(total_steps=4, now=T0)
    assert snap_graph(run).plan[-1].status is PhaseStatus.RUNNING
    run.request_rewind(2, now=T0)

    assert [entry.status for entry in snap_graph(run).plan] == [
        PhaseStatus.DONE,
        PhaseStatus.DONE,
        PhaseStatus.PENDING,
        PhaseStatus.PENDING,
    ]


def snap_graph(run: Run):  # type: ignore[no-untyped-def]
    return build_snapshot(run=run, workflow=WORKFLOW, tasks=(), deliverable_tail=True)


def test_the_detail_is_the_same_before_and_after_the_worker_removes_the_phases() -> None:
    before, after = rewinding(1), applied(1)

    detail_before = build_detail(run=before, workflow=WORKFLOW, snapshot=snap(before))
    detail_after = build_detail(run=after, workflow=WORKFLOW, snapshot=snap(after))

    assert detail_before == detail_after
    assert detail_before.status.value == "running"  # REWINDING reads as running
    assert [phase.phase_id for phase in detail_before.phases] == ["abertura"]
    # The plan: phase K starts again once the worker runs it, the later ones stay pending.
    assert statuses(after) == [PhaseStatus.DONE, PhaseStatus.RUNNING, PhaseStatus.PENDING]


def test_a_paused_session_with_a_pending_rewind_is_masked_and_still_paused() -> None:
    run = paused(worker_stopped=True)
    run.request_rewind(0, now=T0)
    assert run.status is RunStatus.PAUSED

    assert statuses(run) == [PhaseStatus.PENDING] * 3
    assert build_detail(run=run, workflow=WORKFLOW, snapshot=snap(run)).status.value == "paused"


def test_the_rewind_frame_goes_once_per_request_before_the_new_progress() -> None:
    tracker = FrameTracker()
    tracker.frames(snap(running(at_step=2)))

    assert tracker.frames(snap(rewinding(1))) == [rewind_frame(2, "analise")]
    assert tracker.frames(snap(rewinding(1))) == []  # same request, read again
    after = applied(1)
    assert tracker.frames(snap(after)) == [
        Frame(
            "progress",
            {"phase_id": "analise", "name": "Análise", "index": 2, "total": 3, "status": "running"},
        )
    ]
    after.advance_step(total_steps=3, now=T0)
    frames = tracker.frames(snap(after))
    # The redone phase is sent again, then the next one starts.
    assert events(frames) == ["phase", "progress", "progress"]
    assert frames[0].data["phase_id"] == "analise"


def test_a_lower_k_sends_a_new_rewind_and_a_higher_one_does_not() -> None:
    tracker = FrameTracker()
    run = rewinding(1)
    tracker.frames(snap(run))

    run.request_rewind(2, now=T0)  # the pending K stays the min
    assert tracker.frames(snap(run)) == []
    run.request_rewind(0, now=T0)
    assert tracker.frames(snap(run)) == [rewind_frame(1, "abertura")]


def test_a_new_request_after_the_rewind_was_applied_sends_the_frame_again() -> None:
    tracker = FrameTracker()
    tracker.frames(snap(rewinding(1)))
    run = applied(1)
    tracker.frames(snap(run))

    run.request_rewind(1, now=T0)

    assert tracker.frames(snap(run)) == [rewind_frame(2, "analise")]


def test_a_late_subscriber_of_a_rewinding_session_gets_the_masked_plan_then_the_rewind() -> None:
    frames = FrameTracker().frames(snap(rewinding(1)))

    assert events(frames) == ["plan", "rewind", "phase"]
    assert [p["status"] for p in frames[0].data["phases"]] == ["done", "pending", "pending"]  # type: ignore[index]
    assert frames[1] == rewind_frame(2, "analise")


def test_a_rewind_applied_before_the_stream_read_still_sends_the_frame() -> None:
    """The worker removed the phases between two reads: a closed phase is no longer done."""
    tracker = FrameTracker()
    tracker.frames(snap(running(at_step=2)))

    frames = tracker.frames(snap(applied(1)))

    assert frames[0] == rewind_frame(2, "analise")
    assert events(frames) == ["rewind", "progress"]


def test_cancelled_while_rewinding_only_ends_and_shows_what_exists() -> None:
    run = rewinding(1)
    run.cancel(now=T0)

    snapshot = snap(run)
    frames = FrameTracker().frames(snapshot)

    assert snapshot.rewind_from is None
    assert statuses(run) == [PhaseStatus.DONE, PhaseStatus.DONE, PhaseStatus.PENDING]
    assert "rewind" not in events(frames)
    assert frames[-1] == Frame("ended", {"status": "interrupted"})
    detail = build_detail(run=run, workflow=WORKFLOW, snapshot=snapshot)
    assert [phase.phase_id for phase in detail.phases] == ["abertura", "analise"]


def test_a_rewinding_session_cancelled_after_the_rewind_frame_gets_back_what_exists() -> None:
    """No new ``rewind``: the unmasked phase that still exists goes back as done, as the
    detail shows it, then ``ended``."""
    tracker = FrameTracker()
    tracker.frames(snap(running(at_step=2)))
    tracker.frames(snap(rewinding(1)))
    run = rewinding(1)
    run.cancel(now=T0)

    frames = tracker.frames(snap(run))

    assert events(frames) == ["phase", "progress", "ended"]
    assert frames[0].data["phase_id"] == "analise"
    assert frames[1].data["status"] == "done"
    assert frames[-1] == Frame("ended", {"status": "interrupted"})


# ── detail: the attachments' context (SDC-01) ────────────────────────────────


def detail_of(run_input: dict[str, object]):  # type: ignore[no-untyped-def]
    run = make_run(input=run_input)
    return build_detail(
        run=run, workflow=WORKFLOW, snapshot=build_snapshot(run=run, workflow=WORKFLOW, tasks=())
    )


def test_the_detail_carries_the_challenge_context_of_the_run_input() -> None:
    context = "## Contexto dos documentos anexados\n\n### [anexo: a.md]\nResumo."

    detail = detail_of({CHALLENGE_KEY: "Reduzir churn", CHALLENGE_CONTEXT_KEY: f"  {context}\n"})

    assert detail.challenge_context == context
    assert detail.challenge == "Reduzir churn"  # the typed challenge, untouched


@pytest.mark.parametrize(
    "run_input",
    [
        {CHALLENGE_KEY: "Reduzir churn"},
        {CHALLENGE_KEY: "Reduzir churn", CHALLENGE_CONTEXT_KEY: ""},
        {CHALLENGE_KEY: "Reduzir churn", CHALLENGE_CONTEXT_KEY: "   "},
        {CHALLENGE_KEY: "Reduzir churn", CHALLENGE_CONTEXT_KEY: None},
        {CHALLENGE_KEY: "Reduzir churn", CHALLENGE_CONTEXT_KEY: ["x"]},
    ],
)
def test_the_detail_has_no_challenge_context_without_a_non_blank_string(
    run_input: dict[str, object],
) -> None:
    assert detail_of(run_input).challenge_context is None

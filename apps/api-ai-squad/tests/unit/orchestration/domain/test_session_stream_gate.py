"""The session gate on the stream and the detail of a ``graph`` run (HITL-06..08, HITL-15)."""

from datetime import timedelta
from uuid import UUID

from app.modules.orchestration.domain.run import RunEngineKind
from app.modules.orchestration.domain.session_stream import (
    FrameTracker,
    PhaseStatus,
    SessionGate,
    build_detail,
    build_snapshot,
)
from app.modules.orchestration.domain.session_summary import SessionStatus

from .conftest import OWNER, T0, make_run
from .test_session_stream_graph import ARTIFACTS, WORKFLOW

GATE = SessionGate(kind="framing", phase_id="enquadrar", request_id=UUID(int=7))


def waiting_run():  # type: ignore[no-untyped-def]
    run = make_run(engine=RunEngineKind.GRAPH)
    run.start(owner=OWNER, lease_expires_at=T0 + timedelta(minutes=5), now=T0)
    run.advance_step(total_steps=len(WORKFLOW.steps), now=T0)
    run.wait_for_human(now=T0)
    return run


def snapshot(run, gate=GATE):  # type: ignore[no-untyped-def]
    return build_snapshot(
        run=run, workflow=WORKFLOW, tasks=(), phase_artifacts=ARTIFACTS, gate=gate
    )


def test_a_waiting_run_shows_the_next_phase_pending_and_carries_the_gate() -> None:
    snap = snapshot(waiting_run())

    assert [e.status for e in snap.plan] == [
        PhaseStatus.DONE,
        PhaseStatus.PENDING,
        PhaseStatus.PENDING,
    ]
    assert snap.gate == GATE and snap.ended is None


def test_the_gate_is_dropped_once_the_run_left_waiting() -> None:
    run = waiting_run()
    run.resume_after_human(now=T0)

    assert snapshot(run).gate is None


def test_the_gate_frame_goes_once_after_the_paused_phase_and_the_stream_stays_open() -> None:
    tracker = FrameTracker()
    run = make_run(engine=RunEngineKind.GRAPH)
    run.start(owner=OWNER, lease_expires_at=T0 + timedelta(minutes=5), now=T0)
    tracker.frames(snapshot(run, gate=None))

    run.advance_step(total_steps=len(WORKFLOW.steps), now=T0)
    run.wait_for_human(now=T0)
    frames = tracker.frames(snapshot(run))

    assert [f.event for f in frames] == ["phase", "progress", "gate"]
    assert frames[-1].data == {"kind": "framing", "phase_id": "enquadrar"}
    assert not tracker.finished
    # Woken again while still waiting: nothing new.
    assert tracker.frames(snapshot(run)) == []

    run.resume_after_human(now=T0)
    run.start(owner=OWNER, lease_expires_at=T0 + timedelta(minutes=5), now=T0)
    resumed = tracker.frames(snapshot(run, gate=None))
    assert [f.event for f in resumed] == ["progress"]
    assert resumed[0].data["phase_id"] == "diagnostico"


def test_a_late_subscriber_gets_the_gate_in_the_catch_up() -> None:
    frames = FrameTracker().frames(snapshot(waiting_run()))

    assert [f.event for f in frames] == ["plan", "phase", "gate"]


def test_the_detail_of_a_waiting_session_is_awaiting_with_the_paused_gate() -> None:
    run = waiting_run()

    detail = build_detail(run=run, workflow=WORKFLOW, snapshot=snapshot(run))

    assert detail.status is SessionStatus.AWAITING
    assert detail.paused_gate == GATE
    assert [p.phase_id for p in detail.phases] == ["enquadrar"]

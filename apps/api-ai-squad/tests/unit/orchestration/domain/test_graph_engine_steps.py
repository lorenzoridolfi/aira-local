"""D-7 / LG-01 / LG-03: ``Run.engine`` and the phase-scoped step kinds of the graph engine."""

from datetime import timedelta
from uuid import UUID

import pytest

from app.modules.orchestration.domain.run import RunEngineKind, Usage
from app.modules.orchestration.domain.step import (
    CONVENE_KEY_PART,
    DELIVERABLE_PHASE_KEY,
    GRAPH_STEP_KINDS,
    MAX_SUMMARY_CHARS,
    PHASE_SCOPED_KINDS,
    RunStep,
    StepKind,
    StepStatus,
    idempotency_key_for,
    lens_citable_refs,
    phase_idempotency_key,
)
from app.shared.domain.errors import InvalidTransitionError, ValidationError

from .conftest import RUN_ID, T0, make_run

STEP_ID = UUID("01920000-0000-7000-8000-0000000000bb")
ARTIFACT_ID = UUID("01920000-0000-7000-8000-0000000000cc")
LATER = T0 + timedelta(seconds=5)
USAGE = Usage(input_tokens=30, output_tokens=7, llm_calls=2)


def lens_step(participant_key: str = "cfo", *, sequence: int = 3) -> RunStep:
    return RunStep.begin_phase_scoped(
        step_id=STEP_ID,
        run_id=RUN_ID,
        sequence=sequence,
        kind=StepKind.LENS,
        phase_key="diagnostico",
        key_parts=(participant_key,),
        participant_key=participant_key,
        participant_version=2,
        method_key="swot",
        prompt_version="lens_system.v1",
        now=T0,
    )


# --- Run.engine ---------------------------------------------------------------------------


def test_run_engine_defaults_to_loop() -> None:
    assert make_run().engine is RunEngineKind.LOOP


def test_run_records_the_engine_given_at_creation() -> None:
    assert make_run(engine=RunEngineKind.GRAPH).engine is RunEngineKind.GRAPH
    assert make_run(engine="graph").engine is RunEngineKind.GRAPH


def test_unknown_engine_is_rejected() -> None:
    with pytest.raises(ValidationError, match="engine"):
        make_run(engine="dag")


def test_engine_values_are_the_persisted_literals() -> None:
    assert [kind.value for kind in RunEngineKind] == ["loop", "graph"]


# --- phase idempotency key ----------------------------------------------------------------


def test_phase_key_formats() -> None:
    assert (
        phase_idempotency_key(RUN_ID, phase_key="diag", kind=StepKind.LENS, parts=("cfo",))
        == f"{RUN_ID}:diag:lens:cfo"
    )
    assert (
        phase_idempotency_key(RUN_ID, phase_key="debate", kind=StepKind.TURN, parts=(2, "cmo"))
        == f"{RUN_ID}:debate:turn:2:cmo"
    )
    assert phase_idempotency_key(RUN_ID, phase_key="diag", kind=StepKind.PHASE) == (
        f"{RUN_ID}:diag:phase"
    )


def test_phase_key_never_collides_with_the_sequence_key() -> None:
    phase_key = phase_idempotency_key(RUN_ID, phase_key="0", kind=StepKind.PHASE)
    assert phase_key != idempotency_key_for(RUN_ID, 0)
    assert phase_key.count(":") > idempotency_key_for(RUN_ID, 0).count(":")


def test_task_kind_has_no_phase_key() -> None:
    # ``ORCHESTRATION`` also has a phase key since the phase convocation (CONV-05); the
    # ``loop`` still begins it by sequence (``test_loop_orchestration_still_begins_by_sequence``).
    with pytest.raises(ValidationError, match="sequence"):
        phase_idempotency_key(RUN_ID, phase_key="diag", kind=StepKind.TASK, parts=("x",))


# --- the phase convocation (CONV-05) --------------------------------------------------------


def convene_step(*, sequence: int = 10_000) -> RunStep:
    return RunStep.begin_phase_scoped(
        step_id=STEP_ID, run_id=RUN_ID, sequence=sequence, kind=StepKind.ORCHESTRATION,
        phase_key="diag", key_parts=(CONVENE_KEY_PART,), now=T0,
    )  # fmt: skip


def test_convocation_is_an_orchestration_step_keyed_by_phase() -> None:
    step = convene_step()

    assert step.kind is StepKind.ORCHESTRATION
    assert step.idempotency_key == f"{RUN_ID}:diag:orchestration:convene"
    assert step.workflow_step_key == "diag"
    assert step.participant_key is None
    assert step.decision is None
    # Not phase-scoped for the loop's rules: only the graph may create it by phase.
    assert StepKind.ORCHESTRATION not in PHASE_SCOPED_KINDS
    assert StepKind.ORCHESTRATION in GRAPH_STEP_KINDS


def test_convocation_needs_its_key_part_and_has_no_participant() -> None:
    with pytest.raises(ValidationError, match="at least one part"):
        phase_idempotency_key(RUN_ID, phase_key="diag", kind=StepKind.ORCHESTRATION)
    with pytest.raises(ValidationError, match="no participant"):
        RunStep.begin_phase_scoped(
            step_id=STEP_ID, run_id=RUN_ID, sequence=0, kind=StepKind.ORCHESTRATION,
            phase_key="diag", key_parts=(CONVENE_KEY_PART,), participant_key="cfo", now=T0,
        )  # fmt: skip


def test_convocation_finishes_with_its_artifact() -> None:
    step = convene_step()

    step.succeed_with_artifact(summary="convocados: cfo", artifact_id=ARTIFACT_ID, usage=USAGE,
                               now=LATER)  # fmt: skip

    assert step.status is StepStatus.SUCCEEDED
    assert step.artifact_id == ARTIFACT_ID
    assert step.decision is None


def test_loop_orchestration_still_begins_by_sequence() -> None:
    step = RunStep.begin(
        step_id=STEP_ID, run_id=RUN_ID, sequence=4, kind=StepKind.ORCHESTRATION,
        workflow_step_key="s1", now=T0,
    )  # fmt: skip

    assert step.idempotency_key == idempotency_key_for(RUN_ID, 4)


@pytest.mark.parametrize(
    ("kind", "parts", "message"),
    [
        (StepKind.PHASE, ("x",), "no parts"),
        (StepKind.LENS, (), "at least one part"),
        (StepKind.TURN, (), "at least one part"),
        (StepKind.LENS, ("",), "must not be empty"),
    ],
)
def test_phase_key_parts_are_checked(
    kind: StepKind, parts: tuple[str | int, ...], message: str
) -> None:
    with pytest.raises(ValidationError, match=message):
        phase_idempotency_key(RUN_ID, phase_key="diag", kind=kind, parts=parts)


def test_phase_key_requires_the_phase() -> None:
    with pytest.raises(ValidationError, match="phase_key"):
        phase_idempotency_key(RUN_ID, phase_key="", kind=StepKind.PHASE)


# --- begin_phase_scoped -------------------------------------------------------------------


def test_lens_step_begins_running_keyed_by_phase() -> None:
    step = lens_step()

    assert step.status is StepStatus.RUNNING
    assert step.kind is StepKind.LENS
    assert step.workflow_step_key == "diagnostico"
    assert step.idempotency_key == f"{RUN_ID}:diagnostico:lens:cfo"
    assert step.participant_key == "cfo"
    assert step.participant_version == 2
    assert step.method_key == "swot"
    assert step.prompt_version == "lens_system.v1"
    assert step.attempts == 1
    assert step.sequence == 3
    assert step.is_phase_scoped
    assert step.decision is None


def test_turn_step_needs_a_participant() -> None:
    with pytest.raises(ValidationError, match="participant_key"):
        RunStep.begin_phase_scoped(
            step_id=STEP_ID, run_id=RUN_ID, sequence=0, kind=StepKind.TURN,
            phase_key="debate", key_parts=(1, "cfo"), now=T0,
        )  # fmt: skip


def test_phase_step_has_no_participant() -> None:
    with pytest.raises(ValidationError, match="no participant"):
        RunStep.begin_phase_scoped(
            step_id=STEP_ID, run_id=RUN_ID, sequence=0, kind=StepKind.PHASE,
            phase_key="diag", participant_key="cfo", now=T0,
        )  # fmt: skip


def test_phase_step_begins_without_parts() -> None:
    step = RunStep.begin_phase_scoped(
        step_id=STEP_ID, run_id=RUN_ID, sequence=9, kind=StepKind.PHASE,
        phase_key="diag", now=T0,
    )  # fmt: skip
    assert step.idempotency_key == f"{RUN_ID}:diag:phase"
    assert step.participant_key is None


def test_phase_scoped_begin_rejects_loop_kinds() -> None:
    with pytest.raises(ValidationError, match="sequence"):
        RunStep.begin_phase_scoped(
            step_id=STEP_ID, run_id=RUN_ID, sequence=0, kind=StepKind.TASK,
            phase_key="diag", key_parts=("x",), participant_key="x", now=T0,
        )  # fmt: skip


def test_phase_scoped_begin_checks_sequence_and_clock() -> None:
    with pytest.raises(ValidationError, match="sequence"):
        lens_step(sequence=-1)
    with pytest.raises(ValidationError, match="timezone"):
        RunStep.begin_phase_scoped(
            step_id=STEP_ID, run_id=RUN_ID, sequence=0, kind=StepKind.PHASE,
            phase_key="diag", now=T0.replace(tzinfo=None),
        )  # fmt: skip


@pytest.mark.parametrize("kind", sorted(PHASE_SCOPED_KINDS))
def test_sequence_begin_rejects_graph_kinds(kind: StepKind) -> None:
    with pytest.raises(ValidationError, match="begin_phase_scoped"):
        RunStep.begin(
            step_id=STEP_ID, run_id=RUN_ID, sequence=0, kind=kind,
            workflow_step_key="diag", now=T0, participant_key="x", method_key="y",
        )  # fmt: skip


# --- transitions ----------------------------------------------------------------------------


def test_succeed_with_artifact_finishes_the_step() -> None:
    step = lens_step()

    step.succeed_with_artifact(
        summary="CFO: margem apertada", artifact_id=ARTIFACT_ID, usage=USAGE, now=LATER,
        citations=("doc-1",),
    )  # fmt: skip

    assert step.status is StepStatus.SUCCEEDED
    assert step.artifact_id == ARTIFACT_ID
    assert step.result_summary == "CFO: margem apertada"
    assert step.usage == USAGE
    assert step.citations == ("doc-1",)
    assert step.finished_at == LATER
    assert step.is_finished


def test_succeed_with_artifact_twice_is_invalid() -> None:
    step = lens_step()
    step.succeed_with_artifact(summary="ok", artifact_id=ARTIFACT_ID, usage=USAGE, now=LATER)

    with pytest.raises(InvalidTransitionError):
        step.succeed_with_artifact(summary="ok", artifact_id=ARTIFACT_ID, usage=USAGE, now=LATER)


def test_succeed_with_artifact_checks_summary_size() -> None:
    with pytest.raises(ValidationError, match="summary"):
        lens_step().succeed_with_artifact(
            summary="x" * (MAX_SUMMARY_CHARS + 1), artifact_id=ARTIFACT_ID, usage=USAGE,
            now=LATER,
        )  # fmt: skip


def test_loop_steps_cannot_use_the_graph_transition() -> None:
    task = RunStep.begin(
        step_id=STEP_ID, run_id=RUN_ID, sequence=1, kind=StepKind.TASK,
        workflow_step_key="s1", now=T0, participant_key="a", method_key="m",
    )  # fmt: skip

    with pytest.raises(InvalidTransitionError, match="LENS"):
        task.succeed_with_artifact(summary="ok", artifact_id=ARTIFACT_ID, usage=USAGE, now=LATER)


def test_graph_steps_cannot_use_the_loop_transitions() -> None:
    step = lens_step()

    with pytest.raises(InvalidTransitionError):
        step.succeed_task(
            summary="ok", citations=(), artifact_id=ARTIFACT_ID, usage=USAGE, now=LATER
        )


def test_graph_step_fails_and_retries_like_any_step() -> None:
    step = lens_step()
    step.retry(now=LATER)
    assert step.attempts == 2

    step.fail("llm_error", "timeout", usage=USAGE, now=LATER, summary="lente falhou")

    assert step.status is StepStatus.FAILED
    assert step.error is not None
    assert step.error.reason == "llm_error"
    assert step.result_summary == "lente falhou"
    with pytest.raises(InvalidTransitionError):
        step.retry(now=LATER)


# --- DELIVERABLE (DLV-07) and LENS citations (IN-02) --------------------------------------


def deliverable_step(sequence: int = 30_000) -> RunStep:
    return RunStep.begin_phase_scoped(
        step_id=STEP_ID,
        run_id=RUN_ID,
        sequence=sequence,
        kind=StepKind.DELIVERABLE,
        phase_key=DELIVERABLE_PHASE_KEY,
        now=T0,
    )


def test_deliverable_kind_is_phase_scoped_and_persisted_literal() -> None:
    assert StepKind.DELIVERABLE in PHASE_SCOPED_KINDS
    assert StepKind.DELIVERABLE.value == "DELIVERABLE"


def test_deliverable_step_is_keyed_by_the_synthetic_phase() -> None:
    step = deliverable_step()

    assert step.idempotency_key == f"{RUN_ID}:__deliverable__:deliverable"
    assert step.workflow_step_key == "__deliverable__"
    assert step.participant_key is None
    assert step.is_phase_scoped

    step.succeed_with_artifact(
        summary="Entregável", artifact_id=ARTIFACT_ID, usage=USAGE, now=LATER
    )

    assert step.status is StepStatus.SUCCEEDED
    assert step.artifact_id == ARTIFACT_ID
    assert step.citations == ()


@pytest.mark.parametrize(
    ("phase_key", "parts", "message"),
    [
        ("sintese", (), "__deliverable__"),
        (DELIVERABLE_PHASE_KEY, ("x",), "no parts"),
    ],
)
def test_deliverable_key_is_checked(
    phase_key: str, parts: tuple[str | int, ...], message: str
) -> None:
    with pytest.raises(ValidationError, match=message):
        phase_idempotency_key(RUN_ID, phase_key=phase_key, kind=StepKind.DELIVERABLE, parts=parts)


def test_deliverable_step_has_no_participant() -> None:
    with pytest.raises(ValidationError, match="no participant"):
        RunStep.begin_phase_scoped(
            step_id=STEP_ID, run_id=RUN_ID, sequence=0, kind=StepKind.DELIVERABLE,
            phase_key=DELIVERABLE_PHASE_KEY, participant_key="cfo", now=T0,
        )  # fmt: skip


def test_lens_citable_refs_is_the_union_of_the_succeeded_lenses() -> None:
    first = lens_step("cfo", sequence=1)
    first.succeed_with_artifact(
        summary="a", artifact_id=ARTIFACT_ID, usage=USAGE, now=LATER,
        citations=("setor/a.md", "a.md"),
    )  # fmt: skip
    second = lens_step("cmo", sequence=2)
    second.succeed_with_artifact(
        summary="b", artifact_id=ARTIFACT_ID, usage=USAGE, now=LATER,
        citations=("setor/b.md", "b.md", "a.md"),
    )  # fmt: skip
    running = lens_step("cto", sequence=3)
    running.citations = ("nao/conta.md",)
    phase = RunStep.begin_phase_scoped(
        step_id=STEP_ID, run_id=RUN_ID, sequence=9, kind=StepKind.PHASE,
        phase_key="diagnostico", now=T0,
    )  # fmt: skip
    phase.succeed_with_artifact(
        summary="p", artifact_id=ARTIFACT_ID, usage=USAGE, now=LATER, citations=("x.md",)
    )

    assert lens_citable_refs([first, second, running, phase]) == {
        "setor/a.md",
        "a.md",
        "setor/b.md",
        "b.md",
    }
    assert lens_citable_refs([]) == frozenset()

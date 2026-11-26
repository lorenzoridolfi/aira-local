"""Domain rules of the canvas session actions (wave 2, RT-01..RT-05): rerun and rename of a
run, reopening a step cut by the failure, the chat context/history and the reader's slice."""

from collections.abc import Callable
from datetime import timedelta

import pytest

from app.modules.orchestration.domain.chat import (
    ChatMessage,
    ChatRole,
    chat_context,
    chat_history,
    chat_passage_section,
    chat_question,
)
from app.modules.orchestration.domain.run import FailureReason, Run, RunStatus, Usage
from app.modules.orchestration.domain.session_material import reader_slice_ref, slice_title
from app.modules.orchestration.domain.session_stream import SessionPhase
from app.modules.orchestration.domain.session_summary import challenge_from_input
from app.modules.orchestration.domain.step import RunStep, StepKind, StepStatus
from app.shared.domain.errors import InvalidTransitionError, ValidationError

from .conftest import OWNER, RUN_ID, T0, make_run, running_run

LATER = T0 + timedelta(seconds=5)
RERUN_AT = T0 + timedelta(minutes=1)


def failed_run() -> Run:
    run = running_run()
    run.fail(FailureReason.UNRECOVERABLE_ERROR, "boom", now=LATER)
    return run


def cancelled_run() -> Run:
    run = running_run()
    run.cancel(now=LATER)
    return run


# ── Run.requeue_for_rerun (RT-05) ───────────────────────────────────────────


def test_a_failed_run_goes_back_to_the_queue_clean() -> None:
    run = failed_run()
    version = run.version

    run.requeue_for_rerun(now=RERUN_AT)

    assert run.status is RunStatus.QUEUED
    assert run.error is None and run.finished_at is None
    assert run.lease_owner is None and run.lease_expires_at is None
    assert run.updated_at == RERUN_AT
    assert run.version == version  # the repository bumps it
    assert not run.is_terminal


def test_a_requeued_run_starts_again() -> None:
    run = failed_run()
    run.requeue_for_rerun(now=RERUN_AT)

    run.start(owner=OWNER, lease_expires_at=RERUN_AT + timedelta(minutes=2), now=RERUN_AT)

    assert run.status is RunStatus.RUNNING


@pytest.mark.parametrize(
    "status", ["queued", "running", "waiting", "paused", "completed", "cancelled"]
)
def test_only_failed_runs_can_be_rerun(status: str) -> None:
    """A cancelled session is final (CAN-02): only an ``error`` one is rerun."""
    run = make_run()
    if status != "queued":
        run.start(owner=OWNER, lease_expires_at=LATER, now=T0)
    if status == "waiting":
        run.wait_for_human(now=LATER)
    if status == "paused":
        run.pause(now=LATER)
    if status == "completed":
        run.complete(now=LATER)
    if status == "cancelled":
        run.cancel(now=LATER)
    before = run.status

    with pytest.raises(InvalidTransitionError, match="cannot rerun"):
        run.requeue_for_rerun(now=RERUN_AT)
    assert run.status is before


# ── Run.rename_challenge (RT-03) ────────────────────────────────────────────


@pytest.mark.parametrize("make", [make_run, running_run, failed_run, cancelled_run])
def test_rename_rewrites_the_challenge_in_any_status(make: Callable[[], Run]) -> None:
    run = make()
    status = run.status

    run.rename_challenge("  Novo desafio  ", now=RERUN_AT)

    assert run.input == {"briefing": "x", "challenge": "Novo desafio"}
    assert challenge_from_input(run.input) == "Novo desafio"
    assert run.status is status
    assert run.updated_at == RERUN_AT


def test_rename_refuses_a_blank_challenge() -> None:
    run = make_run(input={"challenge": "antigo"})

    with pytest.raises(ValidationError):
        run.rename_challenge("   ", now=RERUN_AT)
    assert run.input == {"challenge": "antigo"}


# ── RunStep.reopen_for_rerun ────────────────────────────────────────────────


def lens_step() -> RunStep:
    return RunStep.begin_phase_scoped(
        step_id=RUN_ID,
        run_id=RUN_ID,
        sequence=3,
        kind=StepKind.LENS,
        phase_key="divergir",
        now=T0,
        key_parts=("estrategia", "estrategista"),
        participant_key="estrategista",
    )


def test_a_failed_step_is_reopened_and_keeps_its_attempts() -> None:
    step = lens_step()
    step.fail("run_not_running", "run left RUNNING", usage=Usage.zero(), now=LATER)

    step.reopen_for_rerun()

    assert step.status is StepStatus.RUNNING
    assert step.error is None and step.finished_at is None
    assert step.attempts == 1
    step.retry(now=RERUN_AT)  # what the engine does with a step left RUNNING
    assert step.attempts == 2


def test_only_a_failed_step_is_reopened() -> None:
    step = lens_step()

    with pytest.raises(InvalidTransitionError, match="expected FAILED"):
        step.reopen_for_rerun()


# ── chat (RT-01) ────────────────────────────────────────────────────────────


def phase(name: str, text: str) -> SessionPhase:
    return SessionPhase(phase_id=name, name=name, primitive="", text=text, contributors=())


def test_chat_context_is_the_phases_markdown_else_the_readout() -> None:
    phases = (phase("Enquadrar", "Texto 1"), phase("Síntese", "Texto 2"))

    assert chat_context(phases, "<html>") == "## Enquadrar\nTexto 1\n\n## Síntese\nTexto 2"
    assert chat_context((), "readout") == "readout"
    assert chat_context((), "") == ""


def test_chat_history_is_one_role_line_per_message() -> None:
    messages = (
        ChatMessage(ChatRole.USER, "qual venceu?"),
        ChatMessage(ChatRole.ASSISTANT, "o limite."),
    )

    assert chat_history(messages) == "user: qual venceu?\nassistant: o limite."
    assert chat_history(()) == ""


def test_a_passage_section_is_its_headings_or_the_deliverable() -> None:
    """CHR-02: the ``section_path`` of a passage, joined; empty when cut before any heading."""
    assert chat_passage_section(("Priorização", "Vencedora")) == "Priorização \u203a Vencedora"
    assert chat_passage_section(()) == "Entregável"


def test_chat_question_is_stripped_and_never_blank() -> None:
    assert chat_question("  Qual o passo?  ") == "Qual o passo?"
    with pytest.raises(ValidationError, match="pergunta vazia"):
        chat_question(" \n ")


# ── knowledge (RT-02) ───────────────────────────────────────────────────────


def test_slice_title_is_the_first_heading() -> None:
    assert slice_title("---\nsources: x\n---\n# Estrutura e regulação  \n\nTexto") == (
        "Estrutura e regulação"
    )
    assert slice_title("Sem título\n## Sub") == ""


@pytest.mark.parametrize(
    ("dossier", "filename"),
    [("", "a.md"), ("d", ""), ("d", "a/b.md"), ("d", "a\\b.md"), (".d", "a.md"), ("d", ".a")],
)
def test_reader_slice_ref_refuses_a_bad_segment(dossier: str, filename: str) -> None:
    assert reader_slice_ref(dossier, filename) is None


def test_reader_slice_ref_is_the_catalog_ref() -> None:
    assert reader_slice_ref("setor-financeiro", "tendencias.md") == "setor-financeiro/tendencias.md"

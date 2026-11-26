"""The session gate texts (HITL-05, HITL-07)."""

import pytest

from app.modules.orchestration.domain.human import (
    GATE_APPROVED,
    compose_gate_answer,
    gate_adjustment,
    gate_kind,
    gate_question,
)


@pytest.mark.parametrize(
    ("gate", "kind"),
    [
        ("framing", "framing"),
        ("winner", "winner"),
        ("Briefing aprovado", "review"),
        (None, "review"),
    ],
)
def test_gate_kind(gate: str | None, kind: str) -> None:
    assert gate_kind(gate) == kind


def test_compose_gate_answer_winner_then_adjustment() -> None:
    answer = compose_gate_answer(adjustment="  Foque em PMEs. ", winner=" Conceito B ")
    assert answer == "Vencedora confirmada pelo facilitador: Conceito B.\nFoque em PMEs."
    assert gate_adjustment(answer) == answer


def test_plain_approval_adds_nothing_to_the_prior() -> None:
    answer = compose_gate_answer(adjustment=" ", winner=None)
    assert answer == GATE_APPROVED
    assert gate_adjustment(answer) is None
    assert gate_adjustment(None) is None


def test_gate_question_names_the_phase() -> None:
    assert gate_question("Setup & Enquadramento") == (
        "Revise a fase Setup & Enquadramento antes de seguir."
    )

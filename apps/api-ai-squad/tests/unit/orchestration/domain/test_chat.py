"""Chat intent, moment and the fixed answers of the context card (CTX-04, CTX-12..14, AD-15)."""

import pytest

from app.modules.orchestration.domain.chat import (
    CONTEXT_CARD_ANSWER,
    MOMENT_CHANGED_ANSWER,
    ChatIntent,
    ChatMessage,
    ChatReply,
    ChatRole,
    accepted_ahead_answer,
    accepted_from_start_answer,
    accepted_redo_answer,
    chat_moment,
)
from app.modules.orchestration.domain.run import RunEngineKind, RunStatus

from .conftest import make_run


def test_intents_are_the_wire_words() -> None:
    assert [intent.value for intent in ChatIntent] == ["pergunta", "contexto_novo"]


def test_a_message_without_intent_nor_effect_is_the_old_one() -> None:
    message = ChatMessage(ChatRole.USER, "oi")

    assert message.intent is None
    assert message.effect is None


def test_a_reply_defaults_to_a_question_without_moment() -> None:
    reply = ChatReply(answer="x")

    assert (reply.intent, reply.moment, reply.effect) == (ChatIntent.PERGUNTA, None, None)


@pytest.mark.parametrize(
    ("status", "moment"),
    [
        (RunStatus.QUEUED, "rodando"),
        (RunStatus.RUNNING, "rodando"),
        (RunStatus.REWINDING, "rodando"),
        (RunStatus.PAUSED, "pausada"),
        (RunStatus.WAITING_HUMAN, None),
        (RunStatus.COMPLETED, None),
        (RunStatus.FAILED, None),
        (RunStatus.CANCELLED, None),
    ],
)
def test_chat_moment_of_a_graph_run(status: RunStatus, moment: str | None) -> None:
    run = make_run(engine=RunEngineKind.GRAPH)
    run.status = status

    assert chat_moment(run) == moment


@pytest.mark.parametrize("status", list(RunStatus))
def test_a_loop_run_has_no_moment(status: RunStatus) -> None:
    run = make_run(engine=RunEngineKind.LOOP)
    run.status = status

    assert chat_moment(run) is None


def test_fixed_texts() -> None:
    assert CONTEXT_CARD_ANSWER == "Recebi um contexto novo. Até onde ele vale?"
    assert MOMENT_CHANGED_ANSWER == (
        "A sessão mudou de estado enquanto você escolhia. Mande o contexto de novo."
    )


@pytest.mark.parametrize(
    ("number", "name", "expected"),
    [
        (
            2,
            "Concorrentes",
            "Anotado. Entra a partir da fase 2 (Concorrentes); a fase 1 fica como está.",
        ),
        (
            3,
            "Priorização",
            "Anotado. Entra a partir da fase 3 (Priorização); as fases 1 e 2 ficam como estão.",
        ),
        (5, "Plano", "Anotado. Entra a partir da fase 5 (Plano); as fases 1 a 4 ficam como estão."),
        (None, None, "Anotado. Entra no entregável; as fases ficam como estão."),
        (1, "Diagnóstico", "Anotado. Entra desde a fase 1 (Diagnóstico)."),
    ],
)
def test_accepted_ahead_answer(number: int | None, name: str | None, expected: str) -> None:
    assert accepted_ahead_answer(number, name) == expected


def test_accepted_redo_answer() -> None:
    assert accepted_redo_answer(2, "Análise de concorrentes") == (
        "Refazendo desde a fase 2 (Análise de concorrentes) com o contexto novo."
    )


def test_accepted_from_start_answer() -> None:
    assert (
        accepted_from_start_answer("Diagnóstico") == "Anotado. Entra desde a fase 1 (Diagnóstico)."
    )

"""Follow-up chat of a session (RT-01): the client asks about what the session produced.

Port of the live legacy chat (v1: ``apps/api-ai-squad/src/routes/sessions.py:632-681`` and
``engine/runner.py::CrewRunner.answer``). The rules here are the legacy ones:

- the context is the markdown of the session phases, ``## {name}\\n{text}`` joined by a blank
  line, with no ceiling; the readout is the fallback only when there is no phase (the readout
  may be the deliverable's HTML, which would pollute the prompt);
- the history is one ``role: text`` line per stored message, oldest first;
- messages are stored in ``ordinal`` order, ``user`` then ``assistant``, only once the answer
  exists (``orch_chat``, unique ``(run_id, ordinal)``).

In the ``rag`` mode (spec ``api-ai-squad-v4-chat-do-entregavel-rag``) the context is the best
passages of the session's deliverable instead, each labelled with its section (CHR-02).

With the session in course (spec ``api-ai-squad-v4-pausar-sessao``, CTX-*, AD-12..AD-15) a
message is either a question (:attr:`ChatIntent.PERGUNTA`, answered as above) or new context
(:attr:`ChatIntent.CONTEXTO_NOVO`, answered with the choice card). An assistant message may
record that intent and the ``effect`` the front rebuilds the card from (``orch_chat.intent`` /
``orch_chat.effect``). The fixed answers of the card flow live here.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum

from app.shared.domain.errors import ValidationError

from .json_types import JsonObject
from .run import Run, RunEngineKind, RunStatus
from .session_stream import SessionPhase

EMPTY_QUESTION = "pergunta vazia"
PASSAGE_SECTION_SEPARATOR = " \u203a "
"""Between the headings of a passage's section: a single right-pointing angle quote."""
DELIVERABLE_SECTION = "Entregável"
"""The section of a passage cut before any heading of the indexed deliverable."""


CONTEXT_CARD_ANSWER = "Recebi um contexto novo. Até onde ele vale?"
"""The assistant's answer that comes with the choice card (AD-15, CTX-04)."""
MOMENT_CHANGED_ANSWER = "A sessão mudou de estado enquanto você escolhia. Mande o contexto de novo."
"""What the card says when the choice arrives too late (CTX-14)."""
MOMENT_RUNNING = "rodando"
MOMENT_PAUSED = "pausada"


class ChatRole(StrEnum):
    USER = "user"
    ASSISTANT = "assistant"


class ChatIntent(StrEnum):
    """Where a message goes (D-9): the two destinations of the classifier (AD-12)."""

    PERGUNTA = "pergunta"
    CONTEXTO_NOVO = "contexto_novo"


@dataclass(frozen=True, slots=True)
class ChatMessage:
    role: ChatRole
    text: str
    #: The message's destination, recorded on the assistant's answer (AD-14).
    intent: ChatIntent | None = None
    #: What the answer did (``escolha_contexto``/``contexto``), for the front to rebuild it.
    effect: JsonObject | None = None


@dataclass(frozen=True, slots=True)
class ChatReply:
    """The answer of ``POST /chat`` (AD-15): ``{answer, destino, momento, efeito}``."""

    answer: str
    intent: ChatIntent = ChatIntent.PERGUNTA
    moment: str | None = None
    effect: JsonObject | None = None


_MOMENTS = {
    RunStatus.QUEUED: MOMENT_RUNNING,
    RunStatus.RUNNING: MOMENT_RUNNING,
    RunStatus.REWINDING: MOMENT_RUNNING,
    RunStatus.PAUSED: MOMENT_PAUSED,
}


def chat_moment(run: Run) -> str | None:
    """The session's moment for the chat (AD-15): ``rodando`` (``QUEUED``/``RUNNING``/
    ``REWINDING``), ``pausada`` (``PAUSED``), else ``None``. Only the ``graph`` engine has
    phases to take new context, so a ``loop`` run is always ``None`` (no classification)."""
    if run.engine is not RunEngineKind.GRAPH:
        return None
    return _MOMENTS.get(run.status)


def accepted_ahead_answer(phase_number: int | None, phase_name: str | None) -> str:
    """The confirmation of "Só dali em diante" (CTX-12): from the 1-based phase
    ``phase_number`` on, or only the deliverable when ``phase_number`` is ``None``."""
    if phase_number is None:
        return "Anotado. Entra no entregável; as fases ficam como estão."
    if phase_number <= 1:
        return accepted_from_start_answer(phase_name or "")
    head = f"Anotado. Entra a partir da fase {phase_number} ({phase_name})"
    if phase_number == 2:
        return f"{head}; a fase 1 fica como está."
    if phase_number == 3:
        return f"{head}; as fases 1 e 2 ficam como estão."
    return f"{head}; as fases 1 a {phase_number - 1} ficam como estão."


def accepted_redo_answer(phase_number: int, phase_name: str) -> str:
    """The confirmation of "Refazer" from the 1-based phase ``phase_number`` (CTX-12)."""
    return f"Refazendo desde a fase {phase_number} ({phase_name}) com o contexto novo."


def accepted_from_start_answer(phase_name: str) -> str:
    """The confirmation of new context with the session still queued (CTX-13)."""
    return f"Anotado. Entra desde a fase 1 ({phase_name})."


def chat_question(question: str) -> str:
    """The question as asked, stripped; a blank one is refused (legacy 422)."""
    value = question.strip()
    if not value:
        raise ValidationError(EMPTY_QUESTION)
    return value


def chat_context(phases: Sequence[SessionPhase], readout: str) -> str:
    """The session result the model reads: the phases' markdown, else the readout."""
    return "\n\n".join(f"## {phase.name}\n{phase.text}" for phase in phases) or readout


def chat_passage_section(section_path: Sequence[str]) -> str:
    """The section a passage came from (CHR-02): its headings joined by
    :data:`PASSAGE_SECTION_SEPARATOR`, or
    ``Entregável`` when it has none."""
    return PASSAGE_SECTION_SEPARATOR.join(section_path) or DELIVERABLE_SECTION


def chat_history(messages: Sequence[ChatMessage]) -> str:
    """The conversation so far, one ``role: text`` line per message (``""`` when empty)."""
    return "\n".join(f"{message.role.value}: {message.text}" for message in messages)

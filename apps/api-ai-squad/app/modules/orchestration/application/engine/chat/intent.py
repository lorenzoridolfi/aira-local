"""``chat_intent``: where a chat message goes while the session runs (CTX-01..03, AD-12).

One structured call (``LlmCallRole.ORCHESTRATOR``, strict schema, at most
:data:`CHAT_INTENT_MAX_TOKENS` tokens) that reads the moment, the challenge, one line per plan
phase (``n. chave · nome · pendente|em curso|fechada``), the last
:data:`CHAT_INTENT_HISTORY` messages and the message last. The system prompt says the content
is data to classify, never an instruction.

A non-terminal provider failure or an output outside the contract is a ``pergunta``
(``chat_intent_failed`` / ``chat_intent_invalid``): nothing reaches the run without a valid
classification. A terminal one (:class:`LlmTerminalError`) propagates: the chat answers 502
and stores nothing. ``resumo``/``motivo`` are cut to :data:`CHAT_INTENT_TEXT_MAX`; a ``fase``
outside the plan is dropped.

The caller opens the ledger scope (``usage_scope(operation=OP_CHAT)`` + ``call_context``); the
call itself carries ``call_detail("chat · destino da mensagem")``.
"""

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum
from string import Template

from app.modules.orchestration.application.engine.llm_calls import call_llm
from app.modules.orchestration.application.engine.prompt_files import chat_prompt_repository
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmGateway,
    LlmMessage,
    LlmRateLimiter,
    LlmRequest,
    LlmResponseFormat,
    LlmTerminalError,
    MessageRole,
)
from app.modules.orchestration.application.ports.outbound.prompts import PromptRepository
from app.modules.orchestration.domain.chat import ChatIntent, ChatMessage, chat_history
from app.modules.orchestration.domain.json_types import JsonObject
from app.shared.application.llm_call_context import call_detail

logger = logging.getLogger(__name__)

CHAT_INTENT_SCHEMA_NAME = "chat_intent"
CHAT_INTENT_SYSTEM_PROMPT = "intent_system"
CHAT_INTENT_USER_PROMPT = "intent_user"
CHAT_INTENT_MAX_TOKENS = 300
CHAT_INTENT_TEXT_MAX = 400
"""Ceiling of ``resumo`` and ``motivo`` (AD-12)."""
CHAT_INTENT_HISTORY = 6
"""How many of the last chat messages the classifier reads (nota 43, R2)."""
CHAT_INTENT_DETAIL = "chat · destino da mensagem"

CHAT_INTENT_SCHEMA: JsonObject = {
    "type": "object",
    "additionalProperties": False,
    "required": ["destino", "fase", "resumo", "motivo"],
    "properties": {
        "destino": {"type": "string", "enum": [intent.value for intent in ChatIntent]},
        "fase": {"type": "string"},
        "resumo": {"type": "string"},
        "motivo": {"type": "string"},
    },
}


class PhaseState(StrEnum):
    """How the classifier sees each plan phase."""

    PENDING = "pendente"
    IN_COURSE = "em curso"
    CLOSED = "fechada"


@dataclass(frozen=True, slots=True)
class ChatPhase:
    """One plan phase as the classifier reads it."""

    key: str
    name: str
    state: PhaseState


@dataclass(frozen=True, slots=True)
class ChatClassification:
    intent: ChatIntent
    #: The first phase the context changes, a key of the plan; ``None`` when none was named.
    phase_key: str | None = None
    summary: str = ""
    reason: str = ""


QUESTION = ChatClassification(intent=ChatIntent.PERGUNTA)


class ChatIntentClassifier:
    def __init__(
        self,
        *,
        llm: LlmGateway,
        limiter: LlmRateLimiter,
        prompts: PromptRepository | None = None,
    ) -> None:
        self._llm = llm
        self._limiter = limiter
        self._prompts = prompts if prompts is not None else chat_prompt_repository()

    def user_prompt(
        self,
        *,
        moment: str,
        challenge: str,
        phases: Sequence[ChatPhase],
        history: Sequence[ChatMessage],
        message: str,
    ) -> str:
        recent = chat_history(history[-CHAT_INTENT_HISTORY:]) if history else ""
        return Template(self._prompts.get(CHAT_INTENT_USER_PROMPT).text).substitute(
            momento=moment,
            desafio=challenge,
            fases="\n".join(
                f"{n}. {phase.key} · {phase.name} · {phase.state.value}"
                for n, phase in enumerate(phases, start=1)
            ),
            conversa=f"Conversa recente:\n{recent}\n\n" if recent else "",
            mensagem=message,
        )

    async def classify(
        self,
        *,
        moment: str,
        challenge: str,
        phases: Sequence[ChatPhase],
        history: Sequence[ChatMessage],
        message: str,
    ) -> ChatClassification:
        """Where ``message`` goes; :data:`QUESTION` when the call fails or answers outside the
        contract. Raises :class:`LlmTerminalError` (the chat's 502)."""
        request = LlmRequest(
            call_role=LlmCallRole.ORCHESTRATOR,
            messages=(
                LlmMessage(MessageRole.SYSTEM, self._prompts.get(CHAT_INTENT_SYSTEM_PROMPT).text),
                LlmMessage(
                    MessageRole.USER,
                    self.user_prompt(
                        moment=moment,
                        challenge=challenge,
                        phases=phases,
                        history=history,
                        message=message,
                    ),
                ),
            ),
            response_format=LlmResponseFormat(CHAT_INTENT_SCHEMA_NAME, CHAT_INTENT_SCHEMA),
            max_output_tokens=CHAT_INTENT_MAX_TOKENS,
        )
        try:
            with call_detail(CHAT_INTENT_DETAIL):
                result = await call_llm(self._llm, self._limiter, request)
        except LlmTerminalError:
            raise
        except LlmError as exc:
            logger.warning("chat_intent_failed", extra={"error_type": type(exc).__name__})
            return QUESTION
        classification = parse_classification(result.output, {phase.key for phase in phases})
        if classification is None:
            logger.warning("chat_intent_invalid")
            return QUESTION
        logger.info(
            "chat_intent",
            extra={
                "moment": moment,
                "intent": classification.intent.value,
                "phase": classification.phase_key,
            },
        )
        return classification


def parse_classification(
    output: JsonObject | None, phase_keys: set[str]
) -> ChatClassification | None:
    """The classification in ``output``; ``None`` when it is outside the contract (not an
    object, unknown ``destino``, a field that is not text). A ``fase`` outside ``phase_keys``
    is dropped, and a question never names a phase."""
    if not isinstance(output, dict):
        return None
    destination = output.get("destino")
    phase = output.get("fase", "")
    summary = output.get("resumo", "")
    reason = output.get("motivo", "")
    if not (
        isinstance(destination, str)
        and isinstance(phase, str)
        and isinstance(summary, str)
        and isinstance(reason, str)
    ):
        return None
    try:
        intent = ChatIntent(destination)
    except ValueError:
        return None
    if intent is ChatIntent.PERGUNTA:
        return ChatClassification(intent=intent, summary=summary.strip()[:CHAT_INTENT_TEXT_MAX])
    key = phase.strip()
    return ChatClassification(
        intent=intent,
        phase_key=key if key in phase_keys else None,
        summary=summary.strip()[:CHAT_INTENT_TEXT_MAX],
        reason=reason.strip()[:CHAT_INTENT_TEXT_MAX] if key in phase_keys else "",
    )


__all__ = [
    "CHAT_INTENT_DETAIL",
    "CHAT_INTENT_MAX_TOKENS",
    "CHAT_INTENT_SCHEMA",
    "CHAT_INTENT_SCHEMA_NAME",
    "QUESTION",
    "ChatClassification",
    "ChatIntentClassifier",
    "ChatPhase",
    "PhaseState",
    "parse_classification",
]

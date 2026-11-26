"""Structured-output contracts of the engine (FONTE §6, §12).

Every schema here is valid for Structured Outputs in ``strict`` mode: each object lists all
of its properties in ``required`` and sets ``additionalProperties: false``; optional values
are expressed as a ``[type, "null"]`` union. The parsers turn the decoded JSON into domain
values and reject anything the schema should have prevented, so a provider that ignores the
schema cannot slip a malformed decision past the engine.
"""

from dataclasses import dataclass

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmResponseFormat,
    LlmTool,
)
from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.errors import InvalidDecisionError
from app.modules.orchestration.domain.json_types import JsonObject, JsonValue
from app.modules.orchestration.domain.step import MAX_SUMMARY_CHARS
from app.shared.domain.errors import ValidationError

SEARCH_DOSSIER_TOOL_NAME = "search_dossier"
_ELLIPSIS = "…"


def _nullable_string(description: str) -> JsonObject:
    return {"type": ["string", "null"], "description": description}


ORCHESTRATOR_DECISION_FORMAT = LlmResponseFormat(
    name="orchestrator_decision",
    schema={
        "type": "object",
        "properties": {
            "action": {
                "type": "string",
                "enum": [action.value for action in DecisionAction],
                "description": "Próxima ação do run.",
            },
            "participant_key": _nullable_string(
                "Participante que executa a tarefa (apenas em DELEGATE)."
            ),
            "method_key": _nullable_string("Método do participante (apenas em DELEGATE)."),
            "instructions": _nullable_string(
                "Instruções da tarefa (DELEGATE) ou pergunta ao humano (REQUEST_HUMAN)."
            ),
            "dossier_ids": {
                "type": "array",
                "items": {"type": "integer"},
                "description": "Dossiês do run que a tarefa pode consultar.",
            },
            "rationale": {"type": "string", "description": "Justificativa curta da decisão."},
        },
        "required": [
            "action",
            "participant_key",
            "method_key",
            "instructions",
            "dossier_ids",
            "rationale",
        ],
        "additionalProperties": False,
    },
)


def _optional_str(payload: JsonObject, name: str) -> str | None:
    value = payload.get(name)
    if value is None or isinstance(value, str):
        return value
    raise InvalidDecisionError(f"Field '{name}' must be a string or null.")


def parse_decision(output: JsonObject) -> OrchestratorDecision:
    """Convert the orchestrator's structured output into an :class:`OrchestratorDecision`.

    Raises :class:`InvalidDecisionError` (its message goes back to the LLM on the retry).
    """
    raw_action = output.get("action")
    try:
        action = DecisionAction(raw_action) if isinstance(raw_action, str) else None
    except ValueError:
        action = None
    if action is None:
        allowed = ", ".join(a.value for a in DecisionAction)
        raise InvalidDecisionError(f"Field 'action' must be one of: {allowed}.")

    raw_ids = output.get("dossier_ids", [])
    if not isinstance(raw_ids, list) or not all(
        isinstance(item, int) and not isinstance(item, bool) for item in raw_ids
    ):
        raise InvalidDecisionError("Field 'dossier_ids' must be a list of integers.")
    dossier_ids = tuple(item for item in raw_ids if isinstance(item, int))

    rationale = output.get("rationale", "")
    if not isinstance(rationale, str):
        raise InvalidDecisionError("Field 'rationale' must be a string.")

    return OrchestratorDecision(
        action=action,
        rationale=rationale,
        participant_key=_optional_str(output, "participant_key"),
        method_key=_optional_str(output, "method_key"),
        instructions=_optional_str(output, "instructions"),
        dossier_ids=dossier_ids,
    )


def participant_output_format(method_output_schema: JsonObject) -> LlmResponseFormat:
    """The envelope every participant must answer with: the method's ``result`` plus a
    ``summary`` for the orchestrator and the ``citations`` (chunk ids) it relied on."""
    return LlmResponseFormat(
        name="participant_output",
        schema={
            "type": "object",
            "properties": {
                "result": method_output_schema,
                "summary": {
                    "type": "string",
                    "description": (
                        f"Resumo do resultado para o orquestrador, até {MAX_SUMMARY_CHARS} "
                        "caracteres."
                    ),
                },
                "citations": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Ids dos trechos de dossiê usados no resultado.",
                },
            },
            "required": ["result", "summary", "citations"],
            "additionalProperties": False,
        },
    )


@dataclass(frozen=True, slots=True)
class ParticipantOutput:
    result: JsonObject
    summary: str
    citations: tuple[str, ...]


def _truncate(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    return text[: limit - len(_ELLIPSIS)] + _ELLIPSIS


def parse_participant_output(output: JsonObject) -> ParticipantOutput:
    """Split the participant envelope. ``result`` is checked against the method schema by
    the ``SchemaValidator`` afterwards; here only the envelope shape is enforced.

    A summary longer than the limit is truncated instead of rejected: the length cannot be
    enforced by a strict schema and a retry would cost a whole LLM call.
    """
    result = output.get("result")
    if not isinstance(result, dict):
        raise ValidationError("Field 'result' must be a JSON object.")
    summary = output.get("summary")
    if not isinstance(summary, str):
        raise ValidationError("Field 'summary' must be a string.")
    citations = output.get("citations")
    if not isinstance(citations, list) or not all(isinstance(c, str) for c in citations):
        raise ValidationError("Field 'citations' must be a list of strings.")
    unique = tuple(dict.fromkeys(c for c in citations if isinstance(c, str)))
    return ParticipantOutput(
        result=result, summary=_truncate(summary, MAX_SUMMARY_CHARS), citations=unique
    )


SEARCH_DOSSIER_TOOL = LlmTool(
    name=SEARCH_DOSSIER_TOOL_NAME,
    description=(
        "Busca trechos adicionais nos dossiês desta tarefa. Use quando os trechos recebidos "
        "não bastarem. Retorna trechos delimitados por <trecho>."
    ),
    parameters={
        "type": "object",
        "properties": {
            "query": {"type": "string", "description": "Consulta em linguagem natural."},
        },
        "required": ["query"],
        "additionalProperties": False,
    },
)


def parse_search_dossier_arguments(arguments: JsonObject) -> str:
    query: JsonValue = arguments.get("query")
    if not isinstance(query, str) or not query.strip():
        raise ValidationError("search_dossier requires a non-empty 'query' string.")
    return query.strip()

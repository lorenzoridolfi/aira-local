"""The question a paused phase asks the user at its gate (the HITL of the phase).

When a phase stops at its gate, the orchestrator is asked ONE objective question about what the
phase produced, with 2 to 4 concrete options, the first one the recommended. The answer is
validated here (``parse_gate_question``); anything out of the contract makes the gate go on
without a question, never the session fail. The user answers through the approve route: the
canvas turns the options ticked and the free text into the ``adjustment`` the next phases read.

Ported from the gate question of the local fork of the legacy v2 engine (``GateQuestion``), with
the same limits.
"""

from dataclasses import dataclass

from .json_types import JsonObject, JsonValue

GATE_QUESTION_SCHEMA_NAME = "pergunta_do_gate"
MIN_OPTIONS = 2
MAX_OPTIONS = 4
#: Strict response schema of the question (no ``minItems``/``maxItems``: the strict mode of the
#: provider refuses them; :func:`parse_gate_question` checks the range).
GATE_QUESTION_SCHEMA: JsonObject = {
    "type": "object",
    "properties": {
        "prompt": {"type": "string"},
        "multi": {"type": "boolean"},
        "options": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "label": {"type": "string"},
                    "description": {"type": "string"},
                },
                "required": ["id", "label", "description"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["prompt", "multi", "options"],
    "additionalProperties": False,
}


class GateQuestionError(ValueError):
    """The orchestrator's answer is not a valid gate question."""


@dataclass(frozen=True, slots=True)
class GateOption:
    """``id`` is what the answer sends back, ``label`` what the user reads, ``description``
    what changes if it is chosen."""

    id: str
    label: str
    description: str = ""


@dataclass(frozen=True, slots=True)
class GateQuestion:
    prompt: str
    options: tuple[GateOption, ...]
    multi: bool = False

    def to_json(self) -> JsonObject:
        return {
            "prompt": self.prompt,
            "multi": self.multi,
            "options": [
                {"id": o.id, "label": o.label, "description": o.description} for o in self.options
            ],
        }

    @classmethod
    def from_json(cls, data: JsonValue) -> "GateQuestion":
        return parse_gate_question(data)


def parse_gate_question(data: JsonValue) -> GateQuestion:
    """The question in ``data``, or :class:`GateQuestionError` when it breaks the contract:
    blank prompt or label, fewer than 2 or more than 4 options, a repeated ``id``."""
    if not isinstance(data, dict):
        raise GateQuestionError("the gate question is not an object")
    prompt, multi, raw_options = data.get("prompt"), data.get("multi", False), data.get("options")
    if not isinstance(prompt, str) or not prompt.strip():
        raise GateQuestionError("the gate question has no prompt")
    if not isinstance(multi, bool):
        raise GateQuestionError("multi must be a boolean")
    if not isinstance(raw_options, list) or not MIN_OPTIONS <= len(raw_options) <= MAX_OPTIONS:
        raise GateQuestionError(f"a gate question has {MIN_OPTIONS} to {MAX_OPTIONS} options")
    options = tuple(_option(raw) for raw in raw_options)
    if len({o.id for o in options}) != len(options):
        raise GateQuestionError("the gate options repeat an id")
    return GateQuestion(prompt=prompt.strip(), options=options, multi=multi)


def stored_gate_question(content: JsonValue) -> GateQuestion | None:
    """The question kept in the artifact of a gate question step (``{"question": ...}``);
    ``None`` when the generation degraded or the stored content is unreadable."""
    raw = content.get("question") if isinstance(content, dict) else None
    if raw is None:
        return None
    try:
        return parse_gate_question(raw)
    except GateQuestionError:
        return None


def _option(raw: JsonValue) -> GateOption:
    if not isinstance(raw, dict):
        raise GateQuestionError("a gate option is not an object")
    option_id, label, description = raw.get("id"), raw.get("label"), raw.get("description", "")
    if not isinstance(option_id, str) or not option_id.strip():
        raise GateQuestionError("a gate option has no id")
    if not isinstance(label, str) or not label.strip():
        raise GateQuestionError("a gate option has no label")
    if not isinstance(description, str):
        raise GateQuestionError("a gate option description must be text")
    return GateOption(id=option_id.strip(), label=label.strip(), description=description.strip())


__all__ = [
    "GATE_QUESTION_SCHEMA",
    "GATE_QUESTION_SCHEMA_NAME",
    "MAX_OPTIONS",
    "MIN_OPTIONS",
    "GateOption",
    "GateQuestion",
    "GateQuestionError",
    "parse_gate_question",
    "stored_gate_question",
]

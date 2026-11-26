"""Catalog entities: the agents of the squad (participants) and their tasks (methods).

Mapping to ``ai_crew`` (decisions C-1, C-3, C-4): ``Participant`` is an ``expert_version``
(``key`` = ``expert.slug``), ``Method`` a ``method_version`` (``key`` = ``method.slug``).
Identifiers are the ``BIGINT`` version ids. ``uses_dossier`` is stored per expert in the
database and copied to each of its methods by the mapper.
"""

from dataclasses import dataclass

from app.shared.domain.errors import NotFoundError, ValidationError

from .json_types import JsonObject

# Used when a method has no output schema registered (decision C-4). Compatible with
# Structured Outputs in strict mode: every property required, no extra properties.
DEFAULT_OUTPUT_SCHEMA: JsonObject = {
    "type": "object",
    "properties": {"text": {"type": "string", "description": "Resultado da tarefa."}},
    "required": ["text"],
    "additionalProperties": False,
}


@dataclass(frozen=True, slots=True)
class Method:
    id: int
    key: str
    name: str
    description: str
    instructions: str
    output_schema: JsonObject
    uses_dossier: bool

    def __post_init__(self) -> None:
        if not self.key.strip():
            raise ValidationError("method key must not be blank")
        if self.output_schema.get("type") != "object":
            raise ValidationError(f"method {self.key}: output_schema must be a JSON object schema")


@dataclass(frozen=True, slots=True)
class Participant:
    id: int
    key: str
    version: int
    name: str
    description: str
    system_prompt: str
    max_tool_calls: int
    methods: tuple[Method, ...]

    def __post_init__(self) -> None:
        if not self.key.strip():
            raise ValidationError("participant key must not be blank")
        if self.max_tool_calls < 0:
            raise ValidationError(f"participant {self.key}: max_tool_calls must be >= 0")
        keys = [method.key for method in self.methods]
        if len(set(keys)) != len(keys):
            raise ValidationError(f"participant {self.key} has duplicated method keys")

    def has_method(self, key: str) -> bool:
        return any(method.key == key for method in self.methods)

    def method(self, key: str) -> Method:
        for method in self.methods:
            if method.key == key:
                return method
        raise NotFoundError(f"participant {self.key} has no method {key}")

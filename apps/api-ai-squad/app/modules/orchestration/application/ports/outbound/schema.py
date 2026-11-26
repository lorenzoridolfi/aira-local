"""JSON Schema validation port."""

from typing import Protocol

from app.modules.orchestration.domain.json_types import JsonObject, JsonValue


class SchemaValidator(Protocol):
    def validate(self, instance: JsonValue, schema: JsonObject) -> list[str]:
        """Human-readable validation errors; an empty list means ``instance`` is valid."""
        ...

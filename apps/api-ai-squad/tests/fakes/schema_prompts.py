"""Small JSON Schema validator and an in-memory prompt repository.

The validator covers the subset used by strict Structured Outputs (object/array/primitive
types, ``properties``, ``required``, ``additionalProperties: false``, ``items``, ``enum``).
"""

from app.modules.orchestration.application.ports.outbound.prompts import PromptTemplate
from app.modules.orchestration.domain.json_types import JsonObject, JsonValue
from app.shared.domain.errors import NotFoundError

_TYPES: dict[str, tuple[type, ...]] = {
    "object": (dict,),
    "array": (list,),
    "string": (str,),
    "integer": (int,),
    "number": (int, float),
    "boolean": (bool,),
    "null": (type(None),),
}


class SimpleSchemaValidator:
    def validate(self, instance: JsonValue, schema: JsonObject) -> list[str]:
        errors: list[str] = []
        self._check(instance, schema, "$", errors)
        return errors

    def _check(self, value: JsonValue, schema: JsonObject, path: str, errors: list[str]) -> None:
        expected = schema.get("type")
        names = (
            [expected]
            if isinstance(expected, str)
            else expected
            if isinstance(expected, list)
            else []
        )
        if names and not any(self._is(value, str(name)) for name in names):
            errors.append(f"{path}: expected {'|'.join(str(n) for n in names)}")
            return
        enum = schema.get("enum")
        if isinstance(enum, list) and value not in enum:
            errors.append(f"{path}: value not in enum")
        if isinstance(value, dict):
            self._check_object(value, schema, path, errors)
        if isinstance(value, list):
            items = schema.get("items")
            if isinstance(items, dict):
                for index, item in enumerate(value):
                    self._check(item, items, f"{path}[{index}]", errors)

    def _check_object(
        self, value: dict[str, JsonValue], schema: JsonObject, path: str, errors: list[str]
    ) -> None:
        properties = schema.get("properties")
        props = properties if isinstance(properties, dict) else {}
        required = schema.get("required")
        for name in required if isinstance(required, list) else []:
            if str(name) not in value:
                errors.append(f"{path}: missing required property '{name}'")
        if schema.get("additionalProperties") is False:
            for name in value:
                if name not in props:
                    errors.append(f"{path}: unexpected property '{name}'")
        for name, sub in props.items():
            if name in value and isinstance(sub, dict):
                self._check(value[name], sub, f"{path}.{name}", errors)

    @staticmethod
    def _is(value: JsonValue, name: str) -> bool:
        if name in {"integer", "number"} and isinstance(value, bool):
            return False
        return isinstance(value, _TYPES.get(name, ()))


class InMemoryPromptRepository:
    def __init__(self, *templates: PromptTemplate) -> None:
        self.templates = {t.name: t for t in templates}

    def get(self, name: str) -> PromptTemplate:
        try:
            return self.templates[name]
        except KeyError:
            raise NotFoundError(f"prompt template {name} not found") from None

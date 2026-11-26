"""``SchemaValidator`` backed by the ``jsonschema`` library (Draft 2020-12)."""

from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError

from app.modules.orchestration.domain.json_types import JsonObject, JsonValue


class JsonSchemaValidator:
    """Validates a participant ``result`` against the method ``output_schema``.

    Messages carry the JSON path and the reason, and go back to the model on the retry, so
    they never include the offending value itself.
    """

    def validate(self, instance: JsonValue, schema: JsonObject) -> list[str]:
        try:
            Draft202012Validator.check_schema(schema)
        except SchemaError as exc:
            return [f"$: invalid output schema ({exc.validator})"]
        validator = Draft202012Validator(schema)
        errors = sorted(validator.iter_errors(instance), key=lambda e: list(e.absolute_path))
        return [f"{_path(list(error.absolute_path))}: {error.validator} failed" for error in errors]


def _path(parts: list[str | int]) -> str:
    path = "$"
    for part in parts:
        path += f"[{part}]" if isinstance(part, int) else f".{part}"
    return path

"""``SchemaChecker`` backed by the ``jsonschema`` library (Draft 2020-12, the engine's draft)."""

from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError

from app.modules.admin.domain.json_types import JsonObject


class JsonSchemaChecker:
    """Why an ``output_schema`` is not a well-formed JSON Schema; the path of the offending
    keyword and the rule, never the value itself."""

    def problems(self, schema: JsonObject) -> list[str]:
        try:
            Draft202012Validator.check_schema(schema)
        except SchemaError as exc:
            path = "".join(
                f"[{part}]" if isinstance(part, int) else f".{part}" for part in exc.absolute_path
            )
            return [f"${path}: {exc.validator} failed"]
        return []

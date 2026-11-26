"""JsonSchemaValidator: participant results checked against the method output schema."""

from app.modules.orchestration.application.ports.outbound.schema import SchemaValidator
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.infrastructure.schema.jsonschema_validator import (
    JsonSchemaValidator,
)

SCHEMA: JsonObject = {
    "type": "object",
    "properties": {
        "items": {"type": "array", "items": {"type": "string"}},
        "score": {"type": "number"},
    },
    "required": ["items", "score"],
    "additionalProperties": False,
}


def validator() -> SchemaValidator:
    return JsonSchemaValidator()


def test_valid_instance_has_no_errors() -> None:
    assert validator().validate({"items": ["a"], "score": 1.5}, SCHEMA) == []


def test_errors_carry_the_path_and_never_the_value() -> None:
    errors = validator().validate(
        {"items": ["ok", 42], "score": "secret-value", "extra": 1}, SCHEMA
    )

    assert "$.items[1]: type failed" in errors
    assert "$.score: type failed" in errors
    assert any(e.startswith("$: additionalProperties") for e in errors)
    assert all("secret-value" not in e for e in errors)


def test_missing_required_property_is_reported() -> None:
    assert validator().validate({"items": []}, SCHEMA) == ["$: required failed"]


def test_an_invalid_schema_is_an_error_not_a_crash() -> None:
    errors = validator().validate({}, {"type": "not-a-type"})
    assert errors and errors[0].startswith("$: invalid output schema")

"""Structured-output schemas and the ``search_dossier`` tool (FONTE §6, §12)."""

from typing import Any

import pytest

from app.modules.orchestration.application.engine.schemas import (
    ORCHESTRATOR_DECISION_FORMAT,
    SEARCH_DOSSIER_TOOL,
    parse_decision,
    parse_participant_output,
    parse_search_dossier_arguments,
    participant_output_format,
)
from app.modules.orchestration.domain.catalog import DEFAULT_OUTPUT_SCHEMA
from app.modules.orchestration.domain.decision import DecisionAction
from app.modules.orchestration.domain.errors import InvalidDecisionError
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.step import MAX_SUMMARY_CHARS
from app.shared.domain.errors import ValidationError
from tests.fakes.schema_prompts import SimpleSchemaValidator


def obj(value: object) -> dict[str, Any]:
    assert isinstance(value, dict)
    return value


def assert_strict(schema: JsonObject) -> None:
    """Every object in the schema: all properties required, no extra properties."""
    kind = schema.get("type")
    if kind == "object" or (isinstance(kind, list) and "object" in kind):
        properties = obj(schema["properties"])
        assert schema["additionalProperties"] is False
        required = schema["required"]
        assert isinstance(required, list)
        assert sorted(str(name) for name in required) == sorted(properties)
        for sub in properties.values():
            assert isinstance(sub, dict)
            assert_strict(sub)
    items = schema.get("items")
    if isinstance(items, dict):
        assert_strict(items)


# --- orchestrator decision -----------------------------------------------------------------


def test_decision_format_is_strict() -> None:
    assert ORCHESTRATOR_DECISION_FORMAT.name == "orchestrator_decision"
    assert_strict(ORCHESTRATOR_DECISION_FORMAT.schema)
    action = obj(ORCHESTRATOR_DECISION_FORMAT.schema["properties"])["action"]
    assert action["enum"] == [a.value for a in DecisionAction]


def valid_payload(**overrides: object) -> JsonObject:
    payload: JsonObject = {
        "action": "DELEGATE",
        "participant_key": "analista",
        "method_key": "swot",
        "instructions": "Faça o SWOT",
        "dossier_ids": [1, 2],
        "rationale": "precisa do SWOT",
    }
    payload.update(overrides)  # type: ignore[arg-type]  # JSON values chosen by each test
    return payload


def test_valid_payload_matches_the_schema() -> None:
    errors = SimpleSchemaValidator().validate(valid_payload(), ORCHESTRATOR_DECISION_FORMAT.schema)
    assert errors == []
    errors = SimpleSchemaValidator().validate(
        valid_payload(action="FINISH", participant_key=None, method_key=None, instructions=None),
        ORCHESTRATOR_DECISION_FORMAT.schema,
    )
    assert errors == []


def test_parse_decision_builds_the_value_object() -> None:
    decision = parse_decision(valid_payload())

    assert decision.action is DecisionAction.DELEGATE
    assert decision.participant_key == "analista"
    assert decision.method_key == "swot"
    assert decision.instructions == "Faça o SWOT"
    assert decision.dossier_ids == (1, 2)
    assert decision.rationale == "precisa do SWOT"


def test_parse_decision_with_nulls() -> None:
    decision = parse_decision(
        valid_payload(action="FINISH", participant_key=None, method_key=None, instructions=None)
    )
    assert decision.action is DecisionAction.FINISH
    assert decision.participant_key is None


@pytest.mark.parametrize(
    "payload",
    [
        {"action": "EXPLODE"},
        {"action": None},
        {"dossier_ids": ["1"]},
        {"dossier_ids": [True]},
        {"dossier_ids": "1"},
        {"participant_key": 3},
        {"rationale": None},
    ],
)
def test_parse_decision_rejects_malformed_payloads(payload: dict[str, object]) -> None:
    with pytest.raises(InvalidDecisionError):
        parse_decision(valid_payload(**payload))


def test_parse_decision_rejects_missing_action() -> None:
    payload = valid_payload()
    del payload["action"]
    with pytest.raises(InvalidDecisionError):
        parse_decision(payload)


# --- participant output --------------------------------------------------------------------


def test_participant_format_embeds_method_schema_and_is_strict() -> None:
    method_schema: JsonObject = {
        "type": "object",
        "properties": {"forcas": {"type": "array", "items": {"type": "string"}}},
        "required": ["forcas"],
        "additionalProperties": False,
    }
    response_format = participant_output_format(method_schema)

    assert response_format.name == "participant_output"
    assert obj(response_format.schema["properties"])["result"] == method_schema
    assert_strict(response_format.schema)
    citations = obj(response_format.schema["properties"])["citations"]
    assert citations["items"] == {"type": "string"}


def test_parse_participant_output() -> None:
    output = parse_participant_output(
        {"result": {"text": "ok"}, "summary": "resumo", "citations": ["d1-c0", "d1-c1"]}
    )
    assert output.result == {"text": "ok"}
    assert output.summary == "resumo"
    assert output.citations == ("d1-c0", "d1-c1")


def test_parse_participant_output_truncates_long_summary() -> None:
    output = parse_participant_output(
        {"result": {"text": "ok"}, "summary": "x" * 2_000, "citations": []}
    )
    assert len(output.summary) == MAX_SUMMARY_CHARS
    assert output.summary.endswith("…")


def test_parse_participant_output_deduplicates_citations_keeping_order() -> None:
    output = parse_participant_output({"result": {}, "summary": "s", "citations": ["b", "a", "b"]})
    assert output.citations == ("b", "a")


@pytest.mark.parametrize(
    "payload",
    [
        {"summary": "s", "citations": []},
        {"result": "texto", "summary": "s", "citations": []},
        {"result": {}, "summary": 1, "citations": []},
        {"result": {}, "summary": "s", "citations": "a"},
        {"result": {}, "summary": "s", "citations": [1]},
    ],
)
def test_parse_participant_output_rejects_malformed(payload: JsonObject) -> None:
    with pytest.raises(ValidationError):
        parse_participant_output(payload)


def test_default_method_schema_produces_strict_format() -> None:
    assert_strict(participant_output_format(DEFAULT_OUTPUT_SCHEMA).schema)


# --- search_dossier tool -------------------------------------------------------------------


def test_search_dossier_tool_is_strict() -> None:
    assert SEARCH_DOSSIER_TOOL.name == "search_dossier"
    assert_strict(SEARCH_DOSSIER_TOOL.parameters)
    assert list(obj(SEARCH_DOSSIER_TOOL.parameters["properties"])) == ["query"]


def test_parse_search_dossier_arguments() -> None:
    assert parse_search_dossier_arguments({"query": "  mercado  "}) == "mercado"


@pytest.mark.parametrize("args", [{}, {"query": ""}, {"query": "   "}, {"query": 3}])
def test_parse_search_dossier_arguments_rejects_invalid(args: JsonObject) -> None:
    with pytest.raises(ValidationError):
        parse_search_dossier_arguments(args)

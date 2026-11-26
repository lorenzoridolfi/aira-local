"""The question a paused phase asks the user at its gate."""

import pytest

from app.modules.orchestration.domain.gate_question import (
    GATE_QUESTION_SCHEMA,
    GateOption,
    GateQuestion,
    GateQuestionError,
    parse_gate_question,
)
from app.modules.orchestration.domain.json_types import JsonObject

VALID: JsonObject = {
    "prompt": "Qual recorte seguimos?",
    "multi": False,
    "options": [
        {"id": "a", "label": "Foco em PJ", "description": "O painel lê só PJ."},
        {"id": "b", "label": "Foco em PF", "description": "O painel lê só PF."},
    ],
}


def test_a_valid_answer_becomes_the_question() -> None:
    question = parse_gate_question(VALID)

    assert question == GateQuestion(
        prompt="Qual recorte seguimos?",
        multi=False,
        options=(
            GateOption("a", "Foco em PJ", "O painel lê só PJ."),
            GateOption("b", "Foco em PF", "O painel lê só PF."),
        ),
    )
    assert question.to_json() == VALID
    assert GateQuestion.from_json(question.to_json()) == question


def test_the_schema_is_strict_and_asks_the_three_fields() -> None:
    assert GATE_QUESTION_SCHEMA["required"] == ["prompt", "multi", "options"]
    assert GATE_QUESTION_SCHEMA["additionalProperties"] is False


@pytest.mark.parametrize(
    "broken",
    [
        None,
        "texto",
        {**VALID, "prompt": "  "},
        {**VALID, "options": VALID["options"][:1]},  # type: ignore[index]
        {**VALID, "options": [*VALID["options"]] * 3},  # type: ignore[misc]
        {**VALID, "options": [VALID["options"][0], VALID["options"][0]]},  # type: ignore[index]
        {
            **VALID,
            "options": [{"id": "a", "label": " ", "description": ""}, {"id": "b", "label": "B"}],
        },
        {**VALID, "multi": "sim"},
        {**VALID, "options": "a,b"},
    ],
)
def test_an_answer_out_of_the_contract_is_refused(broken: object) -> None:
    with pytest.raises(GateQuestionError):
        parse_gate_question(broken)  # type: ignore[arg-type]


def test_a_missing_description_is_empty() -> None:
    question = parse_gate_question(
        {**VALID, "options": [{"id": "a", "label": "A"}, {"id": "b", "label": "B"}]}
    )

    assert [o.description for o in question.options] == ["", ""]

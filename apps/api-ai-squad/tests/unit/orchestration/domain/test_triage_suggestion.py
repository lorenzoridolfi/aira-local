"""Triage suggestion domain (TSG-06): the prompt, the tolerant reading and the validation."""

from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.triage_suggestion import (
    CANDIDATES_HEADER,
    Choice,
    SquadSuggestion,
    TriageCandidate,
    parse_choices,
    user_prompt,
    validate_choices,
)

CANDIDATES = (
    TriageCandidate("churn", "Churn", "Reduzir cancelamentos"),
    TriageCandidate("filas", "Filas", "Encurtar\nfilas  de caixa"),
)


def test_user_prompt_lists_one_line_per_candidate_and_the_limit() -> None:
    prompt = user_prompt("Clientes cancelando", CANDIDATES, 2)
    assert prompt.startswith("Desafio:\nClientes cancelando\n\n")
    assert f"{CANDIDATES_HEADER}\nchurn | Churn | Reduzir cancelamentos\n" in prompt
    # a mission with line breaks stays on its candidate's line
    assert "filas | Filas | Encurtar filas de caixa\n" in prompt
    assert prompt.endswith("Devolva no máximo 2 times.")


def test_parse_choices_is_tolerant() -> None:
    output: JsonObject = {
        "choices": [
            {"squad_id": "churn", "rationale": "serve"},
            {"squad_id": 7},
            "lixo",
        ]
    }
    assert parse_choices(output) == (Choice("churn", "serve"), Choice("", ""))
    assert parse_choices(None) == ()
    assert parse_choices({"choices": "x"}) == ()


def test_validate_keeps_the_order_and_takes_name_and_slug_from_the_catalog() -> None:
    choices = (Choice(" filas ", " encurta filas "), Choice("churn", "retém"))
    suggestions, unknown = validate_choices(choices, CANDIDATES, 3)
    assert suggestions == (
        SquadSuggestion("filas", "filas", "Filas", "encurta filas"),
        SquadSuggestion("churn", "churn", "Churn", "retém"),
    )
    assert unknown == ()


def test_validate_drops_unknown_and_repeated_ids_and_cuts_at_the_limit() -> None:
    choices = (
        Choice("inventado", "x"),
        Choice("churn", "a"),
        Choice("churn", "b"),
        Choice("filas", "c"),
    )
    suggestions, unknown = validate_choices(choices, CANDIDATES, 1)
    assert [s.squad_id for s in suggestions] == ["churn"]
    assert suggestions[0].rationale == "a"
    assert unknown == ("inventado",)


def test_validate_with_nothing_usable_is_empty() -> None:
    assert validate_choices((Choice("nada"),), CANDIDATES, 3) == ((), ("nada",))

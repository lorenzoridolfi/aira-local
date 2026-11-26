"""The Studio's cast suggestion, pure (spec SSE-05..07): prompt, tolerant parsing, checking."""

from app.modules.admin.domain.cast import (
    CHOICES_SCHEMA,
    SYSTEM_PROMPT,
    CastBrief,
    CastCandidate,
    CastGap,
    Choice,
    NewAgent,
    Seat,
    parse_choices,
    user_prompt,
    validate_choices,
)

BRIEF = CastBrief(name="Comitê", decision="Abrir loja em Recife?", context="Varejo")
ANALYST_SEAT = Seat(0, "analista", "expert", "Lê os números")
SKEPTIC_SEAT = Seat(2, "cetico", "thinking-lens", "")  # seat 1 is taken: not offered
SEATS = (ANALYST_SEAT, SKEPTIC_SEAT)
ANALISTA = CastCandidate("analista-fin", "Analista", "expert", "Lê balanços", ("rigor x prazo",))
CETICO = CastCandidate("cetico", "Cético", "thinking-lens")
CANDIDATES = (ANALISTA, CETICO)


def test_prompt_carries_the_original_labels_and_skips_empty_answers() -> None:
    prompt = user_prompt(BRIEF, SEATS, CANDIDATES)
    assert prompt.startswith("## O que a pessoa respondeu no bloco 1 do plano\nSquad: Comitê\n")
    assert "Decisão que o squad ajuda a tomar: Abrir loja em Recife?" in prompt
    assert "Contexto (domínio, situação, vocabulário): Varejo" in prompt
    assert "Objetivo maior" not in prompt  # empty answer, no line
    assert "- assento 0 [expert]: Lê os números\n- assento 2 [thinking-lens]: —" in prompt
    assert "- analista-fin — Analista [expert]: Lê balanços · tensões: rigor x prazo" in prompt
    assert "- cetico — Cético [thinking-lens]: — · tensões: —" in prompt
    assert prompt.endswith("## Responda com o JSON das escolhas, um item por assento")
    assert "Responda só com o JSON pedido" in SYSTEM_PROMPT


def test_undeclared_decision_is_said_and_long_lines_are_cut() -> None:
    long = CastCandidate("x", "X", description="palavra " * 100)
    prompt = user_prompt(CastBrief(), SEATS, (long,))
    assert "Decisão que o squad ajuda a tomar: (não declarada)" in prompt
    line = next(line for line in prompt.splitlines() if line.startswith("- x — X"))
    description = line.split("]: ", 1)[1].split(" · tensões")[0]
    assert len(description) == 220 and description.endswith("…")


def test_schema_is_strict() -> None:
    item = CHOICES_SCHEMA["properties"]["escolhas"]["items"]  # type: ignore[index,call-overload]
    assert CHOICES_SCHEMA["additionalProperties"] is False
    assert item["required"] == ["assento", "agente", "novo", "motivo"]
    assert item["additionalProperties"] is False


def test_parse_is_tolerant() -> None:
    assert parse_choices(None) == ()
    assert parse_choices({"escolhas": "nada"}) == ()
    parsed = parse_choices(
        {
            "escolhas": [
                "lixo",
                {"assento": 0, "agente": "analista-fin", "motivo": "lê números"},
                {"assento": 2, "agente": None, "novo": {"nome": "Varejista"}},
                {"assento": "2", "agente": 3, "novo": "x"},
                {"assento": True},
            ]
        }
    )
    assert parsed == (
        Choice(0, "analista-fin", None, "lê números"),
        Choice(2, None, NewAgent("Varejista", ""), ""),
        Choice(None, None, None, ""),
        Choice(None, None, None, ""),
    )


def test_free_library_agent_sits_with_the_library_name() -> None:
    suggestions, gaps = validate_choices(
        (Choice(0, " analista-fin ", reason=" lê balanços "),), SEATS, CANDIDATES, BRIEF
    )
    assert [(s.seat, s.agent, s.reason) for s in suggestions] == [
        (ANALYST_SEAT, ANALISTA, "lê balanços")
    ]
    assert gaps == ()


def test_unknown_null_or_already_seated_agent_becomes_a_gap() -> None:
    choices = (
        Choice(0, "analista-fin"),
        Choice(2, "analista-fin", reason="repetido"),
    )
    _, gaps = validate_choices(choices, SEATS, CANDIDATES, BRIEF)
    assert gaps == (
        CastGap(SKEPTIC_SEAT, "Assento 2", "Proposto para: Abrir loja em Recife?", "repetido"),
    )

    _, gaps = validate_choices(
        (Choice(0, "fantasma", NewAgent(" Varejista ", " Conhece lojas ")),),
        SEATS,
        CANDIDATES,
        CastBrief(),
    )
    assert gaps == (CastGap(ANALYST_SEAT, "Varejista", "Conhece lojas", ""),)

    _, gaps = validate_choices((Choice(0, None),), SEATS, CANDIDATES, CastBrief())
    assert gaps == (CastGap(ANALYST_SEAT, "Lê os números", "Proposto para: assento 0", ""),)


def test_a_taken_unknown_or_repeated_seat_is_dropped_and_an_unmentioned_one_is_in_neither() -> None:
    choices = (
        Choice(1, "cetico"),  # taken: not among the vacant seats
        Choice(None, "cetico"),
        Choice(0, "analista-fin"),
        Choice(0, "cetico"),
    )
    suggestions, gaps = validate_choices(choices, SEATS, CANDIDATES, BRIEF)
    assert [(s.seat.ordinal, s.agent.slug) for s in suggestions] == [(0, "analista-fin")]
    assert gaps == ()

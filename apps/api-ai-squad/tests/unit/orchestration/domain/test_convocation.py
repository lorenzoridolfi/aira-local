"""The phase convocation rule: seats only (CONV-02, 04; MET-01, 02, 05, 06; spec edge cases)."""

import pytest

from app.modules.orchestration.domain.convocation import (
    CONVENE_SCHEMA,
    CONVOCATION_FORMAT_VERSION,
    REASON_INVALID_OUTPUT,
    Candidate,
    CandidateMethod,
    Convocation,
    ConvocationError,
    validate_convocation,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.shared.domain.errors import ValidationError


def _candidate(role_id: str, *methods: str, expert: str | None = None) -> Candidate:
    return Candidate(
        role_id=role_id,
        expert_key=expert or f"agente-{role_id}",
        name=role_id.title(),
        methods=tuple(CandidateMethod(slug) for slug in methods),
    )


ANALISTA = _candidate("analista", "jtbd", "five-whys", "swot")
CFO = _candidate("cfo", "unit-economics")
CLIENTE = _candidate("cliente")
DESIGNER = _candidate("designer", "crazy-8s")
CANDIDATES = (ANALISTA, CFO, CLIENTE, DESIGNER)


def _seat(candidate: Candidate | str) -> dict[str, object]:
    key = candidate.key if isinstance(candidate, Candidate) else candidate
    return {"assento": key}


def _validate(output: object, candidates: tuple[Candidate, ...] = CANDIDATES) -> Convocation:
    return validate_convocation(output, candidates)  # type: ignore[arg-type]


def test_candidate_key_is_the_engine_seat_key() -> None:
    assert ANALISTA.key == "analista/agente-analista"


def test_the_schema_asks_only_for_seats() -> None:
    """MET-01: no ``metodos`` per convened seat."""
    convened = CONVENE_SCHEMA["properties"]["convocados"]["items"]  # type: ignore[index, call-overload]

    assert convened["properties"] == {"assento": {"type": "string"}}  # type: ignore[index, call-overload]
    assert convened["required"] == ["assento"]  # type: ignore[index, call-overload]
    assert "metodos" not in str(CONVENE_SCHEMA)
    assert "para_que" not in str(CONVENE_SCHEMA)


def test_convenes_a_subset_in_candidate_order() -> None:
    output = {
        "convocados": [_seat(DESIGNER), _seat(ANALISTA)],
        "dispensados": [{"assento": CFO.key, "motivo": "fora do tema"}],
        "justificativa": "porque sim",
    }

    convocation = _validate(output)

    # The plan's seat order, not the answer's.
    assert [s.key for s in convocation.convened] == [ANALISTA.key, DESIGNER.key]
    assert convocation.convened_keys() == frozenset({ANALISTA.key, DESIGNER.key})
    assert [(d.key, d.reason) for d in convocation.dismissed] == [
        (CFO.key, "fora do tema"),
        (CLIENTE.key, ""),
    ]
    assert convocation.rationale == "porque sim"
    assert not convocation.degraded
    assert convocation.discards == ()


def test_methods_in_the_answer_are_ignored_without_a_discard() -> None:
    """MET-02: an answer that still sends ``metodos`` (even invented ones) is accepted as is."""
    with_methods = {
        "convocados": [
            {
                "assento": ANALISTA.key,
                "metodos": [{"slug": "inventado", "para_que": "x"}, {"slug": "jtbd"}],
            }
        ]
    }

    convocation = _validate(with_methods)

    assert convocation == _validate({"convocados": [_seat(ANALISTA)]})
    assert convocation.discards == ()


def test_two_agents_in_the_same_role_are_told_apart() -> None:
    first = _candidate("lente", "a", expert="lente-1")
    second = _candidate("lente", "b", expert="lente-2")

    convocation = _validate({"convocados": [_seat(second)]}, (first, second))

    assert convocation.convened_keys() == frozenset({"lente/lente-2"})


def test_unknown_and_repeated_seats_are_dropped_and_recorded() -> None:
    output = {"convocados": [_seat("fantasma"), _seat(CFO), _seat(CFO)]}

    convocation = _validate(output)

    assert [s.key for s in convocation.convened] == [CFO.key]
    assert convocation.discards == (
        "assento desconhecido: fantasma",
        f"assento repetido: {CFO.key}",
    )


def test_convened_wins_over_dismissed() -> None:
    output = {
        "convocados": [_seat(CFO)],
        "dispensados": [{"assento": CFO.key, "motivo": "x"}],
    }

    convocation = _validate(output)

    assert convocation.convened_keys() == frozenset({CFO.key})
    assert CFO.key not in {d.key for d in convocation.dismissed}


@pytest.mark.parametrize(
    "output",
    [
        None,
        {},
        {"convocados": "nope"},
        {"convocados": [_seat("fantasma")]},
        {"convocados": [42, "x"]},
    ],
)
def test_no_valid_seat_is_an_error(output: object) -> None:
    with pytest.raises(ConvocationError):
        _validate(output)


def test_no_candidate_is_a_validation_error() -> None:
    with pytest.raises(ValidationError):
        validate_convocation({"convocados": []}, ())


def test_a_seat_in_always_is_convened_even_if_the_answer_leaves_it_out() -> None:
    left_out = validate_convocation(
        {"convocados": [], "dispensados": [{"assento": CFO.key, "motivo": "x"}]},
        (CFO,),
        always=frozenset({CFO.key}),
    )

    assert left_out.convened_keys() == frozenset({CFO.key})
    assert left_out.dismissed == ()


def test_everyone_is_degraded() -> None:
    convocation = Convocation.everyone(CANDIDATES, REASON_INVALID_OUTPUT, discards=["d"])

    assert convocation.convened_keys() == frozenset(c.key for c in CANDIDATES)
    assert convocation.degraded
    assert convocation.reason == REASON_INVALID_OUTPUT
    assert convocation.discards == ("d",)
    assert "degradada" in convocation.summary()


def test_json_round_trip_and_public_view_hide_the_rationale_and_carry_no_methods() -> None:
    output = {
        "convocados": [_seat(ANALISTA)],
        "dispensados": [{"assento": CFO.key, "motivo": "segredo estratégico"}],
        "justificativa": "segredo estratégico",
    }
    convocation = _validate(output)

    stored = convocation.to_json()
    assert CONVOCATION_FORMAT_VERSION == 2
    assert stored["version"] == 2
    assert stored["convened"] == [{"key": ANALISTA.key}]
    assert Convocation.from_json(stored) == convocation
    public = convocation.public_json()
    assert "segredo" not in str(public)
    assert public["convened"] == [{"key": ANALISTA.key}]
    assert public["dismissed"] == [CFO.key, CLIENTE.key, DESIGNER.key]


def test_a_format_1_artifact_with_methods_is_read_and_the_methods_dropped() -> None:
    """MET-05: a run convened before the deploy resumes with the seats it stored."""
    v1: JsonObject = {
        "kind": "convocation",
        "version": 1,
        "convened": [{"key": ANALISTA.key, "methods": [{"slug": "jtbd", "para_que": "p"}]}],
        "dismissed": [{"key": CFO.key, "reason": "r"}],
        "rationale": "porque",
        "degraded": False,
        "reason": None,
        "discards": [],
    }

    convocation = Convocation.from_json(v1)

    assert convocation.convened_keys() == frozenset({ANALISTA.key})
    assert convocation.to_json()["convened"] == [{"key": ANALISTA.key}]
    assert [d.key for d in convocation.dismissed] == [CFO.key]


def test_from_json_rejects_another_artifact() -> None:
    with pytest.raises(ValidationError):
        Convocation.from_json({"text": "um artefato de fase"})


def test_blank_candidate_ids_are_rejected() -> None:
    with pytest.raises(ValidationError):
        Candidate(role_id=" ", expert_key="x", name="X")
    with pytest.raises(ValidationError):
        Candidate(role_id="x", expert_key=" ", name="X")

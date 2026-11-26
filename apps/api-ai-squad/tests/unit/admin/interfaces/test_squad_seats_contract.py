"""The squad body speaks seats (wave B of ``acervo-modelo-de-dados-vault``) and still reads the
v3 cast (``roles`` + ``members``, ``participants`` by name) for one version.

The Studio saves by "GET fresh → swap a part → PUT", echoing the whole sheet: the sheet carries
both shapes, so the v3 fields win only when they say something the seats do not.
"""

from typing import Any

from app.modules.admin.domain.entities import Archetype, SquadBody, SquadPhase, SquadSeat
from app.modules.admin.interfaces.http.schemas import SquadIn

SEATS = (
    SquadSeat(0, "analista", Archetype.EXPERT, "o mercado", legacy_role_id="painel"),
    SquadSeat(1, "critico", Archetype.EXPERT, "o mercado", legacy_role_id="painel"),
    SquadSeat(2, None, Archetype.STAKEHOLDER, legacy_role_id="cliente"),
    SquadSeat(3, "analista", Archetype.EVALUATOR, "de novo"),
)
BODY = SquadBody(
    slug="comite",
    name="Comitê",
    seats=SEATS,
    phases=(
        SquadPhase("todos-do-painel", 0, seat_ordinals=(0, 1)),
        SquadPhase("so-o-critico", 1, seat_ordinals=(1,)),
        SquadPhase("sintese", 2, seat_ordinals=(3,), includes_synthesizer=True),
        SquadPhase("aberta", 3, participants_all=True),
    ),
)


def sheet() -> dict[str, Any]:
    return SquadIn(**SquadIn.fields_of(BODY)).model_dump(mode="json")


def test_the_sheet_carries_both_shapes() -> None:
    out = sheet()

    assert [(r["role_id"], r["ordinal"]) for r in out["roles"]] == [
        ("painel", 0),
        ("cliente", 1),
        ("assento-3", 2),
    ]
    assert [(m["agent_slug"], m["role_id"]) for m in out["members"]] == [
        ("analista", "painel"),
        ("critico", "painel"),
        ("analista", "assento-3"),
    ]
    assert [p["participants"] for p in out["phases"]] == [
        ["painel"],
        ["critico"],
        ["synthesizer", "assento-3"],
        ["all"],
    ]


def test_an_untouched_echo_of_the_sheet_is_the_same_squad() -> None:
    assert SquadIn.model_validate(sheet()).to_domain() == BODY


def test_seats_alone_are_the_new_contract() -> None:
    out = sheet()
    for legacy in ("roles", "members"):
        del out[legacy]
    for phase in out["phases"]:
        del phase["participants"]

    assert SquadIn.model_validate(out).to_domain() == BODY


def test_an_old_client_that_edited_the_v3_cast_wins_over_its_stale_seats() -> None:
    out = sheet()
    out["roles"] = [{"role_id": "painel", "ordinal": 0}]
    out["members"] = [{"agent_slug": "critico", "role_id": "painel", "ordinal": 0}]
    out["phases"] = [{"phase_id": "p", "ordinal": 0, "participants": ["critico"]}]

    body = SquadIn.model_validate(out).to_domain()

    assert body.seats == (SquadSeat(0, "critico", legacy_role_id="painel"),)
    assert body.phases[0].seat_ordinals == (0,)


def test_an_old_client_that_edited_only_a_phase_keeps_the_seats() -> None:
    out = sheet()
    out["phases"][1]["participants"] = ["painel"]  # the old Studio's "Continuar" of the process

    body = SquadIn.model_validate(out).to_domain()

    assert body.seats == SEATS
    assert body.phases[1].seat_ordinals == (0, 1)

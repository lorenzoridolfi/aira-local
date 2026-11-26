"""The vault's shape derived from the v3 body (wave A, ``acervo-modelo-de-dados-vault``).

The cases mirror the backfill test of ``v4_0012_acervo_aditivo``: the save and the backfill
must agree.
"""

from app.modules.admin.domain import acervo
from app.modules.admin.domain.entities import (
    AgentDossierLink,
    AgentSliceLink,
    Archetype,
    HumanReview,
    HumanValidation,
    SquadMember,
    SquadPhase,
    SquadRole,
    SquadSeat,
    ValidationDegree,
)

ROLES = (
    SquadRole("vazio", 1, Archetype("stakeholder"), "a voz do cliente"),
    SquadRole("painel", 0, Archetype("expert"), "quem lê o mercado"),
    SquadRole("synthesizer", 2, Archetype("synthesizer")),
)
MEMBERS = (
    SquadMember("critico", "painel", 1),
    SquadMember("analista", "painel", 0, dossier_slug="setor"),
)


def test_a_seat_per_member_and_an_empty_seat_per_role_without_one() -> None:
    seats = acervo.seats_from_roles(ROLES, MEMBERS)

    assert [(s.ordinal, s.agent_slug, s.legacy_role_id) for s in seats] == [
        (0, "analista", "painel"),
        (1, "critico", "painel"),
        (2, None, "vazio"),
        (3, None, "synthesizer"),
    ]
    assert seats[0].dossier_slug == "setor"
    assert (seats[2].archetype, seats[2].focus) == (Archetype.STAKEHOLDER, "a voz do cliente")
    assert seats[3].focus is None


def test_a_participant_sits_by_role_or_by_agent_slug() -> None:
    seats = acervo.seats_from_roles(ROLES, MEMBERS)

    assert acervo.phase_seat_ordinals(["painel"], seats) == (0, 1)
    assert acervo.phase_seat_ordinals(["critico"], seats) == (1,)
    assert acervo.phase_seat_ordinals(["all"], seats) == ()
    # the legacy engine also seats the role named like the wildcard
    assert acervo.phase_seat_ordinals(["synthesizer"], seats) == (3,)
    assert acervo.phase_seat_ordinals([], seats) == ()


def test_a_v3_phase_convenes_seats_and_wildcards_and_reads_back_by_name() -> None:
    seats = acervo.seats_from_roles(ROLES, MEMBERS)
    phases = {
        names: acervo.convene(SquadPhase("p", 0), names, seats)
        for names in (("painel",), ("critico",), ("all", "synthesizer"), ("vazio",))
    }

    assert [
        (p.seat_ordinals, p.participants_all, p.includes_synthesizer) for p in phases.values()
    ] == [
        ((0, 1), False, False),
        ((1,), False, False),
        ((3,), True, True),
        ((2,), False, False),
    ]
    # the way back: a whole role by its name, part of one by its agents
    assert {names: acervo.legacy_participants(p, seats) for names, p in phases.items()} == {
        ("painel",): ("painel",),
        ("critico",): ("critico",),
        ("all", "synthesizer"): ("all", "synthesizer"),
        ("vazio",): ("vazio",),
    }


def test_the_v3_view_of_seats_groups_them_back_into_roles() -> None:
    seats = (
        *acervo.seats_from_roles(ROLES, MEMBERS),
        SquadSeat(4, "critico", Archetype.EVALUATOR, "de novo"),  # the same agent, a new seat
    )

    assert [(r.role_id, r.ordinal, r.archetype) for r in acervo.legacy_roles(seats)] == [
        ("painel", 0, Archetype.EXPERT),
        ("vazio", 1, Archetype.STAKEHOLDER),
        ("synthesizer", 2, Archetype.SYNTHESIZER),
        ("assento-4", 3, Archetype.EVALUATOR),
    ]
    assert [(m.agent_slug, m.role_id, m.ordinal) for m in acervo.legacy_members(seats)] == [
        ("analista", "painel", 0),
        ("critico", "painel", 1),
        ("critico", "assento-4", 4),
    ]


def test_phase_columns_in_the_vault_terms() -> None:
    always = SquadPhase(
        "sintese", 3, includes_synthesizer=True, hitl=HumanReview.ALWAYS, gate="winner"
    )
    manual = SquadPhase("p", 0, participants_all=True, hitl=HumanReview.MANUAL, budget=400)

    assert acervo.phase_vault_columns(always) == {
        "participants_all": False,
        "includes_synthesizer": True,
        "participation": "gate",
        "gate_required": True,
        "checkpoint": "winner",
        "budget_words": None,
    }
    assert acervo.phase_vault_columns(manual)["participants_all"] is True
    assert acervo.phase_vault_columns(manual)["budget_words"] == 400
    assert acervo.phase_vault_columns(SquadPhase("o", 4))["participation"] == "none"


def test_one_dossier_line_per_purpose_and_the_whole_dossier_without_files() -> None:
    lines = acervo.dossier_lines(
        (
            AgentDossierLink(
                "setor",
                (
                    AgentSliceLink("a.md", "mercado"),
                    AgentSliceLink("c.md", "regulação"),
                    AgentSliceLink("b.md", "mercado"),
                ),
            ),
            AgentDossierLink("outro"),
        )
    )

    assert [(x.ordinal, x.dossier_slug, x.purpose, x.filenames) for x in lines] == [
        (0, "setor", "mercado", ("a.md", "b.md")),
        (1, "setor", "regulação", ("c.md",)),
        (2, "outro", "", ()),
    ]


def test_quality_gate_block_is_absent_when_nothing_is_declared() -> None:
    assert acervo.quality_gate_block(enabled=False, rubric=None, judge=None) is None
    assert acervo.quality_gate_block(enabled=False, rubric="rubrica", judge=None) == {
        "ativa": False,
        "amostras": 1,
        "ancoragem": True,
        "rubrica": "rubrica",
    }
    assert acervo.quality_gate_block(enabled=True, rubric=None, judge="openai:juiz") == {
        "ativa": True,
        "amostras": 1,
        "ancoragem": True,
        "juiz": "openai:juiz",
    }


def test_a_source_string_is_promoted_to_ref() -> None:
    assert acervo.fontes(["Relatório A", "B"]) == [{"ref": "Relatório A"}, {"ref": "B"}]
    assert acervo.fontes([]) == []


def test_human_validation_round_trips_and_is_absent_when_not_declared() -> None:
    value = HumanValidation(ValidationDegree.REQUIRED, "sem o usuário não fecha")

    block = acervo.human_validation_block(value)

    assert block == {"grau": "obrigatoria", "motivo": "sem o usuário não fecha"}
    assert acervo.human_validation_from(block) == value
    assert acervo.human_validation_block(None) is None
    assert acervo.human_validation_from(None) is None

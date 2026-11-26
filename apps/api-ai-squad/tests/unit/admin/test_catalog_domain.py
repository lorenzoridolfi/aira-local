"""Presentation rules of the library catalog cards (LIB-01/02/04), without a database."""

import pytest

from app.modules.admin.domain.catalog import (
    DEFAULT_IDADE,
    DEFAULT_METHOD_ICON,
    ROLE_LABELS,
    TONES,
    AgentKind,
    ExpertRow,
    MethodRow,
    SquadMemberRow,
    SquadRow,
    SquadStatus,
    agent_kind,
    expert_card,
    fallback_idade,
    fallback_sexo,
    fallback_tone,
    hash_slug,
    is_known_archetype,
    method_icon,
    normalize_archetype,
    role_label,
    squad_card,
    squad_status,
)


def _expert(**overrides: object) -> ExpertRow:
    values: dict[str, object] = {
        "slug": "analista-de-mercado",
        "name": "Analista de Mercado",
        "archetype": "expert",
        "description": "Dimensiona mercados.",
        "avatar_url": None,
        "group_label": None,
        "traits": (),
        "methods": (),
    }
    values.update(overrides)
    return ExpertRow(**values)  # type: ignore[arg-type]


def _squad(**overrides: object) -> SquadRow:
    values: dict[str, object] = {
        "slug": "opportunity-committee",
        "name": "Comitê de Oportunidades",
        "description": "Qualifica oportunidades.",
        "published_version_id": 7,
        "orchestrator_title": "Facilitador Estratégico",
        "members": (),
    }
    values.update(overrides)
    return SquadRow(**values)  # type: ignore[arg-type]


# ── hash and fallbacks ───────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("slug", "expected"),
    [
        # values of apps/api-ai-squad/src/catalog_profiles.py::hash_slug
        ("analista-de-mercado", 12688213),
        ("avaliador-critico", 958828733),
        ("facilitador", 3752036060),
    ],
)
def test_hash_slug_matches_the_legacy(slug: str, expected: int) -> None:
    assert hash_slug(slug) == expected


def test_hash_slug_stays_32_bit() -> None:
    assert 0 <= hash_slug("x" * 500) <= 0xFFFFFFFF
    assert hash_slug("") == 0


def test_fallbacks_are_deterministic_by_slug() -> None:
    assert fallback_sexo("facilitador") == "Feminino"  # even hash
    assert fallback_sexo("analista-de-mercado") == "Masculino"  # odd hash
    assert fallback_tone("facilitador") == TONES[3752036060 % 6] == "teal"
    assert fallback_tone("avaliador-critico") == "rose"
    assert fallback_idade("qualquer") == DEFAULT_IDADE == 35


# ── archetype ────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("archetype", "label"),
    [
        ("expert", "Especialista"),
        ("thinking-lens", "Lente de pensamento"),
        ("stakeholder", "Stakeholder"),
        ("evaluator", "Avaliador"),
        ("synthesizer", "Sintetizador"),
    ],
)
def test_role_labels(archetype: str, label: str) -> None:
    assert role_label(archetype) == label
    assert is_known_archetype(archetype)


def test_unknown_archetype_counts_as_expert() -> None:
    assert not is_known_archetype("oracle")
    assert normalize_archetype("oracle") == "expert"
    assert role_label("oracle") == ROLE_LABELS["expert"]
    assert agent_kind("oracle") is AgentKind.EXPERT


def test_kind_is_stakeholder_only_for_the_stakeholder_archetype() -> None:
    assert agent_kind("stakeholder") is AgentKind.STAKEHOLDER
    assert agent_kind("evaluator") is AgentKind.EXPERT


# ── icons ────────────────────────────────────────────────────────────────────


def test_method_icon_and_its_default() -> None:
    assert method_icon("swot-analysis") == "analysis"
    assert method_icon("how-might-we") == "hmw"
    assert method_icon("metodo-sem-icone") == DEFAULT_METHOD_ICON == "analysis"


# ── squads ───────────────────────────────────────────────────────────────────


def test_squad_status_follows_the_published_pointer() -> None:
    assert squad_status(12) is SquadStatus.LIVE
    assert squad_status(None) is SquadStatus.PREVIEW


# ── cards ────────────────────────────────────────────────────────────────────


def test_expert_card_full() -> None:
    card = expert_card(
        _expert(
            archetype="stakeholder",
            avatar_url="https://cdn/a.png",
            group_label="Mercado",
            traits=("analítico",),
            methods=(
                MethodRow("market-sizing", "Market sizing", "Dimensionar"),
                MethodRow("novo-metodo", "Novo", None),
            ),
        )
    )
    assert card.id == "analista-de-mercado"
    assert card.role == "Stakeholder"
    assert card.kind is AgentKind.STAKEHOLDER
    assert card.archetype == "stakeholder"
    assert card.group == "Mercado"
    assert card.avatar_url == "https://cdn/a.png"
    assert card.traits == ("analítico",)
    assert card.sexo == "Masculino"
    assert card.idade == 35
    assert card.tone == "violet"
    assert [(s.id, s.name, s.description, s.icon) for s in card.skills] == [
        ("market-sizing", "Market sizing", "Dimensionar", "market"),
        ("novo-metodo", "Novo", "", DEFAULT_METHOD_ICON),
    ]


def test_expert_card_without_optionals() -> None:
    card = expert_card(_expert(description=None, archetype="oracle", group_label=""))
    assert card.description == ""
    assert card.archetype == "expert"
    assert card.role == "Especialista"
    assert card.group is None
    assert card.avatar_url is None
    assert card.traits == ()
    assert card.skills == ()


def test_squad_card() -> None:
    card = squad_card(
        _squad(
            members=(
                SquadMemberRow("analista-de-mercado", True, ("market-sizing", "decision-matrix")),
                SquadMemberRow("arquivado", False, ("x",)),
                SquadMemberRow("avaliador-critico", True, ("risk-matrix",)),
            ),
        )
    )
    assert card.id == card.engine_slug == "opportunity-committee"
    assert card.status is SquadStatus.LIVE
    assert card.mission == "Qualifica oportunidades."
    assert card.lead_id == ""
    assert card.lead_title == "Facilitador Estratégico"
    assert card.keywords == ()
    assert [(m.expert_id, m.skill_ids) for m in card.members] == [
        ("analista-de-mercado", ("market-sizing", "decision-matrix")),
        ("avaliador-critico", ("risk-matrix",)),
    ]


def test_draft_squad_card_without_optionals() -> None:
    card = squad_card(_squad(published_version_id=None, description=None, orchestrator_title=None))
    assert card.status is SquadStatus.PREVIEW
    assert card.mission == ""
    assert card.lead_title == ""
    assert card.members == ()

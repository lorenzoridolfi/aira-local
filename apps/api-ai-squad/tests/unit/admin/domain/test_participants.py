"""Rules of the Studio participant list: cards, filters, positions (PART-01..05, AD-13)."""

from dataclasses import replace
from typing import Any

import pytest

from app.modules.admin.domain.participants import (
    MAX_QUERY_LENGTH,
    AgentCardRow,
    AgentClass,
    AgentParticipant,
    Demographics,
    ParticipantFilter,
    ParticipantGroup,
    ParticipantKind,
    ParticipantPosition,
    PersonaCardRow,
    PersonaParticipant,
    ReadScope,
    agent_participant,
    parse_age,
    persona_participant,
    persona_tags,
    position_of,
)
from app.shared.domain.errors import ValidationError

AGENT = AgentCardRow(
    identity_id=12,
    slug="analista",
    name="Analista",
    archetype="expert",
    description="d",
    avatar_url="a.png",
    group_label="Pesquisa",
    traits=("curioso",),
    tenant_id=None,
)
PERSONA = PersonaCardRow(
    id="3f2a",
    name="Maria",
    group_id="g-1",
    group_label="Varejo",
    group_description="um grupo",
    tenant_id="t-1",
    idade="35",
    genero="F",
    profissao="Professora",
    cidade=None,
)


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("35", 35),
        (" 7 ", 7),
        ("35 anos", None),
        ("35.5", None),
        ("trinta", None),
        ("", None),
        (None, None),
        ("1234", None),
        ("-3", None),
    ],
)
def test_age_is_a_number_only_when_the_text_is_an_integer(
    value: str | None, expected: int | None
) -> None:
    assert parse_age(value) == expected


def test_persona_tags_skip_what_is_missing() -> None:
    assert persona_tags(35, "Professora", "Recife") == ("35 anos", "Professora", "Recife")
    assert persona_tags(None, "  ", None) == ()
    assert persona_tags(0, None, " Natal ") == ("0 anos", "Natal")


def test_agent_card() -> None:
    item = agent_participant(AGENT)
    assert item == AgentParticipant(
        ref="agent:12",
        slug="analista",
        archetype="expert",
        name="Analista",
        description="d",
        avatar_url="a.png",
        group=ParticipantGroup(None, "Pesquisa", None),
        tags=("curioso",),
        tenant_id=None,
    )
    assert item.kind is ParticipantKind.AGENT


def test_agent_without_label_has_no_group() -> None:
    assert agent_participant(replace(AGENT, group_label=None)).group is None
    assert agent_participant(replace(AGENT, group_label="")).group is None


def test_persona_card() -> None:
    item = persona_participant(PERSONA)
    assert item == PersonaParticipant(
        ref="persona:3f2a",
        id="3f2a",
        name="Maria",
        group=ParticipantGroup("g-1", "Varejo", "um grupo"),
        demographics=Demographics(35, "F", "Professora", None),
        tags=("35 anos", "Professora"),
        tenant_id="t-1",
    )
    assert (item.kind, item.description, item.avatar_url) == (ParticipantKind.PERSONA, None, None)


def test_persona_without_name_or_label_still_has_strings() -> None:
    item = persona_participant(replace(PERSONA, name=None, group_label=None, idade="35 anos"))
    assert (item.name, item.group.label) == ("", "")
    assert item.demographics.idade is None
    assert item.tags == ("Professora",)


def test_position_of_a_card_uses_the_given_name_key() -> None:
    assert position_of(agent_participant(AGENT), "analista") == ParticipantPosition(
        "analista", "agent:12"
    )
    assert position_of(persona_participant(PERSONA), "maria") == ParticipantPosition(
        "maria", "persona:3f2a"
    )


@pytest.mark.parametrize("ref", ["squad:1", "agent", "", "Agent:1"])
def test_position_needs_a_participant_ref(ref: str) -> None:
    with pytest.raises(ValidationError):
        ParticipantPosition("x", ref)


def test_filter_trims_q_and_blank_means_no_filter() -> None:
    assert ParticipantFilter(q="  ana  ").q == "ana"
    assert ParticipantFilter(q="   ").q is None
    assert ParticipantFilter(q="").q is None
    assert ParticipantFilter(group_id="  ").group_id is None
    assert ParticipantFilter(q="x" * MAX_QUERY_LENGTH + "  ").q == "x" * MAX_QUERY_LENGTH
    with pytest.raises(ValidationError):
        ParticipantFilter(q="x" * (MAX_QUERY_LENGTH + 1))


@pytest.mark.parametrize(
    "kwargs",
    [
        {"kind": ParticipantKind.PERSONA, "agent_class": AgentClass.EXPERT},
        {"kind": ParticipantKind.AGENT, "group_id": "g-1"},
        {"agent_class": AgentClass.STAKEHOLDER, "group_id": "g-1"},
    ],
)
def test_contradictory_filters_are_rejected(kwargs: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        ParticipantFilter(**kwargs)


@pytest.mark.parametrize(
    ("filters", "agents", "personas"),
    [
        (ParticipantFilter(), True, True),
        (ParticipantFilter(kind=ParticipantKind.AGENT), True, False),
        (ParticipantFilter(kind=ParticipantKind.PERSONA), False, True),
        (ParticipantFilter(agent_class=AgentClass.EXPERT), True, False),
        (ParticipantFilter(kind=ParticipantKind.AGENT, agent_class=AgentClass.EXPERT), True, False),
        (ParticipantFilter(group_id="g-1"), False, True),
        (ParticipantFilter(kind=ParticipantKind.PERSONA, group_id="g-1"), False, True),
        (ParticipantFilter(q="ana"), True, True),
    ],
)
def test_which_kinds_a_filter_reads(
    filters: ParticipantFilter, agents: bool, personas: bool
) -> None:
    assert (filters.wants_agents, filters.wants_personas) == (agents, personas)


def test_read_scope_is_explicit() -> None:
    assert ReadScope.all_tenants().every_tenant
    assert ReadScope.of_tenant("t-1").tenant_id == "t-1"
    with pytest.raises(ValidationError):
        ReadScope()
    with pytest.raises(ValidationError):
        ReadScope(tenant_id="t-1", every_tenant=True)
    with pytest.raises(ValidationError):
        ReadScope.of_tenant("  ")


@pytest.mark.parametrize(
    ("cross_tenant", "customer", "expected"),
    [
        (True, None, ReadScope.all_tenants()),
        (True, "  ", ReadScope.all_tenants()),
        (True, "cust", ReadScope.of_tenant("t-token")),
        (False, None, ReadScope.of_tenant("t-token")),
        (False, "cust", ReadScope.of_tenant("t-token")),
    ],
)
def test_scope_for_caller(cross_tenant: bool, customer: str | None, expected: ReadScope) -> None:
    scope = ReadScope.for_caller(
        cross_tenant=cross_tenant, customer_id=customer, tenant_id="t-token"
    )
    assert scope == expected

"""Participants of the Squad Studio: agents and personas in one card list (PART-01..05).

Port of ``apps/api-ai-squad/src/ai_crew/participantes.py``. The reader hands over raw card
rows (agents of ``ai_crew``, personas of ``personas``); the presentation rules live here,
testable without a database:

- ``ref`` = ``<kind>:<id>``, the unique key of the list (two tenants may share an agent slug);
- ``idade`` becomes a number only when the text *is* an integer of 1 to 3 digits;
- persona ``tags`` = ``"<idade> anos"``, profession and city, only the non-empty ones;
- :class:`ParticipantFilter`: the list's filters and their conflicts (422);
- :class:`ParticipantPosition`: the keyset position of a card — ``lower(name)`` under the
  database's ICU collation, then ``ref``, agents and personas interleaved (AD-14). Ordering,
  the merge of both kinds, tenant precedence by slug and the filters themselves run in SQL (a
  page cannot depend on post-processing, AD-13/AD-14).

Only card fields exist here: the agent's ``persona``/``model`` and the persona's ``dados``/
``prompt_simulacao`` are never part of these objects (PART-03).
"""

import re
from dataclasses import dataclass
from enum import StrEnum

from app.shared.domain.errors import ValidationError

_AGE = re.compile(r"\d{1,3}")

#: Longest accepted search text, after trimming.
MAX_QUERY_LENGTH = 200

#: ``archetype`` of a stakeholder agent; every other archetype is an expert.
STAKEHOLDER_ARCHETYPE = "stakeholder"


class ParticipantKind(StrEnum):
    AGENT = "agent"
    PERSONA = "persona"


class AgentClass(StrEnum):
    """Studio sub-tabs of the agents: ``stakeholder`` archetype or any other (expert)."""

    EXPERT = "expert"
    STAKEHOLDER = "stakeholder"


@dataclass(frozen=True, slots=True)
class ParticipantFilter:
    """Filters of the list. ``agent_class`` implies agents, ``group_id`` implies personas;
    combining either with the other kind is a contradiction (422), never an empty page.
    ``q`` is trimmed; a blank ``q`` or ``group_id`` means no filter."""

    kind: ParticipantKind | None = None
    agent_class: AgentClass | None = None
    group_id: str | None = None
    q: str | None = None

    def __post_init__(self) -> None:
        q = (self.q or "").strip() or None
        group_id = (self.group_id or "").strip() or None
        object.__setattr__(self, "q", q)
        object.__setattr__(self, "group_id", group_id)
        if q is not None and len(q) > MAX_QUERY_LENGTH:
            raise ValidationError(f"q must have at most {MAX_QUERY_LENGTH} characters")
        if self.agent_class is not None and self.kind is ParticipantKind.PERSONA:
            raise ValidationError("agent_class only applies to agents, not to kind=persona")
        if group_id is not None and self.agent_class is not None:
            raise ValidationError("group_id (personas) cannot be combined with agent_class")
        if group_id is not None and self.kind is ParticipantKind.AGENT:
            raise ValidationError("group_id only applies to personas, not to kind=agent")

    @property
    def wants_agents(self) -> bool:
        return self.kind in (None, ParticipantKind.AGENT) and self.group_id is None

    @property
    def wants_personas(self) -> bool:
        return self.kind in (None, ParticipantKind.PERSONA) and self.agent_class is None


@dataclass(frozen=True, slots=True)
class ParticipantPosition:
    """Keyset position of a card: ``(name_key, ref)``, whatever its kind (AD-14). ``name_key``
    is ``lower(name)`` as the DATABASE computes it and is compared under the ICU collation
    the adapter names — comparing it in Python would skip or repeat rows at a page boundary."""

    name_key: str
    ref: str

    def __post_init__(self) -> None:
        if not any(self.ref.startswith(f"{kind}:") for kind in ParticipantKind):
            raise ValidationError("position ref is not a participant ref")


@dataclass(frozen=True, slots=True)
class Keyed[R]:
    """A card row with the ``lower(name)`` the database sorted it by."""

    name_key: str
    row: R


@dataclass(frozen=True, slots=True)
class ReadScope:
    """What a participant read sees: every tenant, or one tenant (plus the shared agents).

    An explicit object instead of ``tenant_id: str | None``: "every tenant" must be asked for
    by name (:meth:`all_tenants`), never be what a forgotten default or a failed lookup produces.
    """

    tenant_id: str | None = None
    every_tenant: bool = False

    def __post_init__(self) -> None:
        if self.every_tenant == (self.tenant_id is not None):
            raise ValidationError("a read scope is either every tenant or exactly one tenant")
        if self.tenant_id is not None and not self.tenant_id.strip():
            raise ValidationError("tenant id must not be blank")

    @classmethod
    def all_tenants(cls) -> "ReadScope":
        return cls(every_tenant=True)

    @classmethod
    def of_tenant(cls, tenant_id: str) -> "ReadScope":
        return cls(tenant_id=tenant_id)

    @classmethod
    def for_caller(
        cls, *, cross_tenant: bool, customer_id: str | None, tenant_id: str
    ) -> "ReadScope":
        """PART-02: a cross-tenant caller (``mjv-admin``) without a customer sees everything;
        anyone else sees its tenant (for ``mjv-admin`` with a customer, already that customer)."""
        if cross_tenant and not (customer_id or "").strip():
            return cls.all_tenants()
        return cls.of_tenant(tenant_id)


@dataclass(frozen=True, slots=True)
class AgentCardRow:
    """Current version of an active agent, card columns only."""

    identity_id: int
    slug: str
    name: str
    archetype: str
    description: str | None
    avatar_url: str | None
    group_label: str | None
    traits: tuple[str, ...]
    tenant_id: str | None


@dataclass(frozen=True, slots=True)
class PersonaCardRow:
    """A persona with its group; ``tenant_id`` is the GROUP's. Demographics are raw text."""

    id: str
    name: str | None
    group_id: str
    group_label: str | None
    group_description: str | None
    tenant_id: str
    idade: str | None
    genero: str | None
    profissao: str | None
    cidade: str | None


#: A card row of either kind, as one page of the merged list carries them.
type ParticipantRow = AgentCardRow | PersonaCardRow


@dataclass(frozen=True, slots=True)
class ParticipantGroup:
    id: str | None
    label: str
    description: str | None


@dataclass(frozen=True, slots=True)
class Demographics:
    idade: int | None
    genero: str | None
    profissao: str | None
    cidade: str | None


@dataclass(frozen=True, slots=True)
class AgentParticipant:
    ref: str
    slug: str
    archetype: str
    name: str
    description: str | None
    avatar_url: str | None
    group: ParticipantGroup | None
    tags: tuple[str, ...]
    tenant_id: str | None
    kind: ParticipantKind = ParticipantKind.AGENT


@dataclass(frozen=True, slots=True)
class PersonaParticipant:
    ref: str
    id: str
    name: str
    group: ParticipantGroup
    demographics: Demographics
    tags: tuple[str, ...]
    tenant_id: str
    description: None = None
    avatar_url: None = None
    kind: ParticipantKind = ParticipantKind.PERSONA


type Participant = AgentParticipant | PersonaParticipant


@dataclass(frozen=True, slots=True)
class PersonaGroupCount:
    """A persona group of the scope and how many of the scope's personas it has."""

    id: str
    label: str
    description: str | None
    count: int


def agent_ref(identity_id: int) -> str:
    return f"{ParticipantKind.AGENT}:{identity_id}"


def persona_ref(persona_id: str) -> str:
    return f"{ParticipantKind.PERSONA}:{persona_id}"


def parse_age(value: str | None) -> int | None:
    """``"35"`` → 35; ``"35 anos"``, ``"35.5"``, ``"trinta"``, ``"1234"`` → ``None``: the card
    shows less, never an invented age."""
    if value is None:
        return None
    stripped = value.strip()
    return int(stripped) if _AGE.fullmatch(stripped) else None


def persona_tags(idade: int | None, profissao: str | None, cidade: str | None) -> tuple[str, ...]:
    candidates = [f"{idade} anos" if idade is not None else None, profissao, cidade]
    return tuple(c.strip() for c in candidates if c is not None and c.strip())


def agent_participant(row: AgentCardRow) -> AgentParticipant:
    return AgentParticipant(
        ref=agent_ref(row.identity_id),
        slug=row.slug,
        archetype=row.archetype,
        name=row.name or "",
        description=row.description,
        avatar_url=row.avatar_url,
        group=ParticipantGroup(None, row.group_label, None) if row.group_label else None,
        tags=tuple(row.traits),
        tenant_id=row.tenant_id,
    )


def persona_participant(row: PersonaCardRow) -> PersonaParticipant:
    idade = parse_age(row.idade)
    return PersonaParticipant(
        ref=persona_ref(row.id),
        id=row.id,
        name=row.name or "",
        group=ParticipantGroup(row.group_id, row.group_label or "", row.group_description),
        demographics=Demographics(idade, row.genero, row.profissao, row.cidade),
        tags=persona_tags(idade, row.profissao, row.cidade),
        tenant_id=row.tenant_id,
    )


def position_of(item: Participant, name_key: str) -> ParticipantPosition:
    return ParticipantPosition(name_key, item.ref)

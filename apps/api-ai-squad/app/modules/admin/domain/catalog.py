"""Library catalog cards: agents and squads as the web library shows them (LIB-01/02/04).

Port of the presentation rules of ``apps/api-ai-squad/src/catalog_profiles.py`` and
``store_catalog.py`` (copied, never imported). The reader hands over raw rows of the current
versions in ``ai_crew``; the rules that turn them into the front's ``Expert``/``ExpertSquad``
cards live here, testable without a database:

- ``role`` = the archetype's label (:data:`ROLE_LABELS`); an unknown archetype counts as
  ``expert`` (:func:`normalize_archetype`) — the caller logs it, the card never breaks;
- ``kind`` = ``stakeholder`` for the stakeholder archetype, ``expert`` otherwise;
- ``sexo``/``idade``/``tone``: no source in ``ai_crew``, so the legacy deterministic fallback
  seeded by :func:`hash_slug` (the technique of ``hashString`` in ``LibraryView.tsx``);
- a skill's ``icon`` comes from :data:`METHOD_ICONS`, else :data:`DEFAULT_METHOD_ICON`;
- a squad is ``live`` when it has a published version, ``preview`` otherwise (the library only
  lists published squads, so its cards are always ``live``); a member's ``skillIds`` are all of
  the expert's methods.

Only card fields exist here: an agent's ``model``/``persona`` and a squad's ``context``/
``posture``/``quality_gate_*`` are prompt text and are never part of these objects.
"""

from dataclasses import dataclass
from enum import StrEnum

from app.modules.admin.domain.participants import STAKEHOLDER_ARCHETYPE

#: Archetype that stands for every unknown one.
DEFAULT_ARCHETYPE = "expert"

#: Presentation label by archetype (legacy ``_ROTULO_ARQUETIPO``). Never empty: the front
#: builds prose with ``expert.role.toLowerCase()``.
ROLE_LABELS: dict[str, str] = {
    "expert": "Especialista",
    "thinking-lens": "Lente de pensamento",
    "stakeholder": "Stakeholder",
    "evaluator": "Avaliador",
    "synthesizer": "Sintetizador",
}

#: Avatar fallback tones (the front's ``ExpertTone`` palette), in the legacy order.
TONES: tuple[str, ...] = ("blue", "violet", "teal", "amber", "indigo", "rose")

#: Age of every agent card: ``ai_crew`` has no age.
DEFAULT_IDADE = 35

#: Icon of a linked method (the front's ``SkillIconKey``), copied from the legacy map.
METHOD_ICONS: dict[str, str] = {
    "abstraction-laddering": "patterns",
    "actors-map": "stakeholders",
    "affinity-diagram": "organize",
    "analogies-metaphors": "provocation",
    "backcasting": "scenarios",
    "balancing-feedback-loop": "patterns",
    "brainstorming": "brainstorm",
    "business-model-canvas": "market",
    "causes-diagram": "analysis",
    "competitive-landscape": "competitive",
    "concept-card": "concept",
    "customer-experience-map": "observation",
    "decision-matrix": "scoring",
    "design-fiction": "vision",
    "empathy-map": "empathy",
    "experience-map": "observation",
    "fast-idea-generator": "lateral",
    "fishbone-diagram": "risk",
    "frame-challenge": "reframe",
    "futures-wheel": "vision",
    "guiding-criteria": "checklist",
    "how-might-we": "hmw",
    "iceberg-model": "analysis",
    "issue-tree": "analysis",
    "market-sizing": "market",
    "people-connections-map": "interdependence",
    "problem-definition": "hmw",
    "prototype-testing-plan": "prototype",
    "readout-crisis": "synthesis",
    "readout-workshop": "synthesis",
    "reframing": "reframe",
    "regulatory-landscape": "compliance",
    "reinforcing-feedback-loop": "patterns",
    "risk-matrix": "risk",
    "scenario-planning": "scenarios",
    "sensorial-brainstorming": "brainstorm",
    "stakeholders-map": "stakeholders",
    "steep-pestel": "context",
    "swot-analysis": "analysis",
    "target-group": "empathy",
    "tech-radar": "tech",
    "technology-impact-assessment": "tech",
    "wwwwwh": "interview",
}

#: Icon of a method without an entry in :data:`METHOD_ICONS`: generic, never a broken render.
DEFAULT_METHOD_ICON = "analysis"


class AgentKind(StrEnum):
    EXPERT = "expert"
    STAKEHOLDER = "stakeholder"


class SquadStatus(StrEnum):
    """A squad card's status: runnable (published) or still a draft."""

    LIVE = "live"
    PREVIEW = "preview"


# ── rows handed over by the reader ───────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class MethodRow:
    """A method linked to an agent version: active identity, current version.
    ``description`` is the link's ``purpose``, else the method's description."""

    slug: str
    name: str
    description: str | None


@dataclass(frozen=True, slots=True)
class ExpertRow:
    """Current version of an active agent visible in the scope, card columns only."""

    slug: str
    name: str
    archetype: str
    description: str | None
    avatar_url: str | None
    group_label: str | None
    traits: tuple[str, ...]
    methods: tuple[MethodRow, ...]


@dataclass(frozen=True, slots=True)
class SquadMemberRow:
    """A seat of a squad version. ``available`` is false when the agent is archived or out of
    the scope (the card drops it); ``method_slugs`` are its current version's methods and
    become the member's ``skillIds`` as they are: ``squad_method`` only links the quality-gate
    rubric (``ck_squad_method_link_kind``), so it says nothing about which skills a member uses."""

    expert_slug: str
    available: bool
    method_slugs: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class SquadRow:
    """The chosen version of an active squad visible in the scope: the published one when
    ``published_version_id`` is set, else the highest (the library reader only hands over
    published squads)."""

    slug: str
    name: str
    description: str | None
    published_version_id: int | None
    orchestrator_title: str | None
    members: tuple[SquadMemberRow, ...]


# ── cards ────────────────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class SkillCard:
    id: str
    name: str
    description: str
    icon: str


@dataclass(frozen=True, slots=True)
class ExpertCard:
    id: str
    name: str
    role: str
    description: str
    traits: tuple[str, ...]
    kind: AgentKind
    archetype: str
    group: str | None
    avatar_url: str | None
    sexo: str
    idade: int
    tone: str
    skills: tuple[SkillCard, ...]


@dataclass(frozen=True, slots=True)
class SquadMemberCard:
    expert_id: str
    skill_ids: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class SquadCard:
    id: str
    name: str
    mission: str
    status: SquadStatus
    #: The orchestrator is the engine, not an agent of ``ai_crew``: no ``squad_role``
    #: archetype marks a lead, so the card has none.
    lead_id: str
    lead_title: str
    keywords: tuple[str, ...]
    members: tuple[SquadMemberCard, ...]
    engine_slug: str


# ── rules ────────────────────────────────────────────────────────────────────


def hash_slug(slug: str) -> int:
    """Stable 32-bit hash by code point: ``h = h * 31 + ord(ch)`` (legacy ``hash_slug``)."""
    h = 0
    for ch in slug:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h


def is_known_archetype(archetype: str) -> bool:
    return archetype in ROLE_LABELS


def normalize_archetype(archetype: str) -> str:
    """The archetype itself when known, else :data:`DEFAULT_ARCHETYPE`."""
    return archetype if is_known_archetype(archetype) else DEFAULT_ARCHETYPE


def role_label(archetype: str) -> str:
    return ROLE_LABELS[normalize_archetype(archetype)]


def agent_kind(archetype: str) -> AgentKind:
    if normalize_archetype(archetype) == STAKEHOLDER_ARCHETYPE:
        return AgentKind.STAKEHOLDER
    return AgentKind.EXPERT


def fallback_sexo(slug: str) -> str:
    return "Feminino" if hash_slug(slug) % 2 == 0 else "Masculino"


def fallback_idade(slug: str) -> int:
    """Same signature as the other fallbacks; ``ai_crew`` has no age, so it is constant."""
    return DEFAULT_IDADE


def fallback_tone(slug: str) -> str:
    return TONES[hash_slug(slug) % len(TONES)]


def has_method_icon(slug: str) -> bool:
    return slug in METHOD_ICONS


def method_icon(slug: str) -> str:
    return METHOD_ICONS.get(slug, DEFAULT_METHOD_ICON)


def squad_status(published_version_id: int | None) -> SquadStatus:
    return SquadStatus.LIVE if published_version_id is not None else SquadStatus.PREVIEW


def expert_card(row: ExpertRow) -> ExpertCard:
    return ExpertCard(
        id=row.slug,
        name=row.name,
        role=role_label(row.archetype),
        description=row.description or "",
        traits=tuple(row.traits),
        kind=agent_kind(row.archetype),
        archetype=normalize_archetype(row.archetype),
        group=row.group_label or None,
        avatar_url=row.avatar_url or None,
        sexo=fallback_sexo(row.slug),
        idade=fallback_idade(row.slug),
        tone=fallback_tone(row.slug),
        skills=tuple(
            SkillCard(
                id=m.slug,
                name=m.name,
                description=m.description or "",
                icon=method_icon(m.slug),
            )
            for m in row.methods
        ),
    )


def squad_card(row: SquadRow) -> SquadCard:
    """The card of a squad; unavailable members are dropped."""
    return SquadCard(
        id=row.slug,
        name=row.name,
        mission=row.description or "",
        status=squad_status(row.published_version_id),
        lead_id="",
        lead_title=row.orchestrator_title or "",
        keywords=(),
        members=tuple(
            SquadMemberCard(m.expert_slug, m.method_slugs) for m in row.members if m.available
        ),
        engine_slug=row.slug,
    )

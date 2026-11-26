"""Write bodies of the four library entities: what an admin sends on create and update.

Same fields as the v3 contract of ``apps/api-ai-squad`` (``v3-reference.md`` §1), plus the
execution settings of the v4 engine (spec EXEC-01..03): ``output_schema`` on methods,
``max_tool_calls`` on agents and ``completion_criteria`` on squad phases. Edges between
entities are by **slug**, never by internal id.

Deliberately absent, as in v3: the agent ``model`` and the squad
``quality_gate_judge_model`` (no route reveals or lets a client pick the LLM), and
``tenant_id``/``created_by``/``origin``/``source_path``/``content_hash``, which the server
stamps. ``model``, ``quality_gate_judge_model`` and ``origin`` are inherited from the
previous version (:class:`InheritedValues`).
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from enum import StrEnum

from app.modules.admin.domain.json_types import JsonObject, JsonValue


class EntityKind(StrEnum):
    """API name of each entity; ``table`` is its identity table in ``ai_crew``."""

    AGENT = "agent"
    METHOD = "method"
    DOSSIER = "dossier"
    SQUAD = "squad"

    @property
    def table(self) -> str:
        return "expert" if self is EntityKind.AGENT else self.value

    @property
    def purgeable(self) -> bool:
        """Whether an archived item of this kind may be deleted for good (PFS-04). Methods
        and dossiers only archive: other versions point to them with ``RESTRICT`` edges."""
        return self in (EntityKind.SQUAD, EntityKind.AGENT)


class Archetype(StrEnum):
    EXPERT = "expert"
    THINKING_LENS = "thinking-lens"
    STAKEHOLDER = "stakeholder"
    EVALUATOR = "evaluator"
    SYNTHESIZER = "synthesizer"


class MethodKind(StrEnum):
    TECHNIQUE = "technique"
    FRAMEWORK = "framework"
    RUBRIC = "rubric"


class HumanReview(StrEnum):
    """``squad_phase.hitl``."""

    NEVER = "nunca"
    MANUAL = "manual"
    ALWAYS = "sempre"


class ValidationDegree(StrEnum):
    """``validacao-humana.grau`` of the method card: whether the user must close it."""

    SUGGESTED = "sugerida"
    REQUIRED = "obrigatoria"


class VersionStatus(StrEnum):
    DRAFT = "draft"
    PUBLISHED = "published"


# ───────────────────────────── agent ─────────────────────────────


@dataclass(frozen=True, slots=True)
class AgentMethodLink:
    method_slug: str
    ordinal: int
    purpose: str | None = None
    modes: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class AgentSliceLink:
    filename: str
    purpose: str | None = None


@dataclass(frozen=True, slots=True)
class AgentDossierLink:
    dossier_slug: str
    slices: tuple[AgentSliceLink, ...] = ()


@dataclass(frozen=True, slots=True)
class AgentBody:
    slug: str
    name: str
    archetype: Archetype
    description: str | None = None
    persona: str | None = None
    tensions: tuple[str, ...] = ()
    uses_methods: bool = False
    uses_dossiers: bool = False
    uses_datasets: bool = False
    default_knowledge: tuple[str, ...] = ()
    avatar_url: str | None = None
    group_label: str | None = None
    traits: tuple[str, ...] = ()
    methods: tuple[AgentMethodLink, ...] = ()
    dossiers: tuple[AgentDossierLink, ...] = ()
    # Execution setting (EXEC-02): ``None`` = engine default.
    max_tool_calls: int | None = None


# ───────────────────────────── method ─────────────────────────────


@dataclass(frozen=True, slots=True)
class HumanValidation:
    """``validacao-humana: {grau, motivo}``: the technique does not close without the user.
    Read by the Studio (it suggests a gate on the phase), never by the engine."""

    degree: ValidationDegree
    reason: str


@dataclass(frozen=True, slots=True)
class MethodBody:
    slug: str
    name: str
    kind: MethodKind
    description: str | None = None
    sources: tuple[str, ...] = ()
    modes: tuple[str, ...] = ()
    body: str | None = None
    visual_artifact_path: str | None = None
    # ``gera:`` of the vault: slugs of the deliverable modules the method knows how to fill.
    generates: tuple[str, ...] = ()
    human_validation: HumanValidation | None = None
    # Execution setting (EXEC-01): ``None`` = engine default output schema.
    output_schema: JsonObject | None = None


# ───────────────────────────── dossier ─────────────────────────────


@dataclass(frozen=True, slots=True)
class DossierSlice:
    filename: str
    slice: str
    ordinal: int
    sources: tuple[str, ...] = ()
    body: str | None = None
    description: str | None = None  # v4_0018

    def content_differs(self, other: "DossierSlice") -> bool:
        """v3 rule for a new slice version: ``slice``, ``sources``, ``body``, ``description``
        or ``ordinal`` changed, with empty and absent treated as equal (``or None``)."""
        return (
            (self.slice or None) != (other.slice or None)
            or (self.sources or None) != (other.sources or None)
            or (self.body or None) != (other.body or None)
            or (self.description or None) != (other.description or None)
            or self.ordinal != other.ordinal
        )


@dataclass(frozen=True, slots=True)
class DossierBody:
    slug: str
    name: str
    description: str | None = None
    sources: tuple[str, ...] = ()
    index_body: str | None = None
    slices: tuple[DossierSlice, ...] = ()


# ───────────────────────────── squad ─────────────────────────────


@dataclass(frozen=True, slots=True)
class SquadSeat:
    """A seat of the cast, ``(squad, ordinal)`` (D-9: the seat absorbed the role). The agent is
    ``None`` while drafting (a vacancy); publishing requires one in every seat. The same agent
    may sit twice. ``legacy_role_id`` is the v3 role the seat came from: it keeps the engine's
    step keys and the ``tasks`` keyed by role alive until wave C."""

    ordinal: int
    agent_slug: str | None = None
    archetype: Archetype | None = None
    focus: str | None = None
    dossier_slug: str | None = None
    legacy_role_id: str | None = None


@dataclass(frozen=True, slots=True)
class SquadRole:
    """v3 payload only (``roles``): translated into seats by ``acervo.seats_from_roles``."""

    role_id: str
    ordinal: int
    archetype: Archetype | None = None
    hint: str | None = None


@dataclass(frozen=True, slots=True)
class SquadPhase:
    phase_id: str
    ordinal: int
    name: str | None = None
    primitive: str | None = None
    # Who the phase convenes (D-2): seats by ordinal, plus the vault's two wildcards.
    seat_ordinals: tuple[int, ...] = ()
    participants_all: bool = False
    includes_synthesizer: bool = False
    tasks: Mapping[str, JsonValue] = field(default_factory=dict)
    rounds: tuple[str, ...] = ()
    slots: Mapping[str, JsonValue] = field(default_factory=dict)
    artifact: str | None = None
    variant: str | None = None
    gate: str | None = None
    hitl: HumanReview = HumanReview.NEVER
    task: str | None = None
    budget: int | None = None
    consolidate: str | None = None
    writer: str | None = None
    # Execution setting (EXEC-03): ``None`` = falls back to ``gate``.
    completion_criteria: str | None = None
    # Methods pre-injected into the turn (MET-09): ``None`` = default behaviour.
    inject_methods: int | None = None


@dataclass(frozen=True, slots=True)
class SquadMember:
    """v3 payload only (``members``): translated into seats by ``acervo.seats_from_roles``."""

    agent_slug: str
    role_id: str
    ordinal: int
    dossier_slug: str | None = None


@dataclass(frozen=True, slots=True)
class SquadBody:
    slug: str
    name: str
    description: str | None = None
    language: str = "pt-BR"
    orchestrator_title: str | None = None
    context: str | None = None
    posture: tuple[str, ...] = ()
    backbone: str | None = None
    recipe_origin: str | None = None
    quality_gate_enabled: bool = False
    objective_goal: str | None = None
    objective_decision: str | None = None
    objective_truth: str | None = None
    context_strategic: str | None = None
    seats: tuple[SquadSeat, ...] = ()
    phases: tuple[SquadPhase, ...] = ()
    quality_gate_rubric: str | None = None
    readout_template: str | None = None
    synthesizer_fallback_agent_slug: str | None = None
    # The deliverable layout the author chose (``{cabecalho, abas}``); None = not declared.
    deliverable_layout: JsonObject | None = None


type EntityBody = AgentBody | MethodBody | DossierBody | SquadBody


def kind_of(body: EntityBody) -> EntityKind:
    match body:
        case AgentBody():
            return EntityKind.AGENT
        case MethodBody():
            return EntityKind.METHOD
        case DossierBody():
            return EntityKind.DOSSIER
        case SquadBody():
            return EntityKind.SQUAD


# ───────────────────────────── inherited ─────────────────────────────

INITIAL_SQUAD_ORIGIN = "panel"


@dataclass(frozen=True, slots=True)
class InheritedValues:
    """Columns the body never carries; a new version copies them from the current one.

    agent → ``model``; squad → ``quality_gate_judge_model`` and ``origin``.
    """

    model: str | None = None
    quality_gate_judge_model: str | None = None
    origin: str | None = None

    @classmethod
    def initial(cls, kind: EntityKind) -> "InheritedValues":
        """Values of a brand-new identity (v3: ``origin='panel'`` for squads, else NULL)."""
        return cls(origin=INITIAL_SQUAD_ORIGIN if kind is EntityKind.SQUAD else None)

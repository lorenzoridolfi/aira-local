"""Session plan for the ``graph`` engine (design §4, LG-10, LG-12, LG-31, LG-32).

A ``SessionPlan`` is a second, read-only view of the same published ``squad_version`` the
``Workflow`` comes from. It carries what the phase engine of the legacy v2 needs: the squad
framing (title, language, context, posture), the synthesizer fallback seat and, per phase,
the primitive, the seats that sit in it, the authored tasks, the rounds, the variant and the
consolidation mode.

Everything here comes from what the v4 admin writes (decision D-4 revised). Recipe fields
that do not exist in that structure (``fields``, ``inject``, ``units``, ``unit``,
``units_from``) are not represented; the engine applies the v2 defaults instead (D-10).
``squad_phase.budget`` is ignored by this engine (D-9) and ``writer`` is derived, never read
as an instruction (D-12).
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from enum import StrEnum
from types import MappingProxyType

from app.shared.domain.errors import ValidationError

from .workflow import HumanReview

# Primitives with a dedicated path in the engine (legacy ``_run_phase``). Any other value is a
# lens phase (participants consolidated by the orchestrator) or, with no members, an
# orchestrator-only consolidation.
PRIMITIVE_FRAME_CHALLENGE = "frame-challenge"
PRIMITIVE_SYNTHESIS = "synthesis"
PRIMITIVE_ROUND_ROBIN = "round-robin"

# ``participants`` wildcard written by the Studio (D-11).
PARTICIPANTS_ALL = "all"

# ``participants`` entry that asks for the squad's top-level synthesizer (legacy role name).
SYNTHESIZER_PARTICIPANT = "synthesizer"

# Reserved keys of ``squad_phase.tasks`` addressed to the orchestrator, not to a seat.
ORCHESTRATOR_TASK_KEY = "orchestrator"
ORCHESTRATOR_AUTO_TASK_KEY = "orchestrator_auto"


class ConsolidateMode(StrEnum):
    """``squad_phase.consolidate`` as the ``graph`` engine executes it (LG-14)."""

    SYNTHESIZE = "synthesize"
    RECORD = "record"
    NONE = "none"


def parse_consolidate(value: str | None) -> ConsolidateMode:
    """Mirror of the legacy loader ``_consolidate``: null, blank or unknown → ``synthesize``.

    SPEC_DEVIATION (spec "Fora do escopo"): ``transpose`` is recognized but executed as
    ``synthesize`` in this wave; the transposed consolidation is wave 2.
    """
    normalized = (value or "").strip().lower()
    if normalized == ConsolidateMode.RECORD:
        return ConsolidateMode.RECORD
    if normalized == ConsolidateMode.NONE:
        return ConsolidateMode.NONE
    return ConsolidateMode.SYNTHESIZE


@dataclass(frozen=True, slots=True)
class SeatSlice:
    """A dossier slice the seat may open (``expert_dossier_slice`` + ``purpose``)."""

    ref: str
    purpose: str = ""


@dataclass(frozen=True, slots=True)
class SeatMethod:
    """A published method the seat may open (``expert_method`` + ``purpose``/``modes``)."""

    slug: str
    purpose: str = ""
    modes: tuple[str, ...] = ()
    #: ``method_version.description``: what the orchestrator reads when it convenes the phase.
    description: str = ""


@dataclass(frozen=True, slots=True)
class Seat:
    """An expert seated in the squad, as a lens of the session.

    ``expert_key`` is the expert slug (the "agent slug" of the Studio); ``role_id`` is the
    seat of the recipe it occupies. ``persona`` is ``orch_expert_settings.system_prompt``
    or, without it, ``expert_version.persona`` (LG-22).
    """

    expert_key: str
    version: int
    name: str
    role_id: str
    persona: str
    dossier_slices: tuple[SeatSlice, ...] = ()
    methods: tuple[SeatMethod, ...] = ()
    #: ``expert_version.description`` and ``archetype``: the seat as the orchestrator sees it
    #: when it convenes the phase (never sent to the lens itself).
    description: str = ""
    archetype: str = ""

    def __post_init__(self) -> None:
        if not self.expert_key.strip():
            raise ValidationError("seat expert_key must not be blank")
        object.__setattr__(self, "name", self.name.strip() or self.expert_key)
        object.__setattr__(self, "description", self.description.strip())
        object.__setattr__(self, "archetype", self.archetype.strip())


def seat_in_phase(participants: Sequence[str], role_id: str, slug: str | None = None) -> bool:
    """Does the seat ``role_id`` (occupied by agent ``slug``) sit in a phase? (D-11)

    Port of the Studio ``seatInPhase`` (``apps/web/.../compose/page/phase-module.ts``):
    ``participants`` holds ``all``, agent slugs or legacy ``role_id`` values.
    """
    if PARTICIPANTS_ALL in participants:
        return True
    if slug is not None and slug in participants:
        return True
    return role_id in participants


def resolve_participants(participants: Sequence[str], seats: Iterable[Seat]) -> tuple[Seat, ...]:
    """The squad seats that sit in a phase, in the given seat order (D-11).

    Empty ``participants`` means no member (orchestrator-only phase), as in the legacy
    ``_resolve_members``.
    """
    if not participants:
        return ()
    return tuple(s for s in seats if seat_in_phase(participants, s.role_id, s.expert_key))


@dataclass(frozen=True, slots=True)
class PhaseSpec:
    """One ``squad_phase`` as the ``graph`` engine runs it."""

    key: str
    name: str
    ordinal: int
    primitive: str
    members: tuple[Seat, ...] = ()
    tasks: Mapping[str, str] = field(default_factory=lambda: MappingProxyType({}), hash=False)
    rounds: tuple[str, ...] = ()
    variant: str | None = None
    consolidate: ConsolidateMode = ConsolidateMode.SYNTHESIZE
    gate: str | None = None
    #: The wildcards of the phase (``all``, ``synthesizer``), kept for the legacy synthesizer
    #: bind (``_binda_synthesizer``). Who sits is ``members`` (``squad_phase_seat`` since
    #: ``v4_0012``); before that this held the raw ``squad_phase.participants``.
    participants: tuple[str, ...] = ()
    #: ``squad_phase.artifact``: the trail name of the phase output (e.g. ``04-refinamento``),
    #: used by the deliverable for the grounding corpus header and the source anchors (IN-01).
    #: Blank → ``None`` (consumers fall back to the phase key, as the legacy does).
    artifact: str | None = None
    #: ``squad_phase.hitl``: ``manual`` and ``sempre`` pause the run after the phase closes
    #: (HITL-01, D-1: the session's Auto/Manual mode does not matter).
    human_review: HumanReview = HumanReview.NEVER
    #: ``orch_phase_settings.inject_methods`` (MET-11): ``None`` = every method of the seat,
    #: ``0`` = none, ``N`` = up to N methods chosen by the lens.
    inject_methods: int | None = None

    def __post_init__(self) -> None:
        if not self.key.strip():
            raise ValidationError("phase key must not be blank")
        if self.inject_methods is not None and self.inject_methods < 0:
            raise ValidationError(f"phase {self.key}: inject_methods must be >= 0")
        object.__setattr__(
            self, "participants", tuple(p.strip() for p in self.participants if p and p.strip())
        )
        if self.ordinal < 0:
            raise ValidationError(f"phase {self.key}: ordinal must be >= 0")
        object.__setattr__(self, "name", self.name.strip() or self.key)
        object.__setattr__(self, "primitive", self.primitive.strip())
        object.__setattr__(self, "tasks", MappingProxyType(dict(self.tasks)))
        object.__setattr__(self, "variant", (self.variant or "").strip() or None)
        object.__setattr__(self, "gate", (self.gate or "").strip() or None)
        object.__setattr__(self, "artifact", (self.artifact or "").strip() or None)

    @property
    def pauses(self) -> bool:
        """The run waits for the user after this phase closes (HITL-01)."""
        return self.human_review is not HumanReview.NEVER

    @property
    def has_members(self) -> bool:
        return bool(self.members)

    @property
    def wants_synthesizer(self) -> bool:
        """Legacy ``_binda_synthesizer``: ``synthesizer`` listed in ``participants``."""
        return SYNTHESIZER_PARTICIPANT in self.participants

    def task_for(self, seat: Seat) -> str | None:
        """Authored task of a seat: ``tasks[slug]``, then ``tasks[role_id]`` — the order of the
        Studio's ``seatTask`` (``phase-module.ts``), which writes these keys.

        Blank texts count as absent. ``None`` means "use the primitive generic task".
        """
        for key in (seat.expert_key, seat.role_id):
            text = (self.tasks.get(key) or "").strip()
            if text:
                return text
        return None

    def orchestrator_task(self, *, auto: bool) -> str | None:
        """Authored orchestrator guidance (legacy ``_orch_task``).

        In autonomous mode ``tasks['orchestrator_auto']`` wins when present. A gate phase
        without it never gets ``tasks['orchestrator']`` (authored for a present user): it
        returns ``None`` and :meth:`needs_auto_gate_guidance` tells the prompt builder to use
        the legacy ``_AUTO_GATE_GUIDANCE`` text. Otherwise ``tasks['orchestrator']``.
        """
        if auto:
            text = (self.tasks.get(ORCHESTRATOR_AUTO_TASK_KEY) or "").strip()
            if text:
                return text
            if self.gate:
                return None
        text = (self.tasks.get(ORCHESTRATOR_TASK_KEY) or "").strip()
        return text or None

    def needs_auto_gate_guidance(self, *, auto: bool) -> bool:
        """Autonomous gate phase without ``orchestrator_auto`` (legacy ``_orch_task``)."""
        return (
            auto
            and self.gate is not None
            and not (self.tasks.get(ORCHESTRATOR_AUTO_TASK_KEY) or "").strip()
        )


@dataclass(frozen=True, slots=True)
class StrategicContext:
    """What only the orchestrator sees (vault ``arquitetura`` §7): where the session wants to
    get, and the objective chain (``squad_version.context_strategic`` and ``objective_*``).
    Never part of a lens prompt."""

    context_strategic: str = ""
    goal: str = ""
    decision: str = ""
    truth: str = ""

    def __post_init__(self) -> None:
        for name in ("context_strategic", "goal", "decision", "truth"):
            object.__setattr__(self, name, (getattr(self, name) or "").strip())

    @property
    def is_empty(self) -> bool:
        return not (self.context_strategic or self.goal or self.decision or self.truth)


@dataclass(frozen=True, slots=True)
class SessionPlan:
    """The whole session recipe of a published squad version."""

    squad_name: str
    orchestrator_title: str
    language: str
    context: str = ""
    posture: tuple[str, ...] = ()
    synthesizer: Seat | None = None
    phases: tuple[PhaseSpec, ...] = ()
    strategic: StrategicContext = field(default_factory=StrategicContext)
    # The squad's global slug and its ``personalizar`` flag: a personalizing squad gets the run
    # customer's client layer appended to ``context`` (``engine.client_layer``).
    squad_slug: str = ""
    personalizar: bool = False

    def __post_init__(self) -> None:
        if not self.phases:
            raise ValidationError(f"squad {self.squad_name}: session plan has no phase")
        ordered = tuple(sorted(self.phases, key=lambda p: p.ordinal))
        keys = [p.key for p in ordered]
        if len(set(keys)) != len(keys):
            raise ValidationError(f"squad {self.squad_name}: duplicated phase key")
        object.__setattr__(self, "phases", ordered)

    @property
    def session_roles(self) -> frozenset[str]:
        """Every ``role_id`` seated in some phase (the ``papeis`` of ``slice_lens``)."""
        return frozenset(s.role_id for p in self.phases for s in p.members)

    def phase_at(self, index: int) -> PhaseSpec | None:
        """Phase at position ``index`` (``Run.current_step_index``), ``None`` past the end."""
        if 0 <= index < len(self.phases):
            return self.phases[index]
        return None

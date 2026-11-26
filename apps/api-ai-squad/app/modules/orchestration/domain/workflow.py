"""Workflow configuration as the engine sees it (read only).

Decision D-2: a workflow is a published ``ai_crew.squad_version``; each step is a
``squad_phase``. ``id`` is the ``squad_version.id`` (``BIGINT``, decision C-1), ``key`` the
``squad.slug`` and ``version`` the ``squad_version.version``. ``allowed_methods`` is derived by
the persistence mapper (phase participants → squad experts → expert methods).

``name`` is the phase name (falls back to ``key``). ``role_guidance`` carries
``squad_phase.tasks`` (MAP-2): per-participant guidance keyed by participant key — the mapper
translates each ``role_id`` to the keys of the experts seated in that role — plus the
reserved key ``orchestrator`` for the orchestrator's own guidance. ``human_review`` is
``squad_phase.hitl`` (MAP-4): only a signal for the orchestrator, it never forces a pause.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from enum import StrEnum
from types import MappingProxyType

from app.shared.domain.errors import ValidationError


@dataclass(frozen=True, slots=True, order=True)
class MethodRef:
    """A participant + method pair, the unit the orchestrator can delegate."""

    participant_key: str
    method_key: str

    def __str__(self) -> str:
        return f"{self.participant_key}.{self.method_key}"


ORCHESTRATOR_GUIDANCE_KEY = "orchestrator"


class HumanReview(StrEnum):
    """``squad_phase.hitl`` values (MAP-4)."""

    NEVER = "nunca"
    MANUAL = "manual"
    ALWAYS = "sempre"


@dataclass(frozen=True, slots=True)
class WorkflowStep:
    ordinal: int
    key: str
    goal: str
    allowed_methods: frozenset[MethodRef]
    completion_criteria: str
    max_delegations: int
    name: str = ""
    role_guidance: Mapping[str, str] = field(
        default_factory=lambda: MappingProxyType({}), hash=False
    )
    human_review: HumanReview = HumanReview.NEVER
    #: The raw ``squad_phase.gate`` (``framing``, ``winner``…), without the
    #: ``completion_criteria`` override: the ``kind`` of the session gate (HITL-07).
    gate: str | None = None

    def __post_init__(self) -> None:
        if not self.key.strip():
            raise ValidationError("workflow step key must not be blank")
        object.__setattr__(self, "gate", (self.gate or "").strip() or None)
        if self.max_delegations < 0:
            raise ValidationError(f"step {self.key}: max_delegations must be >= 0")
        try:
            review = HumanReview(self.human_review)
        except ValueError:
            allowed = ", ".join(r.value for r in HumanReview)
            raise ValidationError(
                f"step {self.key}: human_review must be one of {allowed}"
            ) from None
        object.__setattr__(self, "human_review", review)
        object.__setattr__(self, "name", self.name.strip() or self.key)
        guidance = {k: v.strip() for k, v in self.role_guidance.items() if v.strip()}
        object.__setattr__(self, "role_guidance", MappingProxyType(guidance))

    @property
    def orchestrator_guidance(self) -> str | None:
        return self.role_guidance.get(ORCHESTRATOR_GUIDANCE_KEY)

    def guidance_for(self, participant_key: str) -> str | None:
        """Guidance of this step for one participant (never the orchestrator's own)."""
        if participant_key == ORCHESTRATOR_GUIDANCE_KEY:
            return None
        return self.role_guidance.get(participant_key)

    def allows(self, ref: MethodRef) -> bool:
        return ref in self.allowed_methods


@dataclass(frozen=True, slots=True)
class Workflow:
    id: int
    key: str
    version: int
    name: str
    steps: tuple[WorkflowStep, ...]
    is_active: bool
    #: The deliverable layout the author chose (``{cabecalho, abas}``), else ``None``.
    deliverable_layout: Mapping[str, object] | None = None

    def __post_init__(self) -> None:
        if not self.steps:
            raise ValidationError(f"workflow {self.key} must have at least one step")
        keys = [step.key for step in self.steps]
        ordinals = [step.ordinal for step in self.steps]
        if len(set(keys)) != len(keys) or len(set(ordinals)) != len(ordinals):
            raise ValidationError(f"workflow {self.key} has duplicated step keys or ordinals")
        object.__setattr__(self, "steps", tuple(sorted(self.steps, key=lambda s: s.ordinal)))

    @property
    def step_count(self) -> int:
        return len(self.steps)

    def step_at(self, index: int) -> WorkflowStep:
        if not 0 <= index < len(self.steps):
            raise ValidationError(f"step index {index} out of range for workflow {self.key}")
        return self.steps[index]

    def steps_without_methods(self) -> tuple[str, ...]:
        """Keys of steps the orchestrator could never delegate in (edge case of the spec)."""
        return tuple(step.key for step in self.steps if not step.allowed_methods)

    def all_method_refs(self) -> frozenset[MethodRef]:
        return frozenset(ref for step in self.steps for ref in step.allowed_methods)

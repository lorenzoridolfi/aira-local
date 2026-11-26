"""Explicit mappers from ``ai_crew`` rows (+ ``orch_*_settings``) to catalog domain entities.

Pure functions: no session, no I/O. The rules come from ``docs/schema-mapping.md`` §3
(decisions C-2..C-5, MAP-1..MAP-4).
"""

import logging
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from app.modules.orchestration.domain.catalog import DEFAULT_OUTPUT_SCHEMA, Method, Participant
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.workflow import (
    ORCHESTRATOR_GUIDANCE_KEY,
    HumanReview,
    MethodRef,
    WorkflowStep,
)
from app.shared.domain.errors import ValidationError

from .ai_crew_models import ExpertVersionRow, MethodRow, MethodVersionRow, SquadPhaseRow
from .own_models import ExpertSettingsModel, MethodSettingsModel, PhaseSettingsModel

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class CatalogDefaults:
    """Values used when neither ``ai_crew`` nor the ``orch_*_settings`` tables have one."""

    max_delegations_per_step: int
    max_tool_calls: int


@dataclass(frozen=True, slots=True)
class MethodRecord:
    """A method attached to an expert version: identity, published version, settings."""

    identity: MethodRow
    version: MethodVersionRow
    settings: MethodSettingsModel | None
    purpose: str | None
    # ``expert_method.modes``: the phase modes the method is declared for (session engine).
    modes: tuple[str, ...] = ()


def to_method(record: MethodRecord, *, uses_dossier: bool) -> Method | None:
    """The domain method, or ``None`` (with a warning) when its stored schema is unusable."""
    version, settings = record.version, record.settings
    description = (version.description or "").strip()
    if record.purpose and record.purpose.strip():
        purpose = record.purpose.strip()
        description = f"{description}\nNeste participante: {purpose}" if description else purpose
    instructions = (settings.instructions if settings else None) or version.body or ""
    schema: JsonObject = DEFAULT_OUTPUT_SCHEMA
    if settings is not None and settings.output_schema is not None:
        schema = settings.output_schema
    try:
        return Method(
            id=version.id,
            key=record.identity.slug,
            name=version.name,
            description=description,
            instructions=instructions,
            output_schema=schema,
            uses_dossier=uses_dossier,
        )
    except ValidationError:
        logger.warning(
            "catalog_method_skipped",
            extra={"method_key": record.identity.slug, "method_version_id": version.id},
        )
        return None


def to_participant(
    *,
    key: str,
    version: ExpertVersionRow,
    settings: ExpertSettingsModel | None,
    methods: Iterable[MethodRecord],
    defaults: CatalogDefaults,
) -> Participant:
    """C-3: ``system_prompt`` from settings or ``persona``; ``expert_version.model`` is never
    read: participants run on the participant deployment (MAP-3); ``uses_dossier`` is per expert
    and copied to every method (C-4)."""
    max_tool_calls = defaults.max_tool_calls
    if settings is not None and settings.max_tool_calls is not None:
        max_tool_calls = settings.max_tool_calls
    domain_methods: list[Method] = []
    seen: set[str] = set()
    for record in methods:
        method = to_method(record, uses_dossier=version.uses_dossiers)
        if method is None or method.key in seen:
            continue
        seen.add(method.key)
        domain_methods.append(method)
    return Participant(
        id=version.id,
        key=key,
        version=version.version,
        name=version.name,
        description=(version.description or "").strip(),
        system_prompt=((settings.system_prompt if settings else None) or version.persona or ""),
        max_tool_calls=max_tool_calls,
        methods=tuple(domain_methods),
    )


def role_guidance(
    tasks: Mapping[str, Any], experts_by_role: Mapping[str, Sequence[str]]
) -> dict[str, str]:
    """MAP-2: ``squad_phase.tasks`` is keyed by ``role_id``; the domain keys it by participant.

    The reserved key ``orchestrator`` is kept as is. Every other role's text goes to each
    expert seated in that role; roles nobody sits in are dropped.
    """
    guidance: dict[str, str] = {}
    for role_id, text in tasks.items():
        if not isinstance(text, str) or not text.strip():
            continue
        if role_id == ORCHESTRATOR_GUIDANCE_KEY:
            guidance[ORCHESTRATOR_GUIDANCE_KEY] = text
            continue
        for participant_key in experts_by_role.get(role_id, ()):
            guidance[participant_key] = text
    return guidance


def to_step(
    *,
    phase: SquadPhaseRow,
    settings: PhaseSettingsModel | None,
    experts_by_role: Mapping[str, Sequence[str]],
    methods_by_expert: Mapping[str, Sequence[str]],
    defaults: CatalogDefaults,
) -> WorkflowStep:
    """C-5 / D-2: one ``squad_phase`` → one ``WorkflowStep``.

    ``allowed_methods`` follows phase participants (role ids) → seated experts → their
    methods. A phase with no participants is an orchestrator-only step (MAP-1).
    """
    refs: set[MethodRef] = set()
    for role_id in phase.participants:
        experts = experts_by_role.get(role_id, ())
        if not experts:
            logger.warning(
                "workflow_role_without_expert",
                extra={
                    "squad_version_id": phase.squad_version_id,
                    "phase_id": phase.phase_id,
                    "role_id": role_id,
                },
            )
        for participant_key in experts:
            refs.update(
                MethodRef(participant_key, method_key)
                for method_key in methods_by_expert.get(participant_key, ())
            )
    completion = (settings.completion_criteria if settings else None) or phase.gate or ""
    max_delegations = defaults.max_delegations_per_step
    if settings is not None and settings.max_delegations is not None:
        max_delegations = settings.max_delegations
    elif phase.budget is not None:
        max_delegations = phase.budget
    try:
        review = HumanReview(phase.hitl)
    except ValueError:
        review = HumanReview.NEVER
    return WorkflowStep(
        ordinal=phase.ordinal,
        key=phase.phase_id,
        goal=(phase.task or phase.name or phase.phase_id),
        allowed_methods=frozenset(refs),
        completion_criteria=completion,
        max_delegations=max_delegations,
        name=phase.name or phase.phase_id,
        role_guidance=role_guidance(phase.tasks or {}, experts_by_role),
        human_review=review,
        gate=phase.gate,
    )

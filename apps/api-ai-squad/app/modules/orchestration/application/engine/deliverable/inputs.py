"""What the deliverable reads from the run (IN-03, DLV-04, QG-05).

The legacy ``CrewRunner._monta_o_entregavel`` handed ``build_deliverable`` the in-memory
``SessionResult``: the phase artifacts with their raw contributions, the squad members and the
prior of the whole session. The v4 run lives in ``orch_*``, so :func:`deliverable_inputs`
rebuilds the same values from the plan and the persisted steps:

- one :class:`PhaseRecord` per closed ``PHASE`` step, in plan order, with the ``LENS`` steps of
  that phase as its raw contributions, in seat order (``### Nome (papel)`` + text when the
  deliverable formats them, :func:`~...montagem.foco_da_decisao`);
- the member names, distinct, in plan order;
- the prior: ``compose_prior`` over every closed phase with ``direct =
  PRIOR_DIRECT_SYNTHESIS`` (legacy ``runner.py:1259``);
- the citable refs the lenses really received (``lens_citable_refs``), ``None`` when no lens had
  material — the source tooth stays off, as the legacy ``_fontes_da_sessao`` did.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from app.modules.orchestration.domain.deliverable.artefatos import (
    PhaseContributionRecord,
    PhaseRecord,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.session_plan import SessionPlan
from app.modules.orchestration.domain.session_text import compose_prior
from app.modules.orchestration.domain.step import (
    RunStep,
    StepKind,
    StepStatus,
    lens_citable_refs,
)
from app.shared.domain.ids import EntityId


@dataclass(frozen=True, slots=True)
class PriorSettings:
    """How the deliverable prior is composed (legacy ``PRIOR_DIRECT_*`` / ``PRIOR_SUMMARY_*``)."""

    direct: int = 3
    direct_max_chars: int = 8000
    summary_max_chars: int = 3500


@dataclass(frozen=True, slots=True)
class DeliverableInputs:
    challenge: str
    """The typed challenge, as displayed (``meta.question``, ANX-09)."""
    prompt_challenge: str
    """The challenge the section and judge prompts read: with the attachments' context
    (ANX-08)."""
    squad_name: str
    orchestrator_title: str
    language: str
    member_names: tuple[str, ...]
    artifacts: tuple[PhaseRecord, ...]
    prior: str
    fontes_injetadas: frozenset[str] | None
    contexts: tuple[str, ...] = ()
    """The contexts the user accepted during the session, in order (CTX-16): the deliverable
    reads every one of them."""


def deliverable_inputs(
    plan: SessionPlan,
    steps: Sequence[RunStep],
    contents: Mapping[EntityId, JsonObject],
    *,
    challenge: str,
    prior: PriorSettings,
    adjustments: Mapping[str, str] | None = None,
    prompt_challenge: str | None = None,
    contexts: Sequence[str] = (),
) -> DeliverableInputs:
    """The deliverable inputs of a run whose phases are closed. ``adjustments`` are the gate
    adjustments the user approved, by phase key (HITL-05): they follow their phase in the
    prior. ``prompt_challenge`` is what the prompts read (default: ``challenge``).
    ``contexts`` are the texts of every context the user accepted (CTX-16)."""
    adjustments = adjustments or {}
    artifacts = tuple(_phase_records(plan, steps, contents))
    refs = lens_citable_refs(steps)
    return DeliverableInputs(
        challenge=challenge,
        prompt_challenge=challenge if prompt_challenge is None else prompt_challenge,
        squad_name=plan.squad_name,
        orchestrator_title=plan.orchestrator_title,
        language=plan.language,
        member_names=member_names(plan),
        artifacts=artifacts,
        prior=compose_prior(
            [(a.name, a.text) for a in artifacts],
            direct=prior.direct,
            direct_max_chars=prior.direct_max_chars,
            summary_max_chars=prior.summary_max_chars,
            adjustments={
                i: adjustments[a.phase_id]
                for i, a in enumerate(artifacts)
                if a.phase_id in adjustments
            },
        ),
        fontes_injetadas=refs or None,
        contexts=tuple(contexts),
    )


def member_names(plan: SessionPlan) -> tuple[str, ...]:
    """The squad members, distinct, in plan order (legacy ``_distinct(members)``).

    SPEC_DEVIATION (IN-03): the legacy listed the squad manifest members; the v4 plan only
    seats members inside phases, so the order is the first seat of each member across the
    phases. The synthesizer is not a member (legacy ``_binda_synthesizer``)."""
    return tuple(dict.fromkeys(seat.name for p in plan.phases for seat in p.members if seat.name))


def _phase_records(
    plan: SessionPlan, steps: Sequence[RunStep], contents: Mapping[EntityId, JsonObject]
) -> list[PhaseRecord]:
    succeeded = [s for s in steps if s.status is StepStatus.SUCCEEDED and s.id in contents]
    by_phase = {s.workflow_step_key: contents[s.id] for s in succeeded if s.kind is StepKind.PHASE}
    records = []
    for phase in plan.phases:
        stored = by_phase.get(phase.key)
        if stored is None:
            continue
        content = PhaseArtifactContent.from_json(stored)
        lenses = sorted(
            (s for s in succeeded if s.kind is StepKind.LENS and s.workflow_step_key == phase.key),
            key=lambda s: s.sequence,
        )
        records.append(
            PhaseRecord(
                phase_id=phase.key,
                name=phase.name,
                primitive=content.primitive,
                text=content.text,
                contributors_ok=content.contributors_ok,
                contributors_total=content.contributors_total,
                phase_ok=content.phase_ok,
                contributions=tuple(_contribution(s, contents[s.id]) for s in lenses),
                artifact=phase.artifact or "",
            )
        )
    return records


def _contribution(step: RunStep, content: JsonObject) -> PhaseContributionRecord:
    ok = content.get("ok")
    return PhaseContributionRecord(
        agent_name=_text(content, "agent_name"),
        role=_text(content, "role"),
        text=_text(content, "text"),
        agent_slug=step.participant_key or "",
        ok=ok if isinstance(ok, bool) else True,
    )


def _text(content: JsonObject, key: str) -> str:
    value = content.get(key)
    return value if isinstance(value, str) else ""


__all__ = ["DeliverableInputs", "PriorSettings", "deliverable_inputs", "member_names"]

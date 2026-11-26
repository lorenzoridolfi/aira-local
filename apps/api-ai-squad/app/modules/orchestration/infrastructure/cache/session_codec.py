"""Explicit JSON encoding of the ``SessionPlan`` kept in the Redis cache (no pickle).

``SESSION_CODEC_VERSION`` is part of every session cache key: changing the encoding (or the
domain types it mirrors) must bump it, so entries written by an older deploy are never decoded.
"""

from typing import Any

from app.modules.orchestration.domain.session_plan import (
    ConsolidateMode,
    PhaseSpec,
    Seat,
    SeatMethod,
    SeatSlice,
    SessionPlan,
    StrategicContext,
)
from app.modules.orchestration.domain.workflow import HumanReview

# ``SessionPlan.squad_slug``/``personalizar`` (client layer) did not bump the version either:
# read with ``.get``, an older entry decodes as "does not personalize", its old meaning.
# ``PhaseSpec.inject_methods`` (MET-11) did not bump the version: it is read with ``.get``,
# so an ``s5`` entry written before it decodes as ``None`` (every method), its old meaning.
# ``s5``: ``PhaseSpec.human_review`` (the phase pause, HITL-01).
# ``s4``: ``SessionPlan.strategic``, ``Seat.description``/``archetype`` and
# ``SeatMethod.description`` (phase convocation, CONV-01); ``s3`` entries lack them and are
# never decoded. ``s3``: ``PhaseSpec.artifact`` (IN-01).
SESSION_CODEC_VERSION = "s5"


def _optional_int(value: Any) -> int | None:
    return None if value is None else int(value)


def encode_seat(seat: Seat) -> dict[str, Any]:
    return {
        "expert_key": seat.expert_key,
        "version": seat.version,
        "name": seat.name,
        "role_id": seat.role_id,
        "persona": seat.persona,
        "description": seat.description,
        "archetype": seat.archetype,
        "dossier_slices": [{"ref": s.ref, "purpose": s.purpose} for s in seat.dossier_slices],
        "methods": [
            {
                "slug": m.slug,
                "purpose": m.purpose,
                "modes": list(m.modes),
                "description": m.description,
            }
            for m in seat.methods
        ],
    }


def decode_seat(data: dict[str, Any]) -> Seat:
    return Seat(
        expert_key=str(data["expert_key"]),
        version=int(data["version"]),
        name=str(data["name"]),
        role_id=str(data["role_id"]),
        persona=str(data["persona"]),
        description=str(data["description"]),
        archetype=str(data["archetype"]),
        dossier_slices=tuple(
            SeatSlice(ref=str(s["ref"]), purpose=str(s["purpose"])) for s in data["dossier_slices"]
        ),
        methods=tuple(
            SeatMethod(
                slug=str(m["slug"]),
                purpose=str(m["purpose"]),
                modes=tuple(str(x) for x in m["modes"]),
                description=str(m["description"]),
            )
            for m in data["methods"]
        ),
    )


def encode_plan(plan: SessionPlan) -> dict[str, Any]:
    return {
        "squad_name": plan.squad_name,
        "orchestrator_title": plan.orchestrator_title,
        "language": plan.language,
        "context": plan.context,
        "squad_slug": plan.squad_slug,
        "personalizar": plan.personalizar,
        "posture": list(plan.posture),
        "synthesizer": encode_seat(plan.synthesizer) if plan.synthesizer is not None else None,
        "strategic": {
            "context_strategic": plan.strategic.context_strategic,
            "goal": plan.strategic.goal,
            "decision": plan.strategic.decision,
            "truth": plan.strategic.truth,
        },
        "phases": [
            {
                "key": phase.key,
                "name": phase.name,
                "ordinal": phase.ordinal,
                "primitive": phase.primitive,
                "members": [encode_seat(seat) for seat in phase.members],
                "tasks": dict(phase.tasks),
                "rounds": list(phase.rounds),
                "variant": phase.variant,
                "consolidate": phase.consolidate.value,
                "gate": phase.gate,
                "participants": list(phase.participants),
                "artifact": phase.artifact,
                "human_review": phase.human_review.value,
                "inject_methods": phase.inject_methods,
            }
            for phase in plan.phases
        ],
    }


def decode_plan(data: dict[str, Any]) -> SessionPlan:
    synthesizer = data.get("synthesizer")
    strategic = data["strategic"]
    return SessionPlan(
        squad_name=str(data["squad_name"]),
        orchestrator_title=str(data["orchestrator_title"]),
        language=str(data["language"]),
        context=str(data["context"]),
        squad_slug=str(data.get("squad_slug") or ""),
        personalizar=bool(data.get("personalizar", False)),
        posture=tuple(str(p) for p in data["posture"]),
        synthesizer=decode_seat(synthesizer) if synthesizer is not None else None,
        strategic=StrategicContext(
            context_strategic=str(strategic["context_strategic"]),
            goal=str(strategic["goal"]),
            decision=str(strategic["decision"]),
            truth=str(strategic["truth"]),
        ),
        phases=tuple(
            PhaseSpec(
                key=str(phase["key"]),
                name=str(phase["name"]),
                ordinal=int(phase["ordinal"]),
                primitive=str(phase["primitive"]),
                members=tuple(decode_seat(seat) for seat in phase["members"]),
                tasks={str(k): str(v) for k, v in phase["tasks"].items()},
                rounds=tuple(str(r) for r in phase["rounds"]),
                variant=phase["variant"],
                consolidate=ConsolidateMode(phase["consolidate"]),
                gate=phase["gate"],
                participants=tuple(str(p) for p in phase["participants"]),
                artifact=phase["artifact"],
                human_review=HumanReview(phase["human_review"]),
                inject_methods=_optional_int(phase.get("inject_methods")),
            )
            for phase in data["phases"]
        ),
    )

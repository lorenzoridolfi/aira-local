"""What the chat card of new context and its choice share (CTX-04..15, AD-14..AD-18).

The plan phases of a ``graph`` run are the steps of the squad version it executes, in order;
the wire speaks 1-based phases (``n``, ``desde_fase``), the domain 0-based ones. The card's
``efeito`` is stored in ``orch_chat.effect`` without its state; the state (``pendente``,
``escolhido`` with the option, ``expirado``) is read from the ``orch_run_context`` row each time
the history is read (AD-14), so a reloaded room opens the card as it is now (CTX-07).
"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from app.modules.orchestration.domain.json_types import JsonObject, JsonValue
from app.modules.orchestration.domain.run import Run
from app.modules.orchestration.domain.run_context import (
    ContextChoice,
    RunContext,
    RunContextStatus,
    first_unstarted_phase,
)
from app.modules.orchestration.domain.step import RunStep
from app.modules.orchestration.domain.workflow import Workflow

CARD_EFFECT = "escolha_contexto"
"""Key of the card in ``efeito`` (AD-15)."""
ACCEPTED_EFFECT = "contexto"
"""Key of an accepted context in ``efeito`` (nota 43, ``{id, desde_fase, fase}``)."""
STATE_PENDING = "pendente"
STATE_CHOSEN = "escolhido"
STATE_EXPIRED = "expirado"

CHOICE_WIRE: dict[ContextChoice, str] = {
    ContextChoice.AHEAD: "adiante",
    ContextChoice.REDO: "refazer",
}
"""The option's word on the wire (AD-16)."""


@dataclass(frozen=True, slots=True)
class PlanPhase:
    key: str
    name: str


def plan_phases(workflow: Workflow) -> tuple[PlanPhase, ...]:
    """The phases of a ``graph`` run: the version's steps, in order (``name`` or the key)."""
    return tuple(PlanPhase(key=step.key, name=step.name or step.key) for step in workflow.steps)


def current_phase_index(run: Run, phase_count: int) -> int:
    """The 0-based phase the run is on: ``current_step_index``, or the pending rewind when it
    is earlier (those phases run again), capped to the last phase (the deliverable being
    written still reads as the last phase, so the card always has a current phase)."""
    index = run.current_step_index
    if run.rewind_from_phase is not None:
        index = min(index, run.rewind_from_phase)
    return max(0, min(index, phase_count - 1))


def ahead_since(run: Run, phase_keys: Sequence[str], steps: Iterable[RunStep]) -> int:
    """0-based first phase not started on at this instant (CTX-08, AD-17); ``len(phase_keys)``
    = only the deliverable. With a rewind pending from K, the phases from K on run again, so
    their steps (about to be removed) do not count as started."""
    current = run.current_step_index
    pending = run.rewind_from_phase
    kept = list(steps)
    if pending is not None:
        current = min(current, pending)
        redone = set(phase_keys[pending:])
        kept = [step for step in kept if step.workflow_step_key not in redone]
    return first_unstarted_phase(phase_keys, kept, current)


def phase_ref(phases: Sequence[PlanPhase], index: int) -> JsonObject:
    """``{n, chave, nome}`` of the 0-based phase ``index`` (``n`` is 1-based)."""
    phase = phases[index]
    return {"n": index + 1, "chave": phase.key, "nome": phase.name}


def card_effect(context: RunContext, phases: Sequence[PlanPhase]) -> JsonObject:
    """The stored ``efeito`` of the card (AD-15): the current phase N, the suggested phase K
    only when K < N (CTX-05) and the phases before N (none when N = 1, CTX-06)."""
    current = context.phase_index_at_proposal
    keys = [phase.key for phase in phases]
    suggested: JsonValue = None
    key = context.suggested_phase_key
    if key is not None and key in keys and keys.index(key) < current:
        suggested = {**phase_ref(phases, keys.index(key)), "motivo": context.reason or ""}
    return {
        CARD_EFFECT: {
            "id": str(context.id),
            "resumo": context.summary,
            "fase_atual": phase_ref(phases, current),
            "sugerida": suggested,
            "fases_anteriores": [phase_ref(phases, index) for index in range(current)],
            "total_fases": len(phases),
        }
    }


def card_state(context: RunContext | None, phase_count: int) -> JsonObject:
    """``estado`` and ``escolha`` of a card from its row: ``escolha`` is ``{opcao,
    desde_fase}`` once chosen (``desde_fase`` ``None`` = only the deliverable), else ``None``.
    A missing row reads as expired."""
    if context is None or context.status is RunContextStatus.EXPIRED:
        return {"estado": STATE_EXPIRED, "escolha": None}
    if context.status is RunContextStatus.PROPOSED or context.choice is None:
        return {"estado": STATE_PENDING, "escolha": None}
    return {
        "estado": STATE_CHOSEN,
        "escolha": {
            "opcao": CHOICE_WIRE[context.choice],
            "desde_fase": wire_phase(context.since_phase, phase_count),
        },
    }


def wire_phase(since: int | None, phase_count: int) -> int | None:
    """1-based phase of a 0-based ``since``; ``None`` for only the deliverable."""
    if since is None or since >= phase_count:
        return None
    return since + 1


def accepted_effect(
    context: RunContext, phases: Sequence[PlanPhase], choice: ContextChoice | None = None
) -> JsonObject:
    """``efeito.contexto`` of an accepted context: ``{id, desde_fase, fase}`` (``fase`` = the
    phase's key; both ``None`` for only the deliverable), plus ``opcao`` when chosen on a
    card."""
    since = context.since_phase
    phase_number = wire_phase(since, len(phases))
    body: JsonObject = {
        "id": str(context.id),
        "desde_fase": phase_number,
        "fase": phases[phase_number - 1].key if phase_number is not None else None,
    }
    if choice is not None:
        body["opcao"] = CHOICE_WIRE[choice]
    return {ACCEPTED_EFFECT: body}

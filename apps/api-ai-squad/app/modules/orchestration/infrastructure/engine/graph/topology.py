"""The LangGraph topology of a ``graph`` run (design §3; LG-02, LG-03, LG-12).

```
START → resume ─► route ─┬─ orchestrator → orchestrator_phase ───────────────┐
                         ├─ lenses       → convene → fan_out ─Send*N→ lens →   │
                         │                            consolidate ─────────────┤
                         ├─ round_robin  → round_robin (sequential loop) ──────┤
                         ├─ skip         → skip_phase ─► route                 │
                         └─ end          → deliverable → finish → END          │
                                   ▲                                          │
                                   └───────────── close_phase ◄───────────────┘
                                                      └─ paused → END (gate, HITL-02)
```

A phase the Studio marked to pause (``squad_phase.hitl`` ``manual``/``sempre``) is closed with
the session gate opened in the same transaction (the run goes ``WAITING_HUMAN``): the graph
ends there and the approval requeues the run, which resumes at the next phase.

A lens phase is convened first (``convene``: the orchestrator picks the seats, CONV-01..17;
each lens picks its own methods, MET-03); only the convened seats are sent and consolidated,
in the plan's seat order. On resume the route passes through ``convene`` again, which reads
the stored step (no model call).

The graph owns only the topology; every node calls one method of the inbound port
:class:`PhaseExecutionApi`, which is the checkpoint (D-1: no LangGraph checkpointer, the
``orch_run_step`` rows are the source of truth on resume). The state keeps what the next
node needs: the phase index, the lens contributions and debate turns of the current phase,
and the artifact waiting to be closed.

Wave 2 (W6, DLV-01, DLV-07): past the last phase the route goes to ``deliverable``
(:meth:`PhaseExecutionApi.build_deliverable`, the template deliverable; ``None`` without a
template) and only then to ``finish``, which completes the run. Closing the last phase leaves
the run ``RUNNING`` at ``index == len(phases)``, so a run resumed there goes straight to
``deliverable`` (a ``DELIVERABLE`` step already ``SUCCEEDED`` is returned cached, no LLM call).

LangGraph facts this module relies on (checked in the installed ``langgraph==1.2.14``):

- a conditional edge may return ``[Send(node, arg), ...]``; each ``Send`` runs ``node`` with
  ``arg`` as its input, all of them in the same super-step, bounded by the ``max_concurrency``
  of the invoke config (``pregel/_executor.py``);
- a channel declared ``Annotated[T, reducer]`` folds the writes of parallel nodes with
  ``reducer(current, update)``;
- an exception raised by a node cancels the sibling tasks still in flight and is re-raised
  unchanged out of ``ainvoke`` (``pregel/_runner.py``: ``_panic_or_proceed``); cancelling the
  task that awaits ``ainvoke`` cancels the running nodes.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Annotated, Any, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.graph.state import CompiledStateGraph
from langgraph.types import Send

from app.modules.orchestration.application.engine.phases.prompts import (
    DebateTurn,
    debate_rounds,
)
from app.modules.orchestration.application.ports.inbound.phase_execution import (
    PhaseExecutionApi,
    PhaseRoute,
    SessionState,
    phase_route,
    seat_key,
)
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.session_plan import (
    PRIMITIVE_ROUND_ROBIN,
    PhaseSpec,
    Seat,
    SessionPlan,
)
from app.modules.orchestration.domain.session_text import LensContribution

RESUME = "resume"
CONVENE = "convene"
ORCHESTRATOR_PHASE = "orchestrator_phase"
FAN_OUT = "fan_out"
LENS = "lens"
CONSOLIDATE = "consolidate"
ROUND_ROBIN = "round_robin"
SKIP_PHASE = "skip_phase"
CLOSE_PHASE = "close_phase"
DELIVERABLE = "deliverable"
FINISH = "finish"

_ROUTE_NODES: Mapping[PhaseRoute, str] = {
    PhaseRoute.ORCHESTRATOR: ORCHESTRATOR_PHASE,
    PhaseRoute.LENSES: CONVENE,
    PhaseRoute.ROUND_ROBIN: ROUND_ROBIN,
    PhaseRoute.SKIP: SKIP_PHASE,
}

type Lenses = dict[str, LensContribution]
type Turns = dict[tuple[int, str], DebateTurn]
type Update = dict[str, Any]


def merge_lenses(current: Lenses | None, update: Lenses | None) -> Lenses:
    """Reducer of the ``lenses`` channel: parallel lens writes merge by seat key; ``None``
    clears the channel when a phase closes."""
    if update is None:
        return {}
    return {**(current or {}), **update}


class GraphState(TypedDict, total=False):
    """The graph state. ``session`` and ``owner`` are the invoke input; the rest is seeded by
    ``resume`` and rewritten as phases close."""

    session: SessionState
    owner: str
    index: int
    lenses: Annotated[Lenses, merge_lenses]
    turns: Turns
    content: PhaseArtifactContent | None
    #: Seat keys convened for the current lens phase; ``None`` = every member.
    convened: frozenset[str] | None
    #: The phase just closed opened the session gate: the run waits for the user (HITL-02).
    paused: bool


@dataclass(frozen=True, slots=True)
class LensInput:
    """What a ``Send`` hands to one ``lens`` node."""

    session: SessionState
    owner: str
    phase: PhaseSpec
    seat: Seat


def recursion_limit(plan: SessionPlan) -> int:
    """``phases * (3 + members * rounds) + 10`` (design §3), summed phase by phase, plus one
    per lens phase for its ``convene`` node. The slack of 10 covers the tail (``resume``,
    ``deliverable``, ``finish``)."""
    total = 10
    for phase in plan.phases:
        rounds = len(debate_rounds(phase)) if phase.primitive == PRIMITIVE_ROUND_ROBIN else 1
        total += 3 + len(phase.members) * rounds
        if phase_route(phase) is PhaseRoute.LENSES:
            total += 1
    return total


class _Nodes:
    """The node functions, bound to the phase service."""

    def __init__(self, api: PhaseExecutionApi) -> None:
        self._api = api

    # --- routing ----------------------------------------------------------------------------

    @staticmethod
    def route(state: GraphState) -> str:
        phase = state["session"].plan.phase_at(state["index"])
        if phase is None:
            return DELIVERABLE
        return _ROUTE_NODES[phase_route(phase)]

    @classmethod
    def after_close(cls, state: GraphState) -> str:
        """``END`` when the closed phase paused the run (``WAITING_HUMAN``), else :meth:`route`.
        The approval requeues the run and a worker resumes it at the next phase."""
        if state.get("paused"):
            return END
        return cls.route(state)

    @staticmethod
    def sends(state: GraphState) -> list[Send] | str:
        """One ``Send`` per seat without a contribution yet (cached lenses are skipped)."""
        phase = _current(state)
        done = state.get("lenses") or {}
        pending = [
            Send(LENS, LensInput(state["session"], state["owner"], phase, seat))
            for seat in _seated(state, phase)
            if seat_key(seat) not in done
        ]
        return pending or CONSOLIDATE

    # --- nodes ------------------------------------------------------------------------------

    @staticmethod
    async def resume(state: GraphState) -> Update:
        session = state["session"]
        return {
            "index": session.current_step_index,
            "lenses": dict(session.lenses_done),
            "turns": dict(session.turns_done),
            "content": None,
            "convened": None,
        }

    async def convene(self, state: GraphState) -> Update:
        convocation = await self._api.convene(
            state["session"].run_id, owner=state["owner"], phase=_current(state)
        )
        return {"convened": convocation.convened_keys()}

    @staticmethod
    async def fan_out(state: GraphState) -> Update:
        return {}

    async def lens(self, state: LensInput) -> Update:
        """One lens; ``state`` is the ``Send`` payload, not the graph state."""
        contribution = await self._api.run_lens(
            state.session.run_id, owner=state.owner, phase=state.phase, seat=state.seat
        )
        return {"lenses": {seat_key(state.seat): contribution}}

    async def consolidate(self, state: GraphState) -> Update:
        phase = _current(state)
        done = state.get("lenses") or {}
        # The plan's seat order, never the completion order of the parallel lenses.
        contributions = [done[seat_key(seat)] for seat in _seated(state, phase)]
        content = await self._api.consolidate(
            state["session"].run_id,
            owner=state["owner"],
            phase=phase,
            contributions=contributions,
        )
        return {"content": content}

    async def orchestrator_phase(self, state: GraphState) -> Update:
        content = await self._api.run_orchestrator_phase(
            state["session"].run_id, owner=state["owner"], phase=_current(state)
        )
        return {"content": content}

    async def round_robin(self, state: GraphState) -> Update:
        """Rounds then members in order; each turn sees the transcript so far (legacy
        ``_run_round_robin``). Turns already persisted are reused without a call."""
        phase = _current(state)
        run_id, owner = state["session"].run_id, state["owner"]
        cached = state.get("turns") or {}
        transcript: list[DebateTurn] = []
        for round_index in range(len(debate_rounds(phase))):
            for seat in phase.members:
                turn = cached.get((round_index, seat_key(seat)))
                if turn is None:
                    turn = await self._api.round_robin_turn(
                        run_id,
                        owner=owner,
                        phase=phase,
                        round_index=round_index,
                        seat=seat,
                        transcript=tuple(transcript),
                    )
                transcript.append(turn)
        content = await self._api.consolidate_debate(
            run_id, owner=owner, phase=phase, turns=tuple(transcript)
        )
        return {"content": content}

    async def close_phase(self, state: GraphState) -> Update:
        content = state.get("content")
        if content is None:
            raise RuntimeError("close_phase reached without a phase artifact")
        paused = await self._api.close_phase(
            state["session"].run_id, owner=state["owner"], phase=_current(state), content=content
        )
        return {**_next_phase(state), "paused": paused}

    async def skip_phase(self, state: GraphState) -> Update:
        await self._api.skip_phase(
            state["session"].run_id, owner=state["owner"], phase=_current(state)
        )
        return _next_phase(state)

    async def deliverable(self, state: GraphState) -> Update:
        """The template deliverable (persisted as the ``DELIVERABLE`` step by the service).
        Nothing goes into the state: the stream and the detail read the step."""
        await self._api.build_deliverable(state["session"].run_id, owner=state["owner"])
        return {}

    async def finish(self, state: GraphState) -> Update:
        await self._api.finish(state["session"].run_id, owner=state["owner"])
        return {}


def _current(state: GraphState) -> PhaseSpec:
    phase = state["session"].plan.phase_at(state["index"])
    if phase is None:
        raise RuntimeError(f"no phase at index {state['index']}")
    return phase


def _seated(state: GraphState, phase: PhaseSpec) -> tuple[Seat, ...]:
    """The convened members of ``phase``, in the plan's seat order (all of them when the
    phase was not convened)."""
    convened = state.get("convened")
    if convened is None:
        return phase.members
    return tuple(seat for seat in phase.members if seat_key(seat) in convened)


def _next_phase(state: GraphState) -> Update:
    return {
        "index": state["index"] + 1,
        "lenses": None,
        "turns": {},
        "content": None,
        "convened": None,
    }


def build_session_graph(api: PhaseExecutionApi) -> CompiledStateGraph[Any, Any, Any, Any]:
    """Compile the session graph. There is no checkpointer (D-1).

    SPEC_DEVIATION (design §3 "compiled once per run"): the topology does not depend on the
    plan (it travels in the state), so one compiled graph serves every run of the executor.
    """
    nodes = _Nodes(api)
    builder: StateGraph[Any, Any, Any, Any] = StateGraph(GraphState)
    builder.add_node(RESUME, nodes.resume)
    builder.add_node(CONVENE, nodes.convene)
    builder.add_node(ORCHESTRATOR_PHASE, nodes.orchestrator_phase)
    builder.add_node(FAN_OUT, nodes.fan_out)
    builder.add_node(LENS, nodes.lens, input_schema=LensInput)
    builder.add_node(CONSOLIDATE, nodes.consolidate)
    builder.add_node(ROUND_ROBIN, nodes.round_robin)
    builder.add_node(SKIP_PHASE, nodes.skip_phase)
    builder.add_node(CLOSE_PHASE, nodes.close_phase)
    builder.add_node(DELIVERABLE, nodes.deliverable)
    builder.add_node(FINISH, nodes.finish)

    route_targets = [*_ROUTE_NODES.values(), DELIVERABLE]
    builder.add_edge(START, RESUME)
    builder.add_conditional_edges(RESUME, nodes.route, route_targets)
    builder.add_conditional_edges(CLOSE_PHASE, nodes.after_close, [*route_targets, END])
    builder.add_conditional_edges(SKIP_PHASE, nodes.route, route_targets)
    builder.add_edge(CONVENE, FAN_OUT)
    builder.add_conditional_edges(FAN_OUT, nodes.sends, [LENS, CONSOLIDATE])
    builder.add_edge(LENS, CONSOLIDATE)
    builder.add_edge(CONSOLIDATE, CLOSE_PHASE)
    builder.add_edge(ORCHESTRATOR_PHASE, CLOSE_PHASE)
    builder.add_edge(ROUND_ROBIN, CLOSE_PHASE)
    builder.add_edge(DELIVERABLE, FINISH)
    builder.add_edge(FINISH, END)
    return builder.compile(name="session")


__all__ = [
    "GraphState",
    "LensInput",
    "build_session_graph",
    "merge_lenses",
    "recursion_limit",
]

"""LangGraph workflow for the configured minimax squad method."""

import json
import operator
from collections.abc import Callable, Mapping
from time import monotonic
from typing import Annotated, NotRequired, cast
from uuid import NAMESPACE_URL, uuid5

from langgraph.graph import END, START, StateGraph
from langgraph.graph.state import CompiledStateGraph
from langgraph.types import Send
from pydantic import BaseModel
from typing_extensions import TypedDict

from domain.models import (
    AgentResponse,
    Alternative,
    AlternativeAssessment,
    AlternativeDraft,
    AlternativeScore,
    ArtifactType,
    AssessmentDraft,
    AssessmentRound,
    FacilitatorAction,
    FacilitatorMovement,
    InvocationRecord,
    JSONValue,
    ProcessPhase,
    ResourceReference,
    SelectionResult,
    SessionStatus,
)
from infrastructure.repository import BusinessRepository
from infrastructure.tracing import LangChainTraceHandler, Tracer, error_payload
from services.catalog import Agent, Catalog, create_invocation_files
from services.outputs import render_selection
from services.process import validate_process

ALTERNATIVE_INPUT_TYPES: tuple[ArtifactType, ...] = ()
EVALUATION_INPUT_TYPES: tuple[ArtifactType, ...] = ("alternative",)
FACILITATION_INPUT_TYPES: tuple[ArtifactType, ...] = (
    "alternative",
    "assessment",
)
REVISION_INPUT_TYPES: tuple[ArtifactType, ...] = ("alternative",)
type PersistedModel = (
    Alternative | AlternativeAssessment | FacilitatorMovement | SelectionResult
)

# Each node returns a LangGraph update, not an already merged post-node state.
OPERATION_UPDATE_KEYS: dict[str, frozenset[str]] = {
    "alternatives": frozenset({"initial_alternatives"}),
    "evaluation": frozenset({"initial_assessments"}),
    "facilitation": frozenset({"current_stage", "facilitator_movement"}),
    "revision": frozenset({"final_alternatives"}),
    "reevaluation": frozenset({"final_assessments"}),
    "selection": frozenset(
        {"current_stage", "status", "selection_status", "selection_result"}
    ),
    "end": frozenset({"current_stage", "status", "selection_status"}),
}
COLLECTOR_UPDATE_KEYS: dict[str, frozenset[str]] = {
    "alternatives": frozenset(),
    "evaluation": frozenset(),
    "revision": frozenset({"frozen_alternatives", "revision_round"}),
    "reevaluation": frozenset(),
}


class CrewState(TypedDict):
    """Describe checkpointed state shared by the declared workflow method.

    Attributes:
        session_id: Business session identifier.
        thread_id: LangGraph checkpoint thread identifier.
        challenge: User-provided problem statement.
        information: Facts supplied with the challenge.
        constraints: Restrictions supplied with the challenge.
        current_stage: Most recently entered workflow stage.
        status: Current business session status.
        initial_alternatives: Independently authored initial alternatives.
        initial_assessments: Initial specialist assessment matrix.
        facilitator_movement: Latest facilitator action, when produced.
        final_alternatives: Specialist-authored revisions.
        frozen_alternatives: Latest complete alternative set.
        final_assessments: Final specialist assessment matrix.
        selection_result: Deterministic minimax result, when produced.
        selection_status: Current selection-state projection.
        revision_round: Number of completed revision rounds.
        participant_id: Participant assigned to a fan-out branch.
        phase_id: Process phase assigned to a branch.
    """

    session_id: str
    thread_id: str
    challenge: str
    information: tuple[str, ...]
    constraints: tuple[str, ...]
    current_stage: str
    status: SessionStatus
    initial_alternatives: Annotated[list[dict[str, JSONValue]], operator.add]
    initial_assessments: Annotated[list[dict[str, JSONValue]], operator.add]
    facilitator_movement: NotRequired[dict[str, JSONValue]]
    final_alternatives: Annotated[list[dict[str, JSONValue]], operator.add]
    frozen_alternatives: NotRequired[list[dict[str, JSONValue]]]
    final_assessments: Annotated[list[dict[str, JSONValue]], operator.add]
    selection_result: NotRequired[dict[str, JSONValue]]
    selection_status: str
    revision_round: int
    participant_id: NotRequired[str]
    phase_id: NotRequired[str]


def create_workflow(
    *,
    catalog: Catalog,
    agents: Mapping[str, Agent],
    repository: BusinessRepository,
    checkpointer: object,
    step_limit: int,
    tracer: Tracer,
) -> CompiledStateGraph:
    """Compile the composition's phase graph using the supported operations.

    Args:
        catalog: Validated participant and squad catalog.
        agents: Compiled Deep Agents indexed by participant ID.
        repository: Business-record repository.
        checkpointer: LangGraph checkpoint saver.
        step_limit: Deep Agent recursion limit per invocation.
        tracer: Injected execution tracer.

    Returns:
        Compiled LangGraph workflow.

    Raises:
        ValueError: If dependencies or limits are inconsistent.
    """
    participant_ids = set(catalog.participants)
    if set(agents) != participant_ids:
        raise ValueError("Agents must exactly match the catalog.")
    if step_limit < 1:
        raise ValueError("The step limit must be positive.")
    validate_process(
        catalog.squad,
        tuple(item.id for item in catalog.specialists),
        catalog.facilitator.id,
    )
    phases = {phase.id: phase for phase in catalog.squad.process.phases}
    method = catalog.method
    evaluation_phase = method.evaluation
    facilitation_phase = method.facilitation
    revision_phase = method.revision
    evaluation_instruction = (
        f"{evaluation_phase.instruction}\n\n"
        "The loss scale is discrete; larger numeric values mean greater loss, "
        "regardless of declaration order. "
        f"Valid values: {list(method.loss_scale)}. "
        "Use exactly this rubric: "
        f"{json.dumps(method.loss_rubric, ensure_ascii=False, sort_keys=True)}"
    )

    def start(state: CrewState) -> dict[str, object]:
        """Validate persisted identity before entering the declared process."""
        repository.validate_thread(state["session_id"], state["thread_id"])
        if not state["challenge"].strip():
            raise ValueError("The challenge cannot be empty.")
        repository.update_status(state["session_id"], "running")
        return {
            "current_stage": catalog.squad.process.entry,
            "status": "running",
            "selection_status": "not_evaluated",
            "revision_round": 0,
        }

    def propose_alternative(state: CrewState) -> dict[str, object]:
        """Persist one independently authored specialist alternative."""
        participant_id = state["participant_id"]
        invocation: InvocationRecord | None = None
        try:
            invocation = _create_invocation(
                state,
                participant_id=participant_id,
                stage=state["phase_id"],
                instruction=method.alternatives.instruction,
                material_references=(
                    catalog.squad.dossiers[participant_id],
                    catalog.squad.method,
                ),
                prior_artifact_ids=(),
            )
            _record_invocation(repository, invocation)
            response = _invoke_agent(
                agents[participant_id],
                invocation,
                artifacts=(),
                allowed_artifact_types=ALTERNATIVE_INPUT_TYPES,
                files=create_invocation_files(catalog, participant_id),
                step_limit=step_limit,
                expected_type="alternative",
                tracer=tracer,
            )
            alternative = _build_alternative(
                state["session_id"], participant_id, invocation, response, version=1
            )
            _record_model(
                repository,
                "alternative",
                participant_id,
                alternative,
            )
            return {"initial_alternatives": [alternative.model_dump(mode="json")]}
        except Exception as error:
            _fail(
                repository,
                state["session_id"],
                state["phase_id"],
                error,
                participant_id=participant_id,
                invocation_id=invocation.id if invocation is not None else None,
            )
            raise RuntimeError(
                f"Explicit failure while {participant_id} authored an alternative."
            ) from error

    def collect_alternatives(state: CrewState) -> dict[str, object]:
        """Join alternative branches before distributing the complete set."""
        expected = len(catalog.specialists)
        if len(state["initial_alternatives"]) != expected:
            raise ValueError(
                "Alternative fanout did not produce one result per specialist."
            )
        return {}

    def evaluate_alternatives(state: CrewState) -> dict[str, object]:
        """Persist one specialist's independent assessment matrix row."""
        participant_id = state["participant_id"]
        alternatives = tuple(
            Alternative.model_validate(item) for item in state["initial_alternatives"]
        )
        invocation: InvocationRecord | None = None
        try:
            invocation = _create_invocation(
                state,
                participant_id=participant_id,
                stage=state["phase_id"],
                instruction=evaluation_instruction,
                material_references=(
                    catalog.squad.dossiers[participant_id],
                    catalog.squad.method,
                ),
                prior_artifact_ids=tuple(item.id for item in alternatives),
            )
            _record_invocation(repository, invocation)
            response = _invoke_agent(
                agents[participant_id],
                invocation,
                artifacts=alternatives,
                allowed_artifact_types=EVALUATION_INPUT_TYPES,
                files=create_invocation_files(catalog, participant_id),
                step_limit=step_limit,
                expected_type="evaluation",
                tracer=tracer,
            )
            assessments = _build_assessments(
                state["session_id"],
                participant_id,
                invocation,
                response.assessments,
                alternatives,
                loss_scale=method.loss_scale,
                round="initial",
            )
            for assessment in assessments:
                _record_model(
                    repository,
                    "assessment",
                    participant_id,
                    assessment,
                )
            return {
                "initial_assessments": [
                    item.model_dump(mode="json") for item in assessments
                ]
            }
        except Exception as error:
            _fail(
                repository,
                state["session_id"],
                state["phase_id"],
                error,
                participant_id=participant_id,
                invocation_id=invocation.id if invocation is not None else None,
            )
            raise RuntimeError(
                f"Explicit failure while {participant_id} evaluated alternatives."
            ) from error

    def facilitate(state: CrewState) -> dict[str, object]:
        """Record the facilitator's bounded process movement."""
        alternatives = tuple(
            Alternative.model_validate(item) for item in state["initial_alternatives"]
        )
        assessments = tuple(
            AlternativeAssessment.model_validate(item)
            for item in state["initial_assessments"]
        )
        facilitator = catalog.facilitator
        artifacts: tuple[BaseModel, ...] = (*alternatives, *assessments)
        invocation: InvocationRecord | None = None
        try:
            invocation = _create_invocation(
                state,
                participant_id=facilitator.id,
                stage=state["phase_id"],
                instruction=(
                    f"{facilitation_phase.instruction}\n\n"
                    "Only these composition-declared movements are authorized: "
                    f"{json.dumps(phases[state['phase_id']].on, sort_keys=True)}"
                ),
                material_references=(
                    catalog.squad.dossiers[facilitator.id],
                    catalog.squad.method,
                ),
                prior_artifact_ids=tuple(item.id for item in artifacts),
            )
            _record_invocation(repository, invocation)
            response = _invoke_agent(
                agents[facilitator.id],
                invocation,
                artifacts=artifacts,
                allowed_artifact_types=FACILITATION_INPUT_TYPES,
                files=create_invocation_files(catalog, facilitator.id),
                step_limit=step_limit,
                expected_type="facilitation",
                tracer=tracer,
            )
            _validate_review_questions(response, catalog, alternatives)
            if response.action not in phases[state["phase_id"]].on:
                raise ValueError("The composition does not authorize this movement.")
            if response.action == "review" and catalog.squad.max_revision_rounds < 1:
                raise ValueError("The squad does not authorize revision.")
            movement = FacilitatorMovement(
                id=_stable_id(state["session_id"], "facilitator_movement", "0"),
                session_id=state["session_id"],
                invocation_id=invocation.id,
                action=cast(FacilitatorAction, response.action),
                questions=response.questions,
                rationale=response.rationale,
            )
            _record_model(
                repository,
                "facilitator_movement",
                facilitator.id,
                movement,
            )
            return {
                "current_stage": movement.action,
                "facilitator_movement": movement.model_dump(mode="json"),
            }
        except Exception as error:
            _fail(
                repository,
                state["session_id"],
                state["phase_id"],
                error,
                participant_id=facilitator.id,
                invocation_id=invocation.id if invocation is not None else None,
            )
            raise RuntimeError("Explicit failure during facilitation.") from error

    def revise(state: CrewState) -> dict[str, object]:
        """Persist one specialist-authored alternative revision only."""
        participant_id = state["participant_id"]
        alternatives = tuple(
            Alternative.model_validate(item) for item in state["initial_alternatives"]
        )
        own_alternative = next(
            item for item in alternatives if item.author_ids == (participant_id,)
        )
        movement = FacilitatorMovement.model_validate(state["facilitator_movement"])
        participant_movement = movement.model_copy(
            update={
                "questions": tuple(
                    question
                    for question in movement.questions
                    if participant_id in question.target_participant_ids
                )
            }
        )
        questions = participant_movement.model_dump_json(
            exclude={"id", "session_id", "invocation_id"}
        )
        revision_instruction = (
            f"{revision_phase.instruction}\n\n"
            "Address only these facilitator questions: "
            f"{questions}"
        )
        artifacts: tuple[BaseModel, ...] = (own_alternative,)
        invocation: InvocationRecord | None = None
        try:
            invocation = _create_invocation(
                state,
                participant_id=participant_id,
                stage=state["phase_id"],
                instruction=revision_instruction,
                material_references=(
                    catalog.squad.dossiers[participant_id],
                    catalog.squad.method,
                ),
                prior_artifact_ids=tuple(item.id for item in artifacts),
            )
            _record_invocation(repository, invocation)
            response = _invoke_agent(
                agents[participant_id],
                invocation,
                artifacts=artifacts,
                allowed_artifact_types=REVISION_INPUT_TYPES,
                files=create_invocation_files(catalog, participant_id),
                step_limit=step_limit,
                expected_type="revision",
                tracer=tracer,
            )
            alternative = _build_alternative(
                state["session_id"], participant_id, invocation, response, version=2
            )
            _record_model(
                repository,
                "alternative",
                participant_id,
                alternative,
            )
            return {"final_alternatives": [alternative.model_dump(mode="json")]}
        except Exception as error:
            _fail(
                repository,
                state["session_id"],
                state["phase_id"],
                error,
                participant_id=participant_id,
                invocation_id=invocation.id if invocation is not None else None,
            )
            raise RuntimeError(
                f"Explicit failure while {participant_id} revised its alternative."
            ) from error

    def collect_revisions(state: CrewState) -> dict[str, object]:
        """Join every requested revision before freezing the updated set."""
        initial = tuple(
            Alternative.model_validate(item) for item in state["initial_alternatives"]
        )
        revised = tuple(
            Alternative.model_validate(item) for item in state["final_alternatives"]
        )
        movement = FacilitatorMovement.model_validate(state["facilitator_movement"])
        expected_authors = {
            target_id
            for question in movement.questions
            for target_id in question.target_participant_ids
        }
        received_authors = {item.author_ids[0] for item in revised}
        if received_authors != expected_authors or len(revised) != len(
            expected_authors
        ):
            raise ValueError(
                "Revision did not produce one result per requested specialist."
            )
        revised_by_author = {item.author_ids[0]: item for item in revised}
        frozen = tuple(
            revised_by_author.get(item.author_ids[0], item) for item in initial
        )
        return {
            "frozen_alternatives": [item.model_dump(mode="json") for item in frozen],
            "revision_round": 1,
        }

    def reevaluate_alternatives(state: CrewState) -> dict[str, object]:
        """Persist one independent assessment row after the revision barrier."""
        participant_id = state["participant_id"]
        alternatives = tuple(
            Alternative.model_validate(item) for item in state["frozen_alternatives"]
        )
        invocation: InvocationRecord | None = None
        try:
            invocation = _create_invocation(
                state,
                participant_id=participant_id,
                stage=state["phase_id"],
                instruction=evaluation_instruction,
                material_references=(
                    catalog.squad.dossiers[participant_id],
                    catalog.squad.method,
                ),
                prior_artifact_ids=tuple(item.id for item in alternatives),
            )
            _record_invocation(repository, invocation)
            response = _invoke_agent(
                agents[participant_id],
                invocation,
                artifacts=alternatives,
                allowed_artifact_types=EVALUATION_INPUT_TYPES,
                files=create_invocation_files(catalog, participant_id),
                step_limit=step_limit,
                expected_type="evaluation",
                tracer=tracer,
            )
            assessments = _build_assessments(
                state["session_id"],
                participant_id,
                invocation,
                response.assessments,
                alternatives,
                loss_scale=method.loss_scale,
                round="final",
            )
            for assessment in assessments:
                _record_model(
                    repository,
                    "assessment",
                    participant_id,
                    assessment,
                )
            return {
                "final_assessments": [
                    item.model_dump(mode="json") for item in assessments
                ]
            }
        except Exception as error:
            _fail(
                repository,
                state["session_id"],
                state["phase_id"],
                error,
                participant_id=participant_id,
                invocation_id=invocation.id if invocation is not None else None,
            )
            raise RuntimeError(
                f"Explicit failure while {participant_id} reevaluated alternatives."
            ) from error

    def end_early(state: CrewState) -> dict[str, object]:
        """End without claiming a complete minimax result."""
        movement = FacilitatorMovement.model_validate(state["facilitator_movement"])
        repository.update_status(
            state["session_id"], "inconclusive", result=movement.rationale
        )
        return {
            "current_stage": "end",
            "status": "inconclusive",
            "selection_status": "not_requested",
        }

    def select(state: CrewState) -> dict[str, object]:
        """Apply deterministic minimax to the latest complete matrix."""
        try:
            revised = state.get("frozen_alternatives")
            alternatives = tuple(
                Alternative.model_validate(item)
                for item in (revised or state["initial_alternatives"])
            )
            final_assessments = state["final_assessments"]
            assessments = tuple(
                AlternativeAssessment.model_validate(item)
                for item in (final_assessments or state["initial_assessments"])
            )
            specialist_ids = tuple(item.id for item in catalog.specialists)
            result = select_alternatives(
                session_id=state["session_id"],
                specialist_ids=specialist_ids,
                alternatives=alternatives,
                assessments=assessments,
            )
            _record_model(
                repository,
                "selection_result",
                None,
                result,
            )
            rendered = render_selection(result, alternatives, assessments)
            if result.status == "blocked":
                terminal_status: SessionStatus = "inconclusive"
            elif result.status == "tie":
                terminal_status = "completed_with_divergence"
            else:
                terminal_status = "completed"
            repository.update_status(
                state["session_id"], terminal_status, result=rendered
            )
            return {
                "current_stage": "end",
                "status": terminal_status,
                "selection_status": result.status,
                "selection_result": result.model_dump(mode="json"),
            }
        except Exception as error:
            _fail(repository, state["session_id"], state["phase_id"], error)
            raise RuntimeError(
                "Explicit failure during deterministic selection."
            ) from error

    handlers = {
        "alternatives": propose_alternative,
        "evaluation": evaluate_alternatives,
        "facilitation": facilitate,
        "revision": revise,
        "reevaluation": reevaluate_alternatives,
        "selection": select,
        "end": end_early,
    }
    collectors = {"alternatives": collect_alternatives, "revision": collect_revisions}

    def dispatch(state: CrewState, destination: str) -> list[Send]:
        """Send only declared inputs to the destination's fixed participants."""
        phase = phases[destination]
        inputs: dict[str, object] = {}
        for key in phase.inputs:
            # Selection joins initial/revised paths; only the revised set is optional.
            if (
                phase.operation == "selection"
                and key == "frozen_alternatives"
                and key not in state
            ):
                continue
            inputs[key] = state[key]
        phase_state = {
            **_branch_state(state, ""),
            "phase_id": phase.id,
            "current_stage": phase.id,
            "revision_round": state["revision_round"],
            "initial_alternatives": [],
            "initial_assessments": [],
            "final_assessments": [],
            **inputs,
        }
        participants = phase.participant_ids
        if phase.operation == "revision":
            movement = FacilitatorMovement.model_validate(state["facilitator_movement"])
            targets = {
                target
                for question in movement.questions
                for target in question.target_participant_ids
            }
            participants = tuple(item for item in participants if item in targets)
        if phase.operation in {"facilitation", "selection", "end"}:
            if participants:
                phase_state["participant_id"] = participants[0]
            else:
                del phase_state["participant_id"]
            return [Send(destination, phase_state)]
        return [
            Send(destination, {**phase_state, "participant_id": participant_id})
            for participant_id in participants
        ]

    def entry_route(state: CrewState) -> list[Send]:
        """Enter the composition's declared first phase."""
        return dispatch(state, catalog.squad.process.entry)

    def phase_route(phase: ProcessPhase) -> Callable[[CrewState], list[Send]]:
        """Bind a phase's outgoing edges without a hard-coded successor."""

        def route(state: CrewState) -> list[Send]:
            """Resolve the accepted movement or the declared sequential edge."""
            if phase.operation == "facilitation":
                movement = FacilitatorMovement.model_validate(
                    state["facilitator_movement"]
                )
                destination = phase.on[movement.action]
            else:
                destination = phase.next
            if destination is None:
                raise ValueError(f"Phase {phase.id} has no continuation.")
            return dispatch(state, destination)

        return route

    def collect_assessments(state: CrewState) -> dict[str, object]:
        """Join all assessment branches before dispatching their successor."""
        return {}

    graph = StateGraph(CrewState)
    graph.add_node(
        "start",
        _trace_node(
            tracer,
            "start",
            start,
            expected_update_keys=frozenset(
                {"current_stage", "status", "selection_status", "revision_round"}
            ),
        ),
    )
    graph.add_edge(START, "start")
    graph.add_conditional_edges(
        "start",
        _trace_route(
            tracer,
            "entry",
            entry_route,
            allowed_destinations=frozenset({catalog.squad.process.entry}),
        ),
        [catalog.squad.process.entry],
    )
    for phase in phases.values():
        graph.add_node(
            phase.id,
            _trace_node(
                tracer,
                phase.id,
                handlers[phase.operation],
                expected_update_keys=OPERATION_UPDATE_KEYS[phase.operation],
            ),
        )
        if phase.operation in {"selection", "end"}:
            graph.add_edge(phase.id, END)
            continue
        source = phase.id
        if phase.operation in {
            "alternatives",
            "evaluation",
            "revision",
            "reevaluation",
        }:
            source = f"{phase.id}__collect"
            graph.add_node(
                source,
                _trace_node(
                    tracer,
                    source,
                    collectors.get(phase.operation, collect_assessments),
                    expected_update_keys=COLLECTOR_UPDATE_KEYS[phase.operation],
                ),
            )
            graph.add_edge(phase.id, source)
        destinations = list(phase.on.values()) if phase.on else [phase.next]
        graph.add_conditional_edges(
            source,
            _trace_route(
                tracer,
                f"{phase.id}__route",
                phase_route(phase),
                allowed_destinations=frozenset(
                    destination
                    for destination in destinations
                    if destination is not None
                ),
            ),
            destinations,
        )
    return graph.compile(checkpointer=checkpointer)


def _trace_node(
    tracer: Tracer,
    name: str,
    handler: Callable[[CrewState], dict[str, object]],
    *,
    expected_update_keys: frozenset[str],
) -> Callable[[CrewState], dict[str, object]]:
    """Wrap one existing LangGraph node with linear trace events.

    Args:
        tracer: Injected execution tracer.
        name: Existing LangGraph node name.
        handler: Node implementation to observe.
        expected_update_keys: Exact state keys the handler should request to update.

    Returns:
        Node implementation that emits ordered events.
    """

    def traced(state: CrewState) -> dict[str, object]:
        started_at = monotonic()
        participant_id = state.get("participant_id")
        tracer.emit(
            "orchestrator.node.started",
            component="orchestrator",
            stage=name,
            participant_id=participant_id,
            payload={
                "state": state,
                "expected_update_keys": sorted(expected_update_keys),
            },
        )
        try:
            result = handler(state)
        except BaseException as error:
            _emit_failure_trace(
                tracer,
                "orchestrator.node.failed",
                error,
                component="orchestrator",
                stage=name,
                participant_id=participant_id,
                payload={
                    "state": state,
                    "expected_update_keys": sorted(expected_update_keys),
                    "error": error_payload(error),
                    "duration_ms": (monotonic() - started_at) * 1000,
                },
            )
            raise
        transition = _describe_requested_update(
            state,
            result,
            expected_update_keys=expected_update_keys,
        )
        tracer.emit(
            "orchestrator.node.completed",
            component="orchestrator",
            stage=name,
            participant_id=participant_id,
            payload={
                "state": state,
                "result": result,
                "transition": transition,
                "duration_ms": (monotonic() - started_at) * 1000,
            },
        )
        return result

    return traced


def _trace_route(
    tracer: Tracer,
    name: str,
    handler: Callable[[CrewState], list[Send]],
    *,
    allowed_destinations: frozenset[str],
) -> Callable[[CrewState], list[Send]]:
    """Wrap one existing LangGraph route with linear trace events.

    Args:
        tracer: Injected execution tracer.
        name: Existing route name.
        handler: Route implementation to observe.
        allowed_destinations: Destinations declared by the composition.

    Returns:
        Route implementation that records every selected branch.
    """

    def traced(state: CrewState) -> list[Send]:
        started_at = monotonic()
        tracer.emit(
            "orchestrator.route.started",
            component="orchestrator",
            stage=name,
            payload={
                "state": state,
                "allowed_destinations": sorted(allowed_destinations),
            },
        )
        try:
            decisions = handler(state)
        except BaseException as error:
            _emit_failure_trace(
                tracer,
                "orchestrator.route.failed",
                error,
                component="orchestrator",
                stage=name,
                payload={
                    "state": state,
                    "allowed_destinations": sorted(allowed_destinations),
                    "error": error_payload(error),
                    "duration_ms": (monotonic() - started_at) * 1000,
                },
            )
            raise
        selected_destinations = [decision.node for decision in decisions]
        unexpected_destinations = sorted(
            set(selected_destinations) - allowed_destinations
        )
        tracer.emit(
            "orchestrator.route.completed",
            component="orchestrator",
            stage=name,
            payload={
                "state": state,
                "branches": [
                    {"node": decision.node, "state": decision.arg}
                    for decision in decisions
                ],
                "routing": {
                    "allowed_destinations": sorted(allowed_destinations),
                    "selected_destinations": selected_destinations,
                    "unexpected_destinations": unexpected_destinations,
                    "matches_expectation": bool(decisions)
                    and not unexpected_destinations,
                },
                "duration_ms": (monotonic() - started_at) * 1000,
            },
        )
        return decisions

    return traced


def _describe_requested_update(
    state: CrewState,
    result: Mapping[str, object],
    *,
    expected_update_keys: frozenset[str],
) -> dict[str, object]:
    """Describe a node's requested update without claiming LangGraph merged it."""
    requested_keys = set(result)
    changes = {
        key: {
            "input_value": state.get(key),
            "requested_value": value,
            "status": (
                "added"
                if key not in state
                else "unchanged"
                if state[key] == value
                else "changed"
            ),
        }
        for key, value in result.items()
    }
    missing = sorted(expected_update_keys - requested_keys)
    unexpected = sorted(requested_keys - expected_update_keys)
    return {
        "expected_update_keys": sorted(expected_update_keys),
        "requested_update_keys": sorted(requested_keys),
        "missing_expected_keys": missing,
        "unexpected_keys": unexpected,
        "matches_expectation": not missing and not unexpected,
        "changes": changes,
    }


def initial_state(
    *,
    session_id: str,
    thread_id: str,
    challenge: str,
    information: tuple[str, ...],
    constraints: tuple[str, ...],
) -> CrewState:
    """Build a clean initial state for one configured execution.

    Args:
        session_id: Business session identifier.
        thread_id: LangGraph checkpoint thread identifier.
        challenge: User-provided problem statement.
        information: Facts supplied with the challenge.
        constraints: Restrictions supplied with the challenge.

    Returns:
        Initial checkpointable workflow state.
    """
    return {
        "session_id": session_id,
        "thread_id": thread_id,
        "challenge": challenge,
        "information": information,
        "constraints": constraints,
        "current_stage": "start",
        "status": "created",
        "initial_alternatives": [],
        "initial_assessments": [],
        "final_alternatives": [],
        "final_assessments": [],
        "selection_status": "not_evaluated",
        "revision_round": 0,
    }


def select_alternatives(
    *,
    session_id: str,
    specialist_ids: tuple[str, ...],
    alternatives: tuple[Alternative, ...],
    assessments: tuple[AlternativeAssessment, ...],
) -> SelectionResult:
    """Apply minimax loss while preserving ties and incomplete information.

    Args:
        session_id: Owning execution identifier.
        specialist_ids: Specialists required to assess every alternative.
        alternatives: Frozen corrected alternatives.
        assessments: Frozen final assessments.

    Returns:
        Deterministic and explained selection result.
    """
    alternative_ids = tuple(item.id for item in alternatives)
    expected = {
        (participant_id, alternative_id)
        for participant_id in specialist_ids
        for alternative_id in alternative_ids
    }
    received = {(item.participant_id, item.alternative_id) for item in assessments}
    if received != expected or len(assessments) != len(expected):
        missing = sorted(expected - received)
        return _blocked_selection(
            session_id,
            pending_alternative_ids=tuple(sorted({item[1] for item in missing})),
            explanation=f"Required final assessments are missing: {missing}.",
        )

    pending = tuple(
        alternative_id
        for alternative_id in alternative_ids
        if any(
            assessment.position == "insufficient_information"
            for assessment in assessments
            if assessment.alternative_id == alternative_id
        )
    )
    if pending:
        return _blocked_selection(
            session_id,
            pending_alternative_ids=pending,
            explanation=(
                "Selection is blocked because material information remains pending for "
                f"alternatives: {list(pending)}."
            ),
        )
    scores = tuple(
        AlternativeScore(
            alternative_id=alternative_id,
            worst_loss=max(
                cast(int, item.loss_score)
                for item in assessments
                if item.alternative_id == alternative_id
            ),
        )
        for alternative_id in alternative_ids
    )
    best_worst = min(item.worst_loss for item in scores)
    selected = tuple(
        item.alternative_id for item in scores if item.worst_loss == best_worst
    )
    if len(selected) > 1:
        status = "tie"
        explanation = (
            "The minimax rule is tied; all alternatives with the lowest maximum "
            "loss are preserved."
        )
    else:
        status = "selected"
        explanation = "The selected alternative minimizes maximum specialist loss."
    return SelectionResult(
        id=_stable_id(session_id, "selection_result"),
        session_id=session_id,
        status=status,
        selected_alternative_ids=selected,
        pending_alternative_ids=(),
        scores=scores,
        explanation=explanation,
    )


def _blocked_selection(
    session_id: str,
    *,
    pending_alternative_ids: tuple[str, ...] = (),
    explanation: str,
) -> SelectionResult:
    """Build one explicit inconclusive selection result."""
    return SelectionResult(
        id=_stable_id(session_id, "selection_result"),
        session_id=session_id,
        status="blocked",
        selected_alternative_ids=(),
        pending_alternative_ids=pending_alternative_ids,
        scores=(),
        explanation=explanation,
    )


def _build_alternative(
    session_id: str,
    participant_id: str,
    invocation: InvocationRecord,
    response: AgentResponse,
    *,
    version: int,
) -> Alternative:
    """Build a versioned alternative with code-derived authorship."""
    draft = cast(AlternativeDraft, response.alternative)
    return Alternative(
        id=_stable_id(session_id, "alternative", participant_id, str(version)),
        session_id=session_id,
        version=version,
        author_ids=(participant_id,),
        invocation_id=invocation.id,
        title=draft.title,
        content=draft.content,
        benefits=draft.benefits,
        costs=draft.costs,
        requirements=draft.requirements,
        rationale=response.rationale,
    )


def _build_assessments(
    session_id: str,
    participant_id: str,
    invocation: InvocationRecord,
    drafts: tuple[AssessmentDraft, ...],
    alternatives: tuple[Alternative, ...],
    *,
    loss_scale: tuple[int, ...],
    round: AssessmentRound,
) -> tuple[AlternativeAssessment, ...]:
    """Validate one complete scored row and derive persisted identities."""
    by_author = {item.author_ids[0]: item for item in alternatives}
    received = [item.alternative_author_id for item in drafts]
    if set(received) != set(by_author) or len(received) != len(by_author):
        raise ValueError(
            "Assessments must cover every alternative author exactly once."
        )
    invalid_scores = sorted(
        {
            draft.loss_score
            for draft in drafts
            if draft.loss_score is not None and draft.loss_score not in loss_scale
        }
    )
    if invalid_scores:
        raise ValueError(
            "Assessment loss scores must belong to the configured method scale: "
            f"invalid={invalid_scores}, scale={list(loss_scale)}."
        )
    return tuple(
        AlternativeAssessment(
            id=_stable_id(
                session_id,
                "assessment",
                round,
                participant_id,
                by_author[draft.alternative_author_id].id,
            ),
            session_id=session_id,
            participant_id=participant_id,
            alternative_id=by_author[draft.alternative_author_id].id,
            alternative_version=by_author[draft.alternative_author_id].version,
            round=round,
            invocation_id=invocation.id,
            position=draft.position,
            loss_score=draft.loss_score,
            rationale=draft.rationale,
            conditions=draft.conditions,
            evidence=draft.evidence,
            mandatory_violations=draft.mandatory_violations,
        )
        for draft in drafts
    )


def _validate_review_questions(
    response: AgentResponse,
    catalog: Catalog,
    alternatives: tuple[Alternative, ...],
) -> None:
    """Reject questions referencing unknown participants or alternatives."""
    specialists = {item.id for item in catalog.specialists}
    alternative_ids = {item.id for item in alternatives}
    for question in response.questions:
        if question.source_participant_id not in specialists:
            raise ValueError("Review question has an unknown source participant.")
        if (
            not question.target_participant_ids
            or not set(question.target_participant_ids) <= specialists
        ):
            raise ValueError("Review question has invalid target participants.")
        if (
            not question.alternative_ids
            or not set(question.alternative_ids) <= alternative_ids
        ):
            raise ValueError("Review question has invalid alternative references.")


def _branch_state(state: CrewState, participant_id: str) -> dict[str, object]:
    """Build the shared fields for one isolated specialist branch."""
    return {
        "session_id": state["session_id"],
        "thread_id": state["thread_id"],
        "challenge": state["challenge"],
        "information": state["information"],
        "constraints": state["constraints"],
        "participant_id": participant_id,
    }


def _create_invocation(
    state: CrewState,
    *,
    participant_id: str,
    stage: str,
    instruction: str,
    material_references: tuple[ResourceReference, ...],
    prior_artifact_ids: tuple[str, ...],
) -> InvocationRecord:
    """Create a deterministic invocation authorization record."""
    return InvocationRecord(
        id=_stable_id(
            state["session_id"],
            "invocation",
            participant_id,
            stage,
            *prior_artifact_ids,
        ),
        session_id=state["session_id"],
        participant_id=participant_id,
        stage_execution_id=_stable_id(
            state["session_id"],
            "stage_execution",
            stage,
            str(state.get("revision_round", 0)),
        ),
        stage=stage,
        instruction=instruction,
        challenge=state["challenge"],
        information=state["information"],
        constraints=state["constraints"],
        material_references=material_references,
        prior_artifact_ids=prior_artifact_ids,
    )


def _invoke_agent(
    agent: Agent,
    invocation: InvocationRecord,
    *,
    artifacts: tuple[BaseModel, ...],
    allowed_artifact_types: tuple[ArtifactType, ...],
    files: Mapping[str, object],
    step_limit: int,
    expected_type: str,
    tracer: Tracer,
) -> AgentResponse:
    """Invoke a Deep Agent with exactly its authorized artifacts and tracing.

    Args:
        agent: Isolated Deep Agent to invoke.
        invocation: Persisted invocation contract.
        artifacts: Authorized prior business artifacts.
        allowed_artifact_types: Artifact types accepted by this stage.
        files: Fresh virtual files authorized for this invocation.
        step_limit: Maximum Deep Agent recursion steps.
        expected_type: Structured response type required by the stage.
        tracer: Correlated execution tracer.

    Returns:
        Validated structured agent response.
    """
    started_at = monotonic()
    trace_payload = {
        "invocation": invocation.model_dump(mode="json"),
        "artifacts": [item.model_dump(mode="json") for item in artifacts],
        "allowed_artifact_types": allowed_artifact_types,
        "expected_response_type": expected_type,
        "step_limit": step_limit,
    }
    tracer.emit(
        "agent.invocation.started",
        component="agent",
        participant_id=invocation.participant_id,
        invocation_id=invocation.id,
        stage=invocation.stage,
        payload=trace_payload,
    )
    try:
        artifact_types = tuple(_artifact_type(item) for item in artifacts)
        unknown_types = set(artifact_types) - set(allowed_artifact_types)
        serialized = json.dumps(
            {
                "invocation": invocation.model_dump(mode="json"),
                "artifacts": [item.model_dump(mode="json") for item in artifacts],
            },
            ensure_ascii=False,
        )
        callback = LangChainTraceHandler(
            tracer=tracer,
            participant_id=invocation.participant_id,
            invocation_id=invocation.id,
            stage=invocation.stage,
        )
        request = {
            "messages": [{"role": "user", "content": serialized}],
            "files": dict(files),
        }
        if unknown_types:
            raise ValueError(
                f"Invocation contains unauthorized artifacts: {sorted(unknown_types)}"
            )
        if tuple(item.id for item in artifacts) != invocation.prior_artifact_ids:
            raise ValueError("Invocation artifact IDs do not match supplied artifacts.")
        result = agent.invoke(
            request,
            config={"recursion_limit": step_limit, "callbacks": [callback]},
        )
        try:
            response = AgentResponse.model_validate(result["structured_response"])
        except (KeyError, TypeError, ValueError) as error:
            _emit_failure_trace(
                tracer,
                "agent.structured_response.rejected",
                error,
                component="agent",
                participant_id=invocation.participant_id,
                invocation_id=invocation.id,
                stage=invocation.stage,
                payload={"result": result, "error": error_payload(error)},
            )
            raise
        if response.type != expected_type:
            error = ValueError(
                f"Response {response.type} received in stage requiring {expected_type}."
            )
            _emit_failure_trace(
                tracer,
                "agent.structured_response.rejected",
                error,
                component="agent",
                participant_id=invocation.participant_id,
                invocation_id=invocation.id,
                stage=invocation.stage,
                payload={"result": result, "error": error_payload(error)},
            )
            raise error
        tracer.emit(
            "agent.structured_response.validated",
            component="agent",
            participant_id=invocation.participant_id,
            invocation_id=invocation.id,
            stage=invocation.stage,
            payload={"response": response.model_dump(mode="json")},
        )
    except BaseException as error:
        _emit_failure_trace(
            tracer,
            "agent.invocation.failed",
            error,
            component="agent",
            participant_id=invocation.participant_id,
            invocation_id=invocation.id,
            stage=invocation.stage,
            payload={
                **trace_payload,
                "error": error_payload(error),
                "duration_ms": (monotonic() - started_at) * 1000,
            },
        )
        raise
    tracer.emit(
        "agent.invocation.completed",
        component="agent",
        participant_id=invocation.participant_id,
        invocation_id=invocation.id,
        stage=invocation.stage,
        payload={
            "response": response.model_dump(mode="json"),
            "duration_ms": (monotonic() - started_at) * 1000,
        },
    )
    return response


def _emit_failure_trace(
    tracer: Tracer,
    event: str,
    error: BaseException,
    *,
    component: str,
    payload: object,
    participant_id: str | None = None,
    invocation_id: str | None = None,
    stage: str | None = None,
) -> None:
    """Record failure diagnostics without replacing the original exception."""
    try:
        tracer.emit(
            event,
            component=component,
            payload=payload,
            participant_id=participant_id,
            invocation_id=invocation_id,
            stage=stage,
        )
    except (Exception, KeyboardInterrupt) as trace_error:
        error.add_note(
            f"Failure tracing also failed: {type(trace_error).__name__}: {trace_error}"
        )


def _artifact_type(artifact: BaseModel) -> str:
    """Return the configured business type for an invocation artifact."""
    if isinstance(artifact, Alternative):
        return "alternative"
    if isinstance(artifact, AlternativeAssessment):
        return "assessment"
    if isinstance(artifact, FacilitatorMovement):
        return "facilitator_movement"
    raise TypeError(f"Unsupported invocation artifact: {type(artifact).__name__}")


def _record_invocation(
    repository: BusinessRepository,
    invocation: InvocationRecord,
) -> None:
    """Persist one invocation record."""
    repository.record_artifact(
        artifact_id=invocation.id,
        session_id=invocation.session_id,
        type="invocation",
        author_id=invocation.participant_id,
        data=invocation,
    )


def _record_model(
    repository: BusinessRepository,
    artifact_type: str,
    author_id: str | None,
    model: PersistedModel,
) -> None:
    """Persist one immutable validated business model.

    Args:
        repository: Business-record repository.
        artifact_type: Persisted artifact discriminator.
        author_id: Participant author, when applicable.
        model: Validated domain model to persist.
    """
    identities_valid = bool(model.id and model.session_id)
    discriminator_valid = (
        (isinstance(model, Alternative) and artifact_type == "alternative")
        or (isinstance(model, AlternativeAssessment) and artifact_type == "assessment")
        or (
            isinstance(model, FacilitatorMovement)
            and artifact_type == "facilitator_movement"
        )
        or (isinstance(model, SelectionResult) and artifact_type == "selection_result")
    )
    authorship_valid = (
        (
            isinstance(model, Alternative)
            and author_id is not None
            and model.author_ids == (author_id,)
        )
        or (
            isinstance(model, AlternativeAssessment)
            and author_id == model.participant_id
        )
        or (isinstance(model, FacilitatorMovement) and author_id is not None)
        or (isinstance(model, SelectionResult) and author_id is None)
    )
    if not identities_valid:
        raise ValueError("Business model identities must be non-empty.")
    if not discriminator_valid:
        raise ValueError("Artifact discriminator does not match the domain model type.")
    if not authorship_valid:
        raise ValueError(
            "Artifact authorship does not match the domain model contract."
        )
    repository.record_artifact(
        artifact_id=str(model.id),
        session_id=str(model.session_id),
        type=artifact_type,
        author_id=author_id,
        data=model,
    )


def _fail(
    repository: BusinessRepository,
    session_id: str,
    stage: str,
    error: BaseException,
    *,
    participant_id: str | None = None,
    invocation_id: str | None = None,
) -> None:
    """Persist one correlated stage failure without replacing its cause."""
    try:
        repository.record_failure(
            session_id=session_id,
            stage=stage,
            error=error,
            participant_id=participant_id,
            invocation_id=invocation_id,
        )
    except (Exception, KeyboardInterrupt) as persistence_error:
        error.add_note(
            "Failure persistence also failed: "
            f"{type(persistence_error).__name__}: {persistence_error}"
        )


def _stable_id(*parts: str) -> str:
    """Create a deterministic persisted identity from ordered workflow keys."""
    return str(uuid5(NAMESPACE_URL, json.dumps(parts, ensure_ascii=True)))

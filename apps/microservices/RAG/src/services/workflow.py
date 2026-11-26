"""LangGraph workflow for the configured minimax squad method."""

import json
import operator
from collections.abc import Callable, Mapping
from pathlib import Path
from time import monotonic
from typing import Annotated, NotRequired, cast
from uuid import NAMESPACE_URL, uuid5

from langgraph.graph import END, START, StateGraph
from langgraph.graph.state import CompiledStateGraph
from langgraph.types import Command, Send
from pydantic import BaseModel
from typing_extensions import TypedDict

from domain.models import (
    AgentResponse,
    Alternative,
    AlternativeAssessment,
    AlternativeDraft,
    AlternativeScore,
    Artifact,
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
from infrastructure.configuration import MemoryGraphActionConfiguration
from infrastructure.repository import BusinessRepository
from infrastructure.tracing import LangChainTraceHandler, Tracer, error_payload
from services.agent_memory import (
    AgentMemoryRuntime,
    merge_memory_results,
    select_memory_inputs,
)
from services.catalog import Agent, Catalog, create_invocation_files
from services.debugging import (
    DebugCheck,
    DebugOutput,
    DebugPause,
    debug_breakpoint,
    pdb_pause,
)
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
    memory_results: Annotated[dict[str, JSONValue], merge_memory_results]


def create_workflow(
    *,
    catalog: Catalog,
    agents: Mapping[str, Agent],
    repository: BusinessRepository,
    checkpointer: object,
    step_limit: int,
    tracer: Tracer,
    memory_runtime: AgentMemoryRuntime | None = None,
    debug_breakpoints: bool = False,
    debug_pause: DebugPause = pdb_pause,
    debug_output: DebugOutput | None = None,
    output_root: Path | None = None,
) -> CompiledStateGraph:
    """Compile the composition's phase graph using the supported operations.

    Args:
        catalog: Validated participant and squad catalog.
        agents: Compiled LangGraph agents indexed by participant ID.
        repository: Business-record repository.
        checkpointer: LangGraph checkpoint saver.
        step_limit: LangGraph agent recursion limit per invocation.
        tracer: Injected execution tracer.
        memory_runtime: Explicit memory composition for configured graph actions.
        debug_breakpoints: Enable the existing CLI debugger boundaries.
        debug_pause: Debugger callback; Lambda leaves debugging disabled.
        debug_output: Optional sink for the CLI breakpoint log.
        output_root: CLI output root used by debugger diagnostics.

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
    memory_actions = (
        []
        if memory_runtime is None
        else (memory_runtime.configuration.memory.graph_actions or [])
    )
    before_actions = {phase: [] for phase in phases}
    after_actions = {phase: [] for phase in phases}
    action_ids = set()
    for action in memory_actions:
        if (
            action.action_id in action_ids
            or action.action_id in phases
            or action.action_id == "start"
        ):
            raise ValueError("Memory graph action IDs must be unique.")
        action_ids.add(action.action_id)
        if action.phase_id not in phases or action.when not in {
            "before_phase",
            "after_phase",
        }:
            raise ValueError(
                "Memory graph action references an unknown phase or boundary."
            )
        if action.participant_id not in memory_runtime.services:
            raise ValueError("Memory graph action participant has no service binding.")
        if action.profile != memory_runtime.configuration.memory.profile:
            raise ValueError("Memory graph action references an unknown profile.")
        if (
            action.operation
            not in memory_runtime.services[action.participant_id]
            .get_capabilities()
            .operations
        ):
            raise ValueError("Memory graph action operation is unavailable.")
        phase = phases[action.phase_id]
        if phase.participant_ids and action.participant_id not in phase.participant_ids:
            raise ValueError(
                "Memory graph action participant does not belong to the phase."
            )
        authorized = {
            "session_id",
            "thread_id",
            "phase_id",
            "participant_id",
            "challenge",
            "information",
            "constraints",
            "revision_round",
            "memory_results",
            *phase.inputs,
        }
        if action.when == "after_phase":
            authorized.update(OPERATION_UPDATE_KEYS[phase.operation])
        if any(
            selector.split(".")[0] not in authorized
            for selector in action.inputs.values()
        ):
            raise ValueError("Memory graph action selects unauthorized phase state.")
        target = before_actions if action.when == "before_phase" else after_actions
        target[action.phase_id].append(action)
    phase_entries = {
        phase: actions[0].action_id if actions else phase
        for phase, actions in before_actions.items()
    }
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
                material_references=(catalog.squad.method,),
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
                memory_materials=state.get("memory_results", {}),
                memory_runtime=memory_runtime,
                tracer=tracer,
                debug_breakpoints=debug_breakpoints,
                debug_pause=debug_pause,
                debug_output=debug_output,
            )
            alternative = _build_alternative(
                state["session_id"], participant_id, invocation, response, version=1
            )
            _record_model(
                repository,
                "alternative",
                participant_id,
                alternative,
                debug_breakpoints=debug_breakpoints,
                debug_pause=debug_pause,
                debug_output=debug_output,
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
                material_references=(catalog.squad.method,),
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
                memory_materials=state.get("memory_results", {}),
                memory_runtime=memory_runtime,
                tracer=tracer,
                debug_breakpoints=debug_breakpoints,
                debug_pause=debug_pause,
                debug_output=debug_output,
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
                    debug_breakpoints=debug_breakpoints,
                    debug_pause=debug_pause,
                    debug_output=debug_output,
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
                material_references=(catalog.squad.method,),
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
                memory_materials=state.get("memory_results", {}),
                memory_runtime=memory_runtime,
                tracer=tracer,
                debug_breakpoints=debug_breakpoints,
                debug_pause=debug_pause,
                debug_output=debug_output,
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
                debug_breakpoints=debug_breakpoints,
                debug_pause=debug_pause,
                debug_output=debug_output,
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
                material_references=(catalog.squad.method,),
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
                memory_materials=state.get("memory_results", {}),
                memory_runtime=memory_runtime,
                tracer=tracer,
                debug_breakpoints=debug_breakpoints,
                debug_pause=debug_pause,
                debug_output=debug_output,
            )
            alternative = _build_alternative(
                state["session_id"], participant_id, invocation, response, version=2
            )
            _record_model(
                repository,
                "alternative",
                participant_id,
                alternative,
                debug_breakpoints=debug_breakpoints,
                debug_pause=debug_pause,
                debug_output=debug_output,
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
                material_references=(catalog.squad.method,),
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
                memory_materials=state.get("memory_results", {}),
                memory_runtime=memory_runtime,
                tracer=tracer,
                debug_breakpoints=debug_breakpoints,
                debug_pause=debug_pause,
                debug_output=debug_output,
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
                    debug_breakpoints=debug_breakpoints,
                    debug_pause=debug_pause,
                    debug_output=debug_output,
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
            _debug_selection_input(
                session_id=state["session_id"],
                specialist_ids=specialist_ids,
                alternatives=alternatives,
                assessments=assessments,
                revision_round=state["revision_round"],
                using_revised_matrix=revised is not None,
                enabled=debug_breakpoints,
                pause=debug_pause,
                output=debug_output,
            )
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
                debug_breakpoints=debug_breakpoints,
                debug_pause=debug_pause,
                debug_output=debug_output,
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
            if debug_breakpoints:
                persisted_selections = [
                    artifact
                    for artifact in repository.list_artifacts(state["session_id"])
                    if artifact.id == result.id
                ]
                persisted_selection = (
                    persisted_selections[0] if persisted_selections else None
                )
                persisted_session = repository.get_session(state["session_id"])
                planned_output_directory = (
                    (output_root or catalog.root)
                    / "outputs"
                    / catalog.squad.id
                    / state["session_id"]
                )
                planned_output_files = (
                    str(planned_output_directory / "execution.json"),
                    str(planned_output_directory / "result.md"),
                )
                debug_breakpoint(
                    enabled=True,
                    title="Final result persisted",
                    explanation=(
                        "Compare o resultado calculado com o artefato e a sessão "
                        "relidos do PostgreSQL antes de gerar os arquivos de saída."
                    ),
                    position=f"{state['phase_id']} -> saída da aplicação",
                    actor="seleção determinística e persistência da sessão",
                    completed=(
                        "O resultado minimax foi gravado em artifacts e a sessão "
                        "recebeu status terminal e narrativa final."
                    ),
                    pending=(
                        "O nó ainda não retornou ao LangGraph e "
                        "execution.json/result.md ainda não foram gerados pela "
                        "aplicação."
                    ),
                    question=(
                        "O banco contém exatamente o resultado calculado e a sessão "
                        "terminal que será usada para gerar as saídas?"
                    ),
                    divergence=(
                        "A inconsistência surgiu na persistência ou atualização "
                        "terminal; os arquivos de saída ainda não participaram."
                    ),
                    summary={
                        "database": str(repository.path),
                        "tables": ("artifacts", "sessions"),
                        "computed_selection": _debug_artifact_identity(result),
                        "persisted_selection": (
                            _debug_persisted_artifact_identity(persisted_selection)
                            if persisted_selection is not None
                            else None
                        ),
                        "session": {
                            "id": persisted_session.id,
                            "expected_status": terminal_status,
                            "persisted_status": persisted_session.status,
                            "expected_result": rendered,
                            "persisted_result": persisted_session.result,
                        },
                        "planned_output_files": planned_output_files,
                    },
                    commands=(
                        (
                            "pp repository.path",
                            "Confirma o backend PostgreSQL consultado.",
                        ),
                        ("pp result", "Mostra o SelectionResult calculado em memória."),
                        (
                            "pp persisted_selection",
                            "Mostra o envelope relido da tabela artifacts.",
                        ),
                        (
                            "pp persisted_session",
                            "Mostra status e narrativa relidos da sessão.",
                        ),
                        (
                            "pp planned_output_files",
                            "Mostra os arquivos que serão gerados após c.",
                        ),
                    ),
                    assertions={
                        "Persisted selection exactly matches the computed "
                        "result.": lambda: (
                            DebugCheck(
                                expected={
                                    "count": 1,
                                    "id": result.id,
                                    "session_id": state["session_id"],
                                    "type": "selection_result",
                                    "author_id": None,
                                    "data": result.model_dump(mode="json"),
                                },
                                observed={
                                    "count": len(persisted_selections),
                                    "artifact": (
                                        persisted_selection.model_dump(mode="json")
                                        if persisted_selection is not None
                                        else None
                                    ),
                                },
                                passed=(
                                    len(persisted_selections) == 1
                                    and persisted_selection is not None
                                    and persisted_selection.id == result.id
                                    and persisted_selection.session_id
                                    == state["session_id"]
                                    and persisted_selection.type == "selection_result"
                                    and persisted_selection.author_id is None
                                    and persisted_selection.data
                                    == result.model_dump(mode="json")
                                ),
                            )
                        ),
                        "Persisted session matches the expected terminal "
                        "result.": lambda: (
                            DebugCheck(
                                expected={
                                    "status": terminal_status,
                                    "result": rendered,
                                },
                                observed={
                                    "status": persisted_session.status,
                                    "result": persisted_session.result,
                                },
                                passed=(
                                    persisted_session.status == terminal_status
                                    and persisted_session.result == rendered
                                ),
                            )
                        ),
                    },
                    pause=debug_pause,
                    output=debug_output,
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
            return [Send(phase_entries[destination], phase_state)]
        return [
            Send(
                phase_entries[destination],
                {**phase_state, "participant_id": participant_id},
            )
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

    def memory_node(
        action: MemoryGraphActionConfiguration,
        next_node: str | None,
    ) -> Callable[[CrewState], dict[str, object] | Command]:
        """Keep memory actions in the workflow and preserve branch identity."""

        def execute(state: CrewState) -> dict[str, object] | Command:
            """Execute one scoped action and checkpoint its typed result separately."""
            update = {}
            participant = state.get("participant_id", action.participant_id)
            if participant == action.participant_id:
                execution_id = _stable_id(
                    state["session_id"],
                    "stage_execution",
                    action.phase_id,
                    str(state.get("revision_round", 0)),
                )
                key = (
                    f"{action.action_id}:{execution_id}:"
                    f"{participant}:{action.output_key}"
                )
                previous = state.get("memory_results", {})
                if key not in previous:
                    authorized_state = {
                        **state,
                        "memory_results": {
                            key: value
                            for key, value in previous.items()
                            if value["participant_id"] == participant
                        },
                    }
                    values = select_memory_inputs(authorized_state, action.inputs)
                    try:
                        result = memory_runtime.loop.run(
                            memory_runtime.execute_action(action, values)
                        )
                    except Exception as error:
                        _fail(repository, state["session_id"], action.action_id, error)
                        partial = getattr(error, "partial_result", None)
                        update = {
                            "memory_results": {
                                key: {
                                    "action_id": action.action_id,
                                    "participant_id": participant,
                                    "stage_execution_id": execution_id,
                                    "status": "failed",
                                    "error_category": type(error).__name__,
                                    "effects": "unknown"
                                    if partial is None
                                    else partial.model_dump(mode="json"),
                                }
                            }
                        }
                        return Command(update=update, goto="__memory_failure")
                    update = {
                        "memory_results": {
                            key: {
                                "action_id": action.action_id,
                                "participant_id": participant,
                                "stage_execution_id": execution_id,
                                "result": result,
                            }
                        }
                    }
            if next_node is None:
                return update
            branch = {**state, **update}
            branch["memory_results"] = merge_memory_results(
                state.get("memory_results", {}),
                update.get("memory_results", {}),
            )
            return Command(update=update, goto=Send(next_node, branch))

        return execute

    def phase_handler(
        phase: ProcessPhase,
    ) -> Callable[[CrewState], dict[str, object] | Command]:
        """Route each private phase branch through its configured after-actions."""
        handler = _trace_node(
            tracer,
            phase.id,
            handlers[phase.operation],
            expected_update_keys=OPERATION_UPDATE_KEYS[phase.operation],
        )
        if not after_actions[phase.id]:
            return handler

        def execute(state: CrewState) -> Command:
            """Return the business update once and preserve branch state for memory."""
            update = handler(state)
            return Command(
                update=update,
                goto=Send(
                    after_actions[phase.id][0].action_id,
                    {**state, **update},
                ),
            )

        return execute

    if memory_actions:

        def memory_failure(state: CrewState) -> dict[str, object]:
            """Checkpoint uncertain effects and prohibit automatic mutation retries."""
            raise RuntimeError(
                "Memory action failed. Inspect memory_results before recovery; "
                "the mutation will not be retried automatically."
            )

        graph.add_node("__memory_failure", memory_failure)

    for phase_id in phases:
        for actions, terminal in (
            (before_actions[phase_id], phase_id),
            (after_actions[phase_id], None),
        ):
            for index, action in enumerate(actions):
                successor = (
                    actions[index + 1].action_id
                    if index + 1 < len(actions)
                    else terminal
                )
                graph.add_node(action.action_id, memory_node(action, successor))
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
            allowed_destinations=frozenset(
                {phase_entries[catalog.squad.process.entry]}
            ),
        ),
        [phase_entries[catalog.squad.process.entry]],
    )
    for phase in phases.values():
        graph.add_node(
            phase.id,
            phase_handler(phase),
        )
        phase_exit = (
            after_actions[phase.id][-1].action_id
            if after_actions[phase.id]
            else phase.id
        )
        if phase.operation in {"selection", "end"}:
            graph.add_edge(phase_exit, END)
            continue
        source = phase_exit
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
            graph.add_edge(phase_exit, source)
        destinations = [
            phase_entries[destination]
            for destination in (list(phase.on.values()) if phase.on else [phase.next])
            if destination is not None
        ]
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
        "memory_results": state.get("memory_results", {}),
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
    memory_materials: Mapping[str, JSONValue] | None = None,
    memory_runtime: AgentMemoryRuntime | None = None,
    debug_breakpoints: bool = False,
    debug_pause: DebugPause = pdb_pause,
    debug_output: DebugOutput | None = None,
) -> AgentResponse:
    """Invoke a LangGraph agent with exactly its authorized artifacts and tracing.

    Args:
        agent: Isolated LangGraph agent to invoke.
        invocation: Persisted invocation contract.
        artifacts: Authorized prior business artifacts.
        allowed_artifact_types: Artifact types accepted by this stage.
        files: Fresh virtual files authorized for this invocation.
        step_limit: Maximum LangGraph agent recursion steps.
        expected_type: Structured response type required by the stage.
        tracer: Correlated execution tracer.
        memory_materials: Authorized private results for this participant.
        memory_runtime: Owning loop for the memory-enabled agent's checkpoint.
        debug_breakpoints: Whether to pause around the model boundary.
        debug_pause: Injected debugger entry point.
        debug_output: Optional sink for complete breakpoint output blocks.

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
            "messages": [{"role": "user", "content": serialized, "id": invocation.id}],
            "files": dict(files),
            "memory_identity": {
                "session_id": invocation.session_id,
                "participant_id": invocation.participant_id,
                "branch_id": invocation.id,
            },
            "memory_mandatory_state": invocation.model_dump(mode="json"),
            "memory_materials": {
                key: value
                for key, value in (memory_materials or {}).items()
                if isinstance(value, dict)
                and value.get("participant_id") == invocation.participant_id
            },
        }
        material_files = tuple(
            reference.path for reference in invocation.material_references
        )
        virtual_files = tuple(sorted(files))
        artifact_records = tuple(_debug_artifact_identity(item) for item in artifacts)
        debug_breakpoint(
            enabled=debug_breakpoints,
            title="Before agent invocation",
            explanation=(
                "Confira a tarefa, os materiais e os registros autorizados antes de "
                "transferir controle ao agente."
            ),
            position=f"{invocation.stage} -> chamada do agente",
            actor=f"participante {invocation.participant_id}",
            completed=(
                "A invocação foi persistida, os arquivos virtuais foram montados e "
                "a mensagem foi serializada."
            ),
            pending=(
                "agent.invoke ainda não recebeu o request e o modelo ainda não "
                "respondeu."
            ),
            question=(
                "Este participante receberá os arquivos e artefatos autorizados para "
                "esta etapa, com os mesmos IDs registrados na invocação?"
            ),
            divergence=(
                "A preparação do contexto pelo workflow divergiu do contrato da "
                "invocação antes de o agente ou o modelo responder."
            ),
            summary={
                "participant_id": invocation.participant_id,
                "stage": invocation.stage,
                "invocation_id": invocation.id,
                "task": {
                    "instruction": invocation.instruction,
                    "challenge": invocation.challenge,
                    "information": invocation.information,
                    "constraints": invocation.constraints,
                },
                "authorial_files": material_files,
                "virtual_files": virtual_files,
                "artifacts": artifact_records,
            },
            commands=(
                (
                    "pp invocation",
                    "Confirma a tarefa e os IDs autorizados persistidos.",
                ),
                ("pp material_files", "Mostra os arquivos autorais desta chamada."),
                (
                    "pp virtual_files",
                    "Mostra os caminhos disponíveis no ambiente do agente.",
                ),
                ("pp artifacts", "Mostra o conteúdo completo dos registros recebidos."),
                ("pp request", "Mostra o pacote que será entregue ao LangGraph agent."),
            ),
            assertions={
                "Only stage-authorized artifacts reach the agent.": lambda: DebugCheck(
                    expected=allowed_artifact_types,
                    observed=artifact_types,
                    passed=not unknown_types,
                ),
                "Supplied artifact IDs match the invocation contract.": lambda: (
                    DebugCheck(
                        expected=invocation.prior_artifact_ids,
                        observed=tuple(item.id for item in artifacts),
                        passed=(
                            tuple(item.id for item in artifacts)
                            == invocation.prior_artifact_ids
                        ),
                    )
                ),
            },
            pause=debug_pause,
            output=debug_output,
        )
        if unknown_types:
            raise ValueError(
                f"Invocation contains unauthorized artifacts: {sorted(unknown_types)}"
            )
        if tuple(item.id for item in artifacts) != invocation.prior_artifact_ids:
            raise ValueError("Invocation artifact IDs do not match supplied artifacts.")
        agent_config = {
            "recursion_limit": step_limit,
            "callbacks": [callback],
            "configurable": {"thread_id": invocation.id},
        }
        if (
            memory_runtime is not None
            and invocation.participant_id in memory_runtime.services
        ):
            # Async saver and memory resources stay on their owning loop.
            result = memory_runtime.loop.run(
                agent.ainvoke(request, config=agent_config)
            )
        else:
            result = agent.invoke(request, config=agent_config)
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
        debug_breakpoint(
            enabled=debug_breakpoints,
            title="Agent response validated",
            explanation=(
                "Leia o conteúdo de negócio devolvido pelo agente e confirme se ele "
                "corresponde ao contrato desta etapa."
            ),
            position=f"retorno de {invocation.stage} -> construção do artefato",
            actor=f"participante {invocation.participant_id}",
            completed=(
                "O agente respondeu e o retorno foi convertido para AgentResponse."
            ),
            pending=(
                "A resposta ainda não foi transformada em alternativa, avaliação ou "
                "movimento e nenhum desses artefatos foi persistido."
            ),
            question=(
                "O tipo de resposta recebido é o contrato exigido pela etapa desta "
                "invocação?"
            ),
            divergence=(
                "O agente devolveu um tipo incompatível com a etapa; a construção e "
                "a persistência do artefato de negócio ainda não ocorreram."
            ),
            summary={
                "participant_id": invocation.participant_id,
                "stage": invocation.stage,
                "invocation_id": invocation.id,
                "authorial_files": material_files,
                "expected_type": expected_type,
                "received_response": _debug_response_summary(response),
                "artifact_status": "not constructed",
            },
            commands=(
                ("pp invocation", "Mostra a tarefa que originou esta resposta."),
                ("pp response", "Mostra o AgentResponse completo já convertido."),
                ("pp result", "Mostra o retorno completo recebido do LangGraph agent."),
                (
                    "pp material_files",
                    "Relembra os materiais autorais disponíveis à chamada.",
                ),
            ),
            assertions={
                "Validated response type matches the workflow stage.": lambda: (
                    DebugCheck(
                        expected=expected_type,
                        observed=response.type,
                        passed=response.type == expected_type,
                    )
                ),
            },
            pause=debug_pause,
            output=debug_output,
        )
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


def _debug_selection_input(
    *,
    session_id: str,
    specialist_ids: tuple[str, ...],
    alternatives: tuple[Alternative, ...],
    assessments: tuple[AlternativeAssessment, ...],
    revision_round: int,
    using_revised_matrix: bool,
    enabled: bool,
    pause: DebugPause,
    output: DebugOutput | None = None,
) -> None:
    """Pause at the workflow boundary before pure minimax selection."""
    alternative_ids = tuple(item.id for item in alternatives)
    alternative_versions = {item.id: item.version for item in alternatives}
    expected_pairs = {
        (participant_id, alternative_id)
        for participant_id in specialist_ids
        for alternative_id in alternative_ids
    }
    received_pairs = {
        (item.participant_id, item.alternative_id) for item in assessments
    }
    alternative_records = tuple(_debug_artifact_identity(item) for item in alternatives)
    alternative_titles = {item.id: item.title for item in alternatives}
    assessment_matrix = tuple(
        {
            "alternative": (
                "{} ({}@{})".format(
                    alternative_titles.get(
                        item.alternative_id, "<unknown alternative>"
                    ),
                    item.alternative_id,
                    item.alternative_version,
                )
            ),
            "evaluator": item.participant_id,
            "position": item.position,
            "loss_score": item.loss_score,
        }
        for item in assessments
    )
    worst_losses = _debug_worst_losses(alternatives, assessments)
    expected_matrix = "revised" if revision_round > 0 else "initial"
    observed_matrix = "revised" if using_revised_matrix else "initial"
    invalid_record_references = tuple(
        {
            "assessment_id": item.id,
            "session_id": item.session_id,
            "alternative_id": item.alternative_id,
            "alternative_version": item.alternative_version,
        }
        for item in assessments
        if item.session_id != session_id
        or alternative_versions.get(item.alternative_id) != item.alternative_version
    )
    debug_breakpoint(
        enabled=enabled,
        title="Deterministic minimax input",
        explanation=(
            "Leia a matriz por proposta e avaliador antes que a função pura aplique "
            "o minimax. Nenhum agente é chamado nesta etapa."
        ),
        position="matriz final da rota -> cálculo minimax",
        actor="código determinístico da aplicação",
        completed=(
            "A rota escolheu a matriz inicial ou revisada e reuniu alternativas e "
            "avaliações em objetos de domínio."
        ),
        pending=(
            "select_alternatives ainda não calculou perdas máximas nem escolheu IDs."
        ),
        question=(
            "A matriz contém exatamente uma avaliação atual de cada especialista "
            "para cada alternativa listada?"
        ),
        divergence=(
            "A rota ou a montagem da matriz está inconsistente antes do cálculo "
            "minimax; a aritmética ainda não foi executada."
        ),
        summary={
            "revision_round": revision_round,
            "matrix": observed_matrix,
            "specialist_ids": specialist_ids,
            "alternatives": alternative_records,
            "assessment_matrix": assessment_matrix,
            "worst_declared_loss": worst_losses,
        },
        commands=(
            (
                "pp alternatives",
                "Mostra o conteúdo completo das propostas concorrentes.",
            ),
            (
                "pp assessments",
                "Mostra justificativas, condições e evidências completas.",
            ),
            (
                "pp assessment_matrix",
                "Mostra a matriz legível por proposta e avaliador.",
            ),
            ("pp expected_pairs", "Mostra todos os pares exigidos pelo cálculo."),
            ("pp received_pairs", "Mostra os pares realmente entregues ao cálculo."),
        ),
        assertions={
            "Selection uses the matrix required by the executed route.": lambda: (
                DebugCheck(
                    expected=expected_matrix,
                    observed=observed_matrix,
                    passed=observed_matrix == expected_matrix,
                )
            ),
            "Selection matrix contains every required specialist-alternative "
            "pair.": lambda: (
                DebugCheck(
                    expected={
                        "pairs": tuple(sorted(expected_pairs)),
                        "count": len(expected_pairs),
                    },
                    observed={
                        "pairs": tuple(sorted(received_pairs)),
                        "count": len(assessments),
                    },
                    passed=(
                        received_pairs == expected_pairs
                        and len(assessments) == len(expected_pairs)
                    ),
                )
            ),
            "Selection records share the session and current alternative "
            "versions.": lambda: (
                DebugCheck(
                    expected={"session_id": session_id, "invalid_references": ()},
                    observed={
                        "alternative_sessions": tuple(
                            item.session_id for item in alternatives
                        ),
                        "invalid_references": invalid_record_references,
                    },
                    passed=(
                        all(item.session_id == session_id for item in alternatives)
                        and not invalid_record_references
                    ),
                )
            ),
        },
        pause=pause,
        output=output,
    )



def _debug_artifact_identity(artifact: BaseModel) -> dict[str, object]:
    """Return concrete identity and business fields for debugger output."""
    if isinstance(artifact, Alternative):
        return {
            "type": "alternative",
            "id": artifact.id,
            "version": artifact.version,
            "author_ids": artifact.author_ids,
            "invocation_id": artifact.invocation_id,
            "title": artifact.title,
            "recommendation": artifact.content,
            "rationale": artifact.rationale,
        }
    if isinstance(artifact, AlternativeAssessment):
        return {
            "type": "assessment",
            "id": artifact.id,
            "author_id": artifact.participant_id,
            "alternative": f"{artifact.alternative_id}@{artifact.alternative_version}",
            "round": artifact.round,
            "position": artifact.position,
            "loss_score": artifact.loss_score,
            "invocation_id": artifact.invocation_id,
            "rationale": artifact.rationale,
            "conditions": artifact.conditions,
            "evidence": artifact.evidence,
        }
    if isinstance(artifact, FacilitatorMovement):
        return {
            "type": "facilitator_movement",
            "id": artifact.id,
            "action": artifact.action,
            "invocation_id": artifact.invocation_id,
            "rationale": artifact.rationale,
            "questions": tuple(
                question.model_dump(mode="json") for question in artifact.questions
            ),
        }
    if isinstance(artifact, SelectionResult):
        return {
            "type": "selection_result",
            "id": artifact.id,
            "status": artifact.status,
            "selected_alternative_ids": artifact.selected_alternative_ids,
            "pending_alternative_ids": artifact.pending_alternative_ids,
            "scores": tuple(score.model_dump(mode="json") for score in artifact.scores),
            "explanation": artifact.explanation,
        }
    raise TypeError(f"Unsupported debug artifact: {type(artifact).__name__}")



def _debug_response_summary(response: AgentResponse) -> dict[str, object]:
    """Return the business meaning of one structured agent response."""
    summary: dict[str, object] = {
        "type": response.type,
        "rationale": response.rationale,
    }
    if response.alternative is not None:
        summary["alternative"] = response.alternative.model_dump(mode="json")
    if response.assessments:
        summary["assessments"] = tuple(
            assessment.model_dump(mode="json") for assessment in response.assessments
        )
    if response.action is not None:
        summary["action"] = response.action
        summary["questions"] = tuple(
            question.model_dump(mode="json") for question in response.questions
        )
    return summary



def _debug_persisted_artifact_identity(artifact: Artifact) -> dict[str, object]:
    """Return the persisted envelope fields used in the final comparison."""
    return {
        "id": artifact.id,
        "session_id": artifact.session_id,
        "type": artifact.type,
        "author_id": artifact.author_id,
        "data": artifact.data,
    }



def _debug_worst_losses(
    alternatives: tuple[Alternative, ...],
    assessments: tuple[AlternativeAssessment, ...],
) -> dict[str, int | None]:
    """Summarize declared worst losses without treating missing scores as zero."""
    worst_losses: dict[str, int | None] = {}
    for alternative in alternatives:
        related = tuple(
            assessment
            for assessment in assessments
            if assessment.alternative_id == alternative.id
        )
        scores = tuple(
            assessment.loss_score
            for assessment in related
            if assessment.loss_score is not None
        )
        worst_losses[alternative.title] = (
            None if not related or len(scores) != len(related) else max(scores)
        )
    return worst_losses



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
    *,
    debug_breakpoints: bool = False,
    debug_pause: DebugPause = pdb_pause,
    debug_output: DebugOutput | None = None,
) -> None:
    """Persist one immutable validated business model.

    Args:
        repository: Business-record repository.
        artifact_type: Persisted artifact discriminator.
        author_id: Participant author, when applicable.
        model: Validated domain model to persist.
        debug_breakpoints: Whether to pause before persistence.
        debug_pause: Injected debugger entry point.
        debug_output: Optional sink for complete breakpoint output blocks.
    """
    identities_valid = bool(model.id and model.session_id)
    discriminator_valid = (
        (isinstance(model, Alternative)
        and artifact_type == "alternative")
        or (isinstance(model, AlternativeAssessment)
        and artifact_type == "assessment")
        or (isinstance(model, FacilitatorMovement)
        and artifact_type == "facilitator_movement")
        or (isinstance(model, SelectionResult)
        and artifact_type == "selection_result")
    )
    authorship_valid = (
        (isinstance(model, Alternative)
        and author_id is not None
        and model.author_ids == (author_id,))
        or (isinstance(model, AlternativeAssessment)
        and author_id == model.participant_id)
        or (isinstance(model, FacilitatorMovement)
        and author_id is not None)
        or (isinstance(model, SelectionResult)
        and author_id is None)
    )
    artifact_record = _debug_artifact_identity(model)
    if isinstance(model, Alternative):
        expected_artifact_type = "alternative"
        expected_author: object = model.author_ids
        observed_author: object = (author_id,) if author_id is not None else ()
    elif isinstance(model, AlternativeAssessment):
        expected_artifact_type = "assessment"
        expected_author = model.participant_id
        observed_author = author_id
    elif isinstance(model, FacilitatorMovement):
        expected_artifact_type = "facilitator_movement"
        expected_author = "non-empty participant id"
        observed_author = author_id
    else:
        expected_artifact_type = "selection_result"
        expected_author = None
        observed_author = author_id
    debug_breakpoint(
        enabled=debug_breakpoints,
        title="Before business artifact persistence",
        explanation=(
            "Compare o modelo construído pelo workflow com o envelope que será "
            "gravado como registro de negócio imutável."
        ),
        position=f"modelo {artifact_type} -> tabela artifacts",
        actor=author_id or "código determinístico da aplicação",
        completed=(
            "A resposta aceita foi convertida para um modelo de domínio com identidade "
            "e autoria definidas."
        ),
        pending=(
            "repository.record_artifact ainda não gravou este objeto na tabela "
            "artifacts."
        ),
        question=(
            "O artefato que será gravado conserva o tipo, ID, sessão, versão e autoria "
            "corretos para o modelo construído?"
        ),
        divergence=(
            "A conversão para o modelo de domínio ou seu envelope está incorreta; "
            "o PostgreSQL ainda não recebeu este artefato."
        ),
        summary={
            "database": str(repository.path),
            "table": "artifacts",
            "source_invocation_id": getattr(model, "invocation_id", None),
            "workflow_added_fields": {
                "id": model.id,
                "session_id": model.session_id,
                "author_id": author_id,
                "version": getattr(model, "version", None),
                "round": getattr(model, "round", None),
            },
            "author_id": author_id,
            "artifact": artifact_record,
        },
        commands=(
            ("pp repository.path", "Confirma o backend PostgreSQL de destino."),
            ("pp artifact_type", "Mostra o discriminador do envelope."),
            ("pp author_id", "Mostra a autoria que será gravada no envelope."),
            ("pp model", "Mostra conteúdo e vínculos completos do modelo."),
            (
                "pp artifact_record",
                "Mostra o resumo didático da identidade e do conteúdo.",
            ),
        ),
        assertions={
            "Business model identities are non-empty.": lambda: DebugCheck(
                expected={"id": "non-empty", "session_id": "non-empty"},
                observed={"id": model.id, "session_id": model.session_id},
                passed=identities_valid,
            ),
            "Artifact discriminator matches the domain model type.": lambda: DebugCheck(
                expected=expected_artifact_type,
                observed=artifact_type,
                passed=discriminator_valid,
            ),
            "Artifact authorship matches the domain model contract.": lambda: (
                DebugCheck(
                    expected=expected_author,
                    observed=observed_author,
                    passed=authorship_valid,
                )
            ),
        },
        pause=debug_pause,
        output=debug_output,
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

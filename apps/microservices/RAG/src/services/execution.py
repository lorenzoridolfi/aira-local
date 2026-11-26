"""Execute one validated Crew session without CLI or local durable files."""

from collections.abc import Callable
from contextlib import ExitStack
from pathlib import Path
from sys import exc_info

from langchain_core.language_models import BaseChatModel

from domain.events import SessionRequest
from domain.models import ParticipantDefinition, SelectionResult
from infrastructure.configuration import CrewConfiguration
from infrastructure.repository import BusinessRepository
from infrastructure.tracing import Tracer, error_payload
from services.agent_memory import AgentMemoryRuntime
from services.agent_knowledge import AgentKnowledgeRuntime
from services.catalog import (
    create_agents,
    load_catalog,
    snapshot_catalog,
    snapshot_composition,
)
from services.debugging import DebugOutput, DebugPause, debug_breakpoint, pdb_pause
from services.workflow import CrewState, create_workflow, initial_state

type ModelFactory = Callable[[ParticipantDefinition], BaseChatModel]


def execute_session(
    request: SessionRequest,
    *,
    repository: BusinessRepository,
    checkpointer: object,
    tracer: Tracer,
    model_factory: ModelFactory,
    root: Path,
    configuration: CrewConfiguration | None = None,
    debug_breakpoints: bool = False,
    debug_pause: DebugPause = pdb_pause,
    debug_output: DebugOutput | None = None,
    output_root: Path | None = None,
    result_callback: Callable[[CrewState], None] | None = None,
) -> SelectionResult | None:
    """Execute one complete Crew workflow and persist its business records.

    Args:
        request: Strict queue request for one session.
        repository: Selected business persistence adapter.
        checkpointer: Configured PostgreSQL LangGraph saver.
        tracer: Session-bound structured tracer.
        model_factory: Participant model constructor.
        configuration: Explicit application configuration including memory.
        root: Standalone project root containing ``config/``.
        debug_breakpoints: Enable the CLI's existing debugger boundaries.
        debug_pause: Injected debugger callback.
        debug_output: Sink for complete breakpoint diagnostics.
        output_root: CLI output root shown by the debugger.
        result_callback: Receive the completed state without running another graph.

    Returns:
        Selection result, or ``None`` when facilitation ends without selection.

    Raises:
        BaseException: Preserves the primary construction or workflow failure.
    """
    memory = None if configuration is None else configuration.memory
    rag = None if configuration is None else configuration.rag
    memory_bindings = (
        () if memory is None else tuple(memory.agent_bindings or ())
    )
    tool_names = (
        frozenset(
            name
            for binding in memory_bindings
            for name in binding.tool_names.values()
        )
        if memory is not None
        else frozenset()
    )
    rag_bindings = () if rag is None else tuple(rag.agent_bindings)
    bound_participant_ids = {
        binding.participant_id for binding in (*memory_bindings, *rag_bindings)
    }
    catalog = load_catalog(
        request.squad_id,
        root=root,
        memory_tool_names=tool_names,
        agent_tool_names={
            participant_id: frozenset(
                (
                    *(
                        name
                        for binding in memory_bindings
                        if binding.participant_id == participant_id
                        for name in binding.tool_names.values()
                    ),
                    *(
                        binding.tool_name
                        for binding in rag_bindings
                        if binding.participant_id == participant_id
                    ),
                )
            )
            for participant_id in bound_participant_ids
        },
    )
    debug_breakpoint(
        enabled=debug_breakpoints,
        title="Catalog loaded",
        explanation="Confira participantes, método e skills do catálogo mestre.",
        position=f"configuração -> {catalog.squad.process.entry}",
        actor="aplicação, antes da criação da sessão",
        completed="O catálogo mestre e seus recursos autorais foram validados.",
        pending="Sessão, agentes e workflow ainda não foram criados.",
        question="Os participantes e os arquivos são os autorizados para a sessão?",
        divergence="A seleção do catálogo divergiu antes de qualquer chamada ao LLM.",
        summary={
            "catalog_sources": {
                "participants": "config/hydra/crew_catalog.yaml#catalog.participants",
                "squad": (
                    "config/hydra/crew_catalog.yaml#catalog.squads."
                    f"{catalog.squad.id}"
                ),
                "method": (
                    "config/hydra/crew_catalog.yaml#catalog.methods."
                    f"{catalog.method.id}"
                ),
            },
            "squad_id": catalog.squad.id,
            "participant_ids": tuple(catalog.participants),
            "method": catalog.squad.method.model_dump(mode="json"),
            "skills": {
                identifier: tuple(item.reference.path for item in resources.skills)
                for identifier, resources in catalog.resources.items()
            },
            "process": catalog.squad.process.model_dump(mode="json"),
            "challenge": request.challenge,
            "information": request.information,
            "constraints": request.constraints,
        },
        commands=(
            ("pp catalog", "Mostra o catálogo mestre materializado."),
            ("pp request", "Mostra os dados e restrições da sessão."),
        ),
        pause=debug_pause,
        output=debug_output,
    )
    repository.create_session(
        session_id=request.session_id,
        thread_id=request.thread_id,
        challenge=request.challenge,
        information=request.information,
        constraints=request.constraints,
        participants=snapshot_catalog(catalog),
        composition=snapshot_composition(catalog),
    )
    tracer.emit(
        "application.execution.started",
        component="application",
        payload={"squad_id": request.squad_id, "step_limit": request.step_limit},
    )
    resources = ExitStack()
    try:
        models = {
            participant.id: model_factory(participant)
            for participant in catalog.participants.values()
        }
        runtime = None
        if memory is not None:
            runtime = resources.enter_context(
                AgentMemoryRuntime(
                    configuration,
                    models=models,
                    squad_id=request.squad_id,
                    session_id=request.session_id,
                    tenant_id=request.tenant_id,
                    user_id=request.user_id,
                    context_id=request.context_id,
                ).opened()
            )
        selected_rag_bindings = tuple(
            binding
            for binding in rag_bindings
            if binding.participant_id in catalog.participants
        )
        knowledge_runtime = None
        if selected_rag_bindings:
            knowledge_runtime = resources.enter_context(
                AgentKnowledgeRuntime(
                    configuration,
                    tenant_id=request.tenant_id,
                    bindings=selected_rag_bindings,
                    loop=None if runtime is None else runtime.loop,
                ).opened()
            )
        agents = create_agents(
            catalog,
            models,
            memory_services=None if runtime is None else runtime.services,
            memory_checkpointer=None if runtime is None else runtime.checkpointer,
            memory_runtime=None if runtime is None else runtime.loop,
            memory_session_id=None if runtime is None else request.session_id,
            memory_tools=None if runtime is None else runtime.tools,
            knowledge_tools=(
                None if knowledge_runtime is None else knowledge_runtime.tools
            ),
        )
        workflow = create_workflow(
            catalog=catalog,
            agents=agents,
            repository=repository,
            checkpointer=checkpointer,
            step_limit=request.step_limit,
            tracer=tracer,
            memory_runtime=runtime,
            debug_breakpoints=debug_breakpoints,
            debug_pause=debug_pause,
            debug_output=debug_output,
            output_root=output_root,
        )
        config = {"configurable": {"thread_id": request.thread_id}}
        if debug_breakpoints:
            config["max_concurrency"] = 1
        checkpoint = workflow.get_state(config)
        session = repository.get_session(request.session_id)
        if session.status == "failed":
            if not checkpoint.next:
                raise RuntimeError(
                    f"Session {request.session_id} failed without a resumable "
                    "checkpoint."
                )
            repository.prepare_retry(
                request.session_id,
                started=checkpoint.values.get("status") == "running",
            )
        if checkpoint.values:
            if checkpoint.next:
                result = workflow.invoke(None, config=config)
            else:
                result = checkpoint.values
        else:
            result = workflow.invoke(
                initial_state(
                    session_id=request.session_id,
                    thread_id=request.thread_id,
                    challenge=request.challenge,
                    information=request.information,
                    constraints=request.constraints,
                ),
                config=config,
            )
    except BaseException as error:
        try:
            tracer.emit(
                "application.execution.failed",
                component="application",
                payload={"error": error_payload(error)},
            )
        except Exception as trace_error:
            error.add_note(
                "Failure tracing also failed: "
                f"{type(trace_error).__name__}: {trace_error}"
            )
        try:
            if repository.get_session(request.session_id).status in {
                "created",
                "running",
            }:
                repository.record_failure(
                    session_id=request.session_id,
                    stage="execution",
                    error=error,
                )
        except Exception as persistence_error:
            error.add_note(
                "Failure persistence also failed: "
                f"{type(persistence_error).__name__}: {persistence_error}"
            )
        raise
    finally:
        resources.__exit__(*exc_info())
    tracer.emit(
        "application.execution.completed",
        component="application",
        payload={"status": result["status"]},
    )
    selection = result.get("selection_result")
    if result_callback is not None:
        result_callback(result)
    return SelectionResult.model_validate(selection) if selection is not None else None

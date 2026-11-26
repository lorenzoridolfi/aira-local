"""Execute one validated Crew session without CLI or local durable files."""

from collections.abc import Callable
from pathlib import Path

from langchain_core.language_models import BaseChatModel

from domain.events import SessionRequest
from domain.models import ParticipantDefinition, SelectionResult
from infrastructure.repository import BusinessRepository
from infrastructure.tracing import Tracer, error_payload
from services.catalog import (
    create_agents,
    load_catalog,
    snapshot_catalog,
    snapshot_composition,
)
from services.workflow import create_workflow, initial_state

type ModelFactory = Callable[[ParticipantDefinition], BaseChatModel]


def execute_session(
    request: SessionRequest,
    *,
    repository: BusinessRepository,
    checkpointer: object,
    tracer: Tracer,
    model_factory: ModelFactory,
    root: Path,
) -> SelectionResult | None:
    """Execute one complete Crew workflow and persist its business records.

    Args:
        request: Strict queue request for one session.
        repository: Selected business persistence adapter.
        checkpointer: Configured PostgreSQL LangGraph saver.
        tracer: Session-bound structured tracer.
        model_factory: Participant model constructor.
        root: Standalone project root containing ``config/``.

    Returns:
        Selection result, or ``None`` when facilitation ends without selection.

    Raises:
        BaseException: Preserves the primary construction or workflow failure.
    """
    catalog = load_catalog(request.squad_id, root=root)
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
    try:
        models = {
            participant.id: model_factory(participant)
            for participant in catalog.participants.values()
        }
        agents = create_agents(catalog, models)
        workflow = create_workflow(
            catalog=catalog,
            agents=agents,
            repository=repository,
            checkpointer=checkpointer,
            step_limit=request.step_limit,
            tracer=tracer,
        )
        config = {"configurable": {"thread_id": request.thread_id}}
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
    tracer.emit(
        "application.execution.completed",
        component="application",
        payload={"status": result["status"]},
    )
    selection = result.get("selection_result")
    return SelectionResult.model_validate(selection) if selection is not None else None

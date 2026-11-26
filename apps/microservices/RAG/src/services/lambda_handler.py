"""AWS Lambda entry point for SQS-triggered Crew executions."""

import logging
from functools import partial
from pathlib import Path
from uuid import uuid4

import boto3
from langchain_core.language_models import BaseChatModel

from domain.events import BatchItemFailure, SQSEvent, SQSRecord, batch_response
from domain.models import JSONObject, ParticipantDefinition
from infrastructure.configuration import (
    CONFIGURATION_BASE,
    CrewConfiguration,
    RuntimeConfiguration,
    load_deployment_configuration,
)
from infrastructure.execution_lease import LeaseHeartbeat as _LeaseHeartbeat
from infrastructure.model_provider import create_chat_model
from infrastructure.output_queue import SessionOutputPublisher, SQSOutputPublisher
from infrastructure.postgres_checkpoints import open_checkpointer
from infrastructure.repository import BusinessRepository
from infrastructure.tracing import LoggingTraceSink, Tracer
from services.execution import ModelFactory, execute_session
from services.repository_factory import create_repository

LOGGER = logging.getLogger("crew_lambda")
LOGGER.setLevel(logging.INFO)


def handler(event: JSONObject, context: object) -> JSONObject:
    """Process SQS records and return identifiers requiring redelivery.

    Args:
        event: Raw AWS Lambda SQS event.
        context: AWS Lambda invocation context; not used by the workflow.

    Returns:
        Partial batch response containing failed SQS message identifiers.

    Raises:
        ValueError: If required runtime configuration is absent or invalid.
        pydantic.ValidationError: If the event envelope is invalid.
    """
    del context
    envelope = SQSEvent.model_validate(event)
    configuration = load_deployment_configuration()
    runtime = configuration.runtime
    if runtime is None:
        raise ValueError("Lambda requires runtime configuration.")
    maximum_step_limit = runtime.maximum_step_limit
    lease_seconds = runtime.request_lease_seconds
    database_url = configuration.postgres.url
    project_root = CONFIGURATION_BASE
    repository = create_repository(configuration.postgres)
    output_publisher = _create_output_publisher(runtime)
    try:
        with open_checkpointer(database_url) as checkpointer:
            return process_event(
                envelope,
                maximum_step_limit=maximum_step_limit,
                lease_seconds=lease_seconds,
                project_root=project_root,
                repository=repository,
                checkpointer=checkpointer,
                model_factory=partial(_create_model, configuration=configuration),
                output_publisher=output_publisher,
                memory_configuration=configuration,
            )
    finally:
        repository.close()


def process_event(
    envelope: SQSEvent,
    *,
    maximum_step_limit: int,
    lease_seconds: int,
    project_root: Path,
    repository: BusinessRepository,
    checkpointer: object,
    model_factory: ModelFactory,
    output_publisher: SessionOutputPublisher,
    memory_configuration: CrewConfiguration | None = None,
) -> JSONObject:
    """Process a validated batch with explicitly composed dependencies.

    Args:
        envelope: Validated SQS event envelope.
        maximum_step_limit: Maximum accepted request recursion limit.
        lease_seconds: Duration granted to each request claim and renewal.
        project_root: Standalone project root containing authored configuration.
        repository: Business persistence and idempotency adapter.
        checkpointer: Durable LangGraph checkpoint saver.
        model_factory: Participant model constructor.
        output_publisher: Destination for terminal session events.
        memory_configuration: Explicit Hydra configuration for memory integration.

    Returns:
        Partial batch response containing failed SQS message identifiers.
    """
    failures: list[BatchItemFailure] = []
    for record in envelope.Records:
        try:
            _process_record(
                record,
                maximum_step_limit=maximum_step_limit,
                lease_seconds=lease_seconds,
                project_root=project_root,
                repository=repository,
                checkpointer=checkpointer,
                model_factory=model_factory,
                output_publisher=output_publisher,
                memory_configuration=memory_configuration,
            )
        except Exception:
            LOGGER.exception(
                "Crew SQS record failed", extra={"message_id": record.messageId}
            )
            failures.append(BatchItemFailure(itemIdentifier=record.messageId))
    return batch_response(failures)


def _process_record(
    record: SQSRecord,
    *,
    maximum_step_limit: int,
    lease_seconds: int,
    project_root: Path,
    repository: BusinessRepository,
    checkpointer: object,
    model_factory: ModelFactory,
    output_publisher: SessionOutputPublisher,
    memory_configuration: CrewConfiguration | None = None,
) -> None:
    """Claim and execute one queue record exactly once."""
    request = record.request(maximum_step_limit=maximum_step_limit)
    owner_id = str(uuid4())
    claim = repository.claim_request(
        request_id=request.request_id,
        session_id=request.session_id,
        payload_hash=request.payload_hash(),
        owner_id=owner_id,
        lease_seconds=lease_seconds,
    )
    if not claim.acquired:
        if claim.status == "completed":
            return
        raise RuntimeError(
            f"Request {claim.request_id} is owned by another active execution."
        )
    tracer = Tracer(
        trace_id=str(uuid4()),
        session_id=request.session_id,
        thread_id=request.thread_id,
        sink=LoggingTraceSink(LOGGER),
    )
    heartbeat = _LeaseHeartbeat(
        repository,
        request.request_id,
        owner_id,
        lease_seconds,
    )
    with repository.execution_scope(
        request.request_id,
        request.session_id,
        owner_id,
    ):
        heartbeat.start()
        try:
            execute_session(
                request,
                repository=repository,
                checkpointer=checkpointer,
                tracer=tracer,
                model_factory=model_factory,
                root=project_root,
                configuration=memory_configuration,
            )
            delivery = repository.stage_session_output(
                request_id=request.request_id,
                session_id=request.session_id,
                squad_id=request.squad_id,
            )
            if not delivery.published:
                output_publisher.publish(delivery.event)
                repository.mark_session_output_published(
                    event_id=delivery.event.event_id,
                    session_id=request.session_id,
                )
            heartbeat.raise_if_failed()
        except BaseException as error:
            heartbeat.stop()
            try:
                repository.fail_request(request.request_id, owner_id, error)
            except Exception:
                LOGGER.exception(
                    "Failed to release request lease",
                    extra={"request_id": request.request_id},
                )
                error.add_note(
                    "Request lease release also failed; inspect Lambda logs."
                )
            raise
        heartbeat.stop()
        heartbeat.raise_if_failed()
        repository.complete_request(request.request_id, owner_id)


def _create_model(
    participant: ParticipantDefinition,
    *,
    configuration: CrewConfiguration,
) -> BaseChatModel:
    """Construct the selected provider from the invocation's composed settings."""
    return create_chat_model(configuration, model_name=participant.deployment)


def _create_output_publisher(
    configuration: RuntimeConfiguration,
) -> SessionOutputPublisher:
    """Create the output publisher with explicit application endpoint and region."""
    sqs = boto3.client(
        "sqs",
        endpoint_url=configuration.aws_endpoint_url,
        region_name=configuration.aws_region,
    )
    return SQSOutputPublisher(sqs, configuration.output_queue_url)

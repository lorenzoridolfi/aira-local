"""AWS Lambda entry point for SQS-triggered Crew executions."""

import logging
import os
import threading
from pathlib import Path
from uuid import uuid4

import boto3
from langchain_core.language_models import BaseChatModel

from domain.events import BatchItemFailure, SQSEvent, SQSRecord, batch_response
from domain.models import JSONObject, ParticipantDefinition
from infrastructure.azure_openai import get_azure_chat_model
from infrastructure.output_queue import SessionOutputPublisher, SQSOutputPublisher
from infrastructure.postgres_checkpoints import open_checkpointer
from infrastructure.repository import BusinessRepository
from infrastructure.tracing import LoggingTraceSink, Tracer
from services.execution import ModelFactory, execute_session
from services.repository_factory import create_repository

LOGGER = logging.getLogger("crew_lambda")
LOGGER.setLevel(logging.INFO)


class _LeaseHeartbeat:
    """Renew one request lease until execution reaches a terminal boundary.

    Attributes:
        repository: Persistence adapter owning the lease operation.
        request_id: Idempotent request identifier.
        owner_id: Current lease owner identifier.
        lease_seconds: Duration granted by each successful renewal.
    """

    def __init__(
        self,
        repository: BusinessRepository,
        request_id: str,
        owner_id: str,
        lease_seconds: int,
    ) -> None:
        """Configure periodic lease renewal for one owned request.

        Args:
            repository: Persistence adapter used for renewals.
            request_id: Idempotent request identifier.
            owner_id: Current lease owner identifier.
            lease_seconds: Positive duration granted by each renewal.
        """
        self.repository = repository
        self.request_id = request_id
        self.owner_id = owner_id
        self.lease_seconds = lease_seconds
        self._stop = threading.Event()
        self._error: Exception | None = None
        self._thread = threading.Thread(
            target=self._run,
            name=f"lease-{request_id}",
            daemon=True,
        )

    def start(self) -> None:
        """Start the background renewal loop."""
        self._thread.start()

    def stop(self) -> None:
        """Stop renewal and wait for the worker to finish."""
        self._stop.set()
        self._thread.join()

    def raise_if_failed(self) -> None:
        """Propagate a renewal failure before request completion.

        Raises:
            RuntimeError: If the renewal thread lost or failed to extend the lease.
        """
        if self._error is not None:
            raise RuntimeError(
                f"Lease renewal failed for request {self.request_id}."
            ) from self._error

    def _run(self) -> None:
        """Renew before expiry and retain the first renewal error."""
        interval = max(0.1, self.lease_seconds / 3)
        while not self._stop.wait(interval):
            try:
                self.repository.renew_request(
                    self.request_id,
                    self.owner_id,
                    lease_seconds=self.lease_seconds,
                )
            except Exception as error:
                self._error = error
                self._stop.set()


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
    maximum_step_limit = _positive_int("CREW_MAX_STEP_LIMIT")
    lease_seconds = _positive_int("CREW_REQUEST_LEASE_SECONDS")
    database_url = _required("CREW_DATABASE_URL")
    project_root = Path(__file__).resolve().parents[2]
    repository = create_repository(os.environ)
    output_publisher = _create_output_publisher()
    try:
        with open_checkpointer(database_url) as checkpointer:
            return process_event(
                envelope,
                maximum_step_limit=maximum_step_limit,
                lease_seconds=lease_seconds,
                project_root=project_root,
                repository=repository,
                checkpointer=checkpointer,
                model_factory=_create_model,
                output_publisher=output_publisher,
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


def _create_model(participant: ParticipantDefinition) -> BaseChatModel:
    """Create the Azure model configured for one participant."""
    return get_azure_chat_model(azure_deployment=participant.deployment)


def _create_output_publisher() -> SessionOutputPublisher:
    """Create the SQS publisher configured for terminal session events."""
    endpoint = os.environ.get("CREW_AWS_ENDPOINT_URL", "").strip() or None
    sqs = boto3.client("sqs", endpoint_url=endpoint)
    return SQSOutputPublisher(sqs, _required("CREW_OUTPUT_QUEUE_URL"))


def _required(name: str) -> str:
    """Return one non-empty required Lambda environment variable."""
    value = os.environ.get(name, "").strip()
    if not value:
        raise ValueError(f"Missing required environment variable: {name}")
    return value


def _positive_int(name: str) -> int:
    """Return one required positive integer environment setting."""
    value = int(_required(name))
    if value < 1:
        raise ValueError(f"{name} must be positive.")
    return value

"""Required integration checks against provisioned local MiniStack services."""

import json
import time
from dataclasses import replace
from datetime import datetime, timedelta
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from uuid import uuid4

import boto3
import psycopg
import pytest
from botocore.exceptions import ClientError
from fakes import ModelRequestDump, RecordingOutputPublisher, ScriptedChatModel
from langchain_core.messages import AIMessage
from scenarios import SPECIALIST_IDS, workflow_scripts
from service_support import database_url as configured_database_url
from service_support import ministack_configuration

from domain.events import SessionOutputEvent, SessionRequest, SQSEvent, SQSRecord
from domain.models import ParticipantDefinition
from infrastructure.configuration import load_configuration
from infrastructure.postgres_checkpoints import open_checkpointer
from infrastructure.postgres_repository import PostgresRepository
from infrastructure.lambda_deployment import ImageBuildConfig, inspect_image
from services.lambda_handler import _LeaseHeartbeat, _process_record, process_event

PROJECT_ROOT = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.integration


class FailOnceOutputPublisher(RecordingOutputPublisher):
    """Fail the first delivery and record the retried session event."""

    def __init__(self) -> None:
        """Create a publisher with one pending injected failure."""
        super().__init__()
        self.attempts = 0

    def publish(self, event: SessionOutputEvent) -> None:
        """Raise once, then record the same logical event.

        Args:
            event: Terminal session event.

        Raises:
            RuntimeError: On the first publication attempt.
        """
        self.attempts += 1
        if self.attempts == 1:
            raise RuntimeError("injected output queue failure")
        super().publish(event)



def aws_client(service: str):
    """Create a client bound to the required local MiniStack endpoint."""
    return boto3.client(
        service,
        endpoint_url=ministack_configuration().aws_endpoint_url,
        region_name=ministack_configuration().aws_region,
        aws_access_key_id=ministack_configuration().aws_access_key_id,
        aws_secret_access_key=ministack_configuration().aws_secret_access_key,
    )


def wait_for_function(function_name: str) -> None:
    """Wait for one MiniStack Lambda function to become active.

    Args:
        function_name: Function name to inspect.

    Raises:
        AssertionError: If the function does not become ready within 60 seconds.
    """
    lambda_client = aws_client("lambda")
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        configuration = lambda_client.get_function_configuration(
            FunctionName=function_name
        )
        if (
            configuration.get("State", "Active") == "Active"
            and configuration.get("LastUpdateStatus", "Successful") == "Successful"
        ):
            return
        time.sleep(1)
    raise AssertionError(f"Lambda function did not become ready: {function_name}")


def integration_image() -> str:
    """Require the integration image built by the current test execution."""
    config = ImageBuildConfig.load("crew_operations")
    inspected = inspect_image(config.integration_tag)
    image_id = inspected.get("Id")
    size = inspected.get("Size")
    if not isinstance(image_id, str) or type(size) is not int:
        raise ValueError("Docker returned invalid integration image metadata.")
    if size > config.uncompressed_limit_bytes:
        raise ValueError("Lambda image size limit exceeded: integration.")
    return image_id


def test_ministack_resources_and_database_are_provisioned() -> None:
    """Require the real queue, function, mapping, and PostgreSQL schemas."""
    queue_url = ministack_configuration().input_queue_url
    output_queue_url = ministack_configuration().output_queue_url
    function_name = ministack_configuration().function_name
    database_url = configured_database_url()
    queue_arn = aws_client("sqs").get_queue_attributes(
        QueueUrl=queue_url,
        AttributeNames=["QueueArn", "RedrivePolicy", "VisibilityTimeout"],
    )["Attributes"]["QueueArn"]
    function = aws_client("lambda").get_function(FunctionName=function_name)
    production_config = ImageBuildConfig.load("crew_operations")
    production_image_id = inspect_image(production_config.production_tag).get("Id")
    assert isinstance(production_image_id, str)
    assert production_image_id in {
        function["Code"].get("ImageUri"),
        function["Code"].get("ResolvedImageUri"),
    }
    aws_client("sqs").get_queue_attributes(
        QueueUrl=output_queue_url,
        AttributeNames=["QueueArn"],
    )
    mappings = aws_client("lambda").list_event_source_mappings(
        EventSourceArn=queue_arn,
        FunctionName=function_name,
    )["EventSourceMappings"]
    assert len(mappings) == 1
    assert mappings[0]["BatchSize"] == 1
    assert mappings[0]["FunctionResponseTypes"] == ["ReportBatchItemFailures"]

    with psycopg.connect(database_url) as connection:
        tables = {
            row[0]
            for row in connection.execute(
                """
                SELECT table_name FROM information_schema.tables
                WHERE table_schema = 'public'
                """
            ).fetchall()
        }
        applied_migrations = connection.execute(
            "SELECT version, sha256 FROM schema_migrations ORDER BY version"
        ).fetchall()
    assert {
        "sessions",
        "artifacts",
        "execution_requests",
        "session_output_outbox",
        "schema_migrations",
        "checkpoints",
    } <= tables
    migration_files = sorted((PROJECT_ROOT / "migrations").glob("*.sql"))
    assert [row[0] for row in applied_migrations] == [
        path.name for path in migration_files
    ]
    assert all(len(row[1]) == 64 for row in applied_migrations)


def test_deployed_production_handler_composes_configuration_and_opens_postgres() -> (
    None
):
    """Require runtime startup and partial failure for an invalid request body."""
    message_id = str(uuid4())
    # A valid envelope reaches configuration and PostgreSQL initialization;
    # the invalid request body then fails before a session or model is created.
    event = {"Records": [{"messageId": message_id, "body": "{}"}]}
    response = aws_client("lambda").invoke(
        FunctionName=ministack_configuration().function_name,
        Payload=json.dumps(event).encode("utf-8"),
    )
    with response["Payload"] as stream:
        payload = json.load(stream)
    assert "FunctionError" not in response, payload
    assert payload == {"batchItemFailures": [{"itemIdentifier": message_id}]}


def test_invalid_sqs_message_is_redelivered_to_dlq() -> None:
    """Require the real event mapping to redeliver a failed record to the DLQ."""
    sqs = aws_client("sqs")
    queue_url = ministack_configuration().input_queue_url
    dlq_url = sqs.get_queue_url(
        QueueName=ministack_configuration().dead_letter_queue_name
    )["QueueUrl"]
    marker = str(uuid4())
    sqs.set_queue_attributes(
        QueueUrl=queue_url,
        Attributes={"VisibilityTimeout": "1"},
    )
    try:
        sqs.send_message(
            QueueUrl=queue_url,
            MessageBody=json.dumps({"marker": marker}),
        )
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            messages = sqs.receive_message(
                QueueUrl=dlq_url,
                MaxNumberOfMessages=10,
                WaitTimeSeconds=1,
            ).get("Messages", [])
            for message in messages:
                if marker in message["Body"]:
                    sqs.delete_message(
                        QueueUrl=dlq_url,
                        ReceiptHandle=message["ReceiptHandle"],
                    )
                    return
            time.sleep(1)
        raise AssertionError("Invalid SQS message was not redelivered to the DLQ.")
    finally:
        sqs.set_queue_attributes(
            QueueUrl=queue_url,
            Attributes={"VisibilityTimeout": "900"},
        )


def test_valid_sqs_message_runs_through_deployed_lambda_image() -> None:
    """Execute the real SQS mapping and Lambda image with scripted models."""
    lambda_client = aws_client("lambda")
    sqs = aws_client("sqs")
    function_name = f"{ministack_configuration().function_name}-integration"
    queue_url = sqs.create_queue(
        QueueName=f"{ministack_configuration().input_queue_name}-integration",
        Attributes={"VisibilityTimeout": "30"},
    )["QueueUrl"]
    queue_arn = sqs.get_queue_attributes(
        QueueUrl=queue_url,
        AttributeNames=["QueueArn"],
    )["Attributes"]["QueueArn"]
    production = lambda_client.get_function_configuration(
        FunctionName=ministack_configuration().function_name
    )
    settings = {
        "Role": production["Role"],
        "ImageConfig": {"Command": ["deployed_handler.handler"]},
        "Timeout": production["Timeout"],
        "MemorySize": production["MemorySize"],
        "Environment": production["Environment"],
    }
    image_id = integration_image()
    try:
        lambda_client.get_function(FunctionName=function_name)
    except ClientError as error:
        if error.response["Error"]["Code"] != "ResourceNotFoundException":
            raise
        lambda_client.create_function(
            FunctionName=function_name,
            PackageType="Image",
            Code={"ImageUri": image_id},
            **settings,
        )
    else:
        lambda_client.update_function_configuration(
            FunctionName=function_name,
            **settings,
        )
        wait_for_function(function_name)
        lambda_client.update_function_code(
            FunctionName=function_name,
            ImageUri=image_id,
            Publish=True,
        )
    wait_for_function(function_name)
    mappings = lambda_client.list_event_source_mappings(
        EventSourceArn=queue_arn,
        FunctionName=function_name,
    )["EventSourceMappings"]
    if mappings:
        lambda_client.update_event_source_mapping(
            UUID=mappings[0]["UUID"],
            BatchSize=1,
            FunctionResponseTypes=["ReportBatchItemFailures"],
            Enabled=True,
        )
    else:
        lambda_client.create_event_source_mapping(
            EventSourceArn=queue_arn,
            FunctionName=function_name,
            BatchSize=1,
            FunctionResponseTypes=["ReportBatchItemFailures"],
            Enabled=True,
        )
    mapping_deadline = time.monotonic() + 60
    while time.monotonic() < mapping_deadline:
        current = lambda_client.list_event_source_mappings(
            EventSourceArn=queue_arn,
            FunctionName=function_name,
        )["EventSourceMappings"]
        if current and current[0].get("State") == "Enabled":
            break
        time.sleep(1)
    else:
        raise AssertionError("Integration event source mapping did not enable.")

    request = SessionRequest(
        request_id=str(uuid4()),
        session_id=str(uuid4()),
        thread_id=str(uuid4()),
        tenant_id="tests",
        user_id="ministack",
        context_id="deployed-handler",
        squad_id="technical-incident-triage",
        challenge="Validate deployed SQS to Lambda execution.",
        information=("The service is degraded.",),
        constraints=("Use deterministic integration models.",),
        step_limit=25,
    )
    sqs.send_message(QueueUrl=queue_url, MessageBody=request.model_dump_json())
    deadline = time.monotonic() + 90
    row = None
    while time.monotonic() < deadline:
        with psycopg.connect(configured_database_url()) as connection:
            row = connection.execute(
                "SELECT status, attempt_count, error FROM execution_requests "
                "WHERE request_id = %s",
                (request.request_id,),
            ).fetchone()
        if row is not None and row[0] == "completed":
            break
        time.sleep(1)
    with psycopg.connect(configured_database_url()) as connection:
        failure_artifacts = connection.execute(
            "SELECT data FROM artifacts "
            "WHERE session_id = %s AND type = 'failure' ORDER BY created_at",
            (request.session_id,),
        ).fetchall()
    assert row is not None and row[:2] == ("completed", 1), {
        "execution_request": row,
        "failure_artifacts": [item[0] for item in failure_artifacts],
    }
    repository = PostgresRepository(configured_database_url(), pool_size=1)
    try:
        assert repository.get_session(request.session_id).status == "completed"
        assert any(
            artifact.type == "selection_result"
            for artifact in repository.list_artifacts(request.session_id)
        )
    finally:
        repository.close()

    output_deadline = time.monotonic() + 30
    output_event = None
    output_queue_url = ministack_configuration().output_queue_url
    while time.monotonic() < output_deadline:
        messages = sqs.receive_message(
            QueueUrl=output_queue_url,
            MaxNumberOfMessages=10,
            WaitTimeSeconds=1,
        ).get("Messages", [])
        for message in messages:
            payload = json.loads(message["Body"])
            sqs.delete_message(
                QueueUrl=output_queue_url,
                ReceiptHandle=message["ReceiptHandle"],
            )
            if payload.get("session_id") == request.session_id:
                output_event = payload
                break
        if output_event is not None:
            break
    assert output_event is not None
    assert output_event["event_type"] == "session.completed"
    assert output_event["request_id"] == request.request_id
    assert output_event["selection_status"] == "selected"
    assert output_event["artifact_ids"]

    with psycopg.connect(configured_database_url()) as connection:
        outbox = connection.execute(
            "SELECT payload, published_at FROM session_output_outbox "
            "WHERE session_id = %s",
            (request.session_id,),
        ).fetchone()
    assert outbox is not None
    assert outbox[0] == output_event
    assert outbox[1] is not None


def test_postgres_request_lease_recovers_and_completes() -> None:
    """Exercise active, released, reacquired, and completed request leases."""
    repository = PostgresRepository(configured_database_url(), pool_size=1)
    request_id = str(uuid4())
    session_id = str(uuid4())
    first_owner = str(uuid4())
    second_owner = str(uuid4())
    try:
        first = repository.claim_request(
            request_id=request_id,
            session_id=session_id,
            payload_hash="a" * 64,
            owner_id=first_owner,
            lease_seconds=60,
        )
        active = repository.claim_request(
            request_id=request_id,
            session_id=session_id,
            payload_hash="a" * 64,
            owner_id=second_owner,
            lease_seconds=60,
        )
        assert first.acquired is True
        assert active.acquired is False
        assert active.owner_id == first_owner

        repository.fail_request(request_id, first_owner, RuntimeError("retry"))
        recovered = repository.claim_request(
            request_id=request_id,
            session_id=session_id,
            payload_hash="a" * 64,
            owner_id=second_owner,
            lease_seconds=60,
        )
        assert recovered.acquired is True
        assert recovered.owner_id == second_owner

        repository.complete_request(request_id, second_owner)
        completed = repository.claim_request(
            request_id=request_id,
            session_id=session_id,
            payload_hash="a" * 64,
            owner_id=str(uuid4()),
            lease_seconds=60,
        )
        assert completed.status == "completed"
        assert completed.acquired is False
    finally:
        repository.close()


def test_concurrent_claims_acquire_exactly_one_owner() -> None:
    """Serialize concurrent deliveries of the same idempotency key."""
    request_id = str(uuid4())
    session_id = str(uuid4())
    owners = (str(uuid4()), str(uuid4()))
    barrier = Barrier(len(owners))

    def claim(owner_id: str):
        """Open an independent consumer connection and race one claim."""
        repository = PostgresRepository(configured_database_url(), pool_size=1)
        try:
            barrier.wait()
            return repository.claim_request(
                request_id=request_id,
                session_id=session_id,
                payload_hash="b" * 64,
                owner_id=owner_id,
                lease_seconds=60,
            )
        finally:
            repository.close()

    with ThreadPoolExecutor(max_workers=2) as executor:
        claims = list(executor.map(claim, owners))

    assert sum(claim.acquired for claim in claims) == 1
    acquired = next(claim for claim in claims if claim.acquired)
    rejected = next(claim for claim in claims if not claim.acquired)
    assert rejected.owner_id == acquired.owner_id


def test_expired_owner_cannot_write_or_complete_after_reclaim() -> None:
    """Fence stale business writes after a second consumer acquires the lease."""
    database_url = configured_database_url()
    first = PostgresRepository(database_url, pool_size=1)
    second = PostgresRepository(database_url, pool_size=1)
    request_id = str(uuid4())
    session_id = str(uuid4())
    first_owner = str(uuid4())
    second_owner = str(uuid4())
    try:
        assert first.claim_request(
            request_id=request_id,
            session_id=session_id,
            payload_hash="c" * 64,
            owner_id=first_owner,
            lease_seconds=1,
        ).acquired
        with first.execution_scope(request_id, session_id, first_owner):
            time.sleep(1.1)
            assert second.claim_request(
                request_id=request_id,
                session_id=session_id,
                payload_hash="c" * 64,
                owner_id=second_owner,
                lease_seconds=60,
            ).acquired
            with pytest.raises(RuntimeError, match="no longer owns"):
                first.create_session(
                    session_id=session_id,
                    thread_id=str(uuid4()),
                    challenge="Reject the stale owner.",
                    information=(),
                    constraints=(),
                    participants={},
                    composition={},
                )
        with pytest.raises(ValueError, match="not owned"):
            first.complete_request(request_id, first_owner)
        with pytest.raises(ValueError, match="not owned"):
            first.fail_request(request_id, first_owner, RuntimeError("stale"))
        second.complete_request(request_id, second_owner)
    finally:
        first.close()
        second.close()


def test_heartbeat_keeps_short_lease_owned() -> None:
    """Renew a short lease so another delivery cannot acquire it mid-run."""
    repository = PostgresRepository(configured_database_url(), pool_size=2)
    request_id = str(uuid4())
    session_id = str(uuid4())
    owner_id = str(uuid4())
    heartbeat = _LeaseHeartbeat(repository, request_id, owner_id, 1)
    try:
        assert repository.claim_request(
            request_id=request_id,
            session_id=session_id,
            payload_hash="d" * 64,
            owner_id=owner_id,
            lease_seconds=1,
        ).acquired
        heartbeat.start()
        time.sleep(1.4)
        competing = repository.claim_request(
            request_id=request_id,
            session_id=session_id,
            payload_hash="d" * 64,
            owner_id=str(uuid4()),
            lease_seconds=1,
        )
        heartbeat.stop()
        heartbeat.raise_if_failed()
        assert competing.acquired is False
        assert competing.owner_id == owner_id
        repository.complete_request(request_id, owner_id)
    finally:
        repository.close()


def test_complete_handler_record_executes_workflow_and_is_idempotent() -> None:
    """Run the handler record boundary through agents, checkpoints, and PostgreSQL."""
    repository = PostgresRepository(configured_database_url(), pool_size=4)
    request = SessionRequest(
        request_id=str(uuid4()),
        session_id=str(uuid4()),
        thread_id=str(uuid4()),
        tenant_id="tests",
        user_id="ministack",
        context_id="complete-handler",
        squad_id="technical-incident-triage",
        challenge="Validate the complete local Lambda workflow.",
        information=("The service is degraded.",),
        constraints=("Do not modify production during diagnosis.",),
        step_limit=25,
    )
    record = SQSRecord(messageId=str(uuid4()), body=request.model_dump_json())
    scripts = workflow_scripts()
    output_publisher = RecordingOutputPublisher()

    def model_factory(participant: ParticipantDefinition) -> ScriptedChatModel:
        """Create one participant-local deterministic model."""
        return ScriptedChatModel(
            messages=iter(scripts[participant.id]),
            disable_streaming=True,
        )

    try:
        with open_checkpointer(configured_database_url()) as checkpointer:
            _process_record(
                record,
                maximum_step_limit=25,
                lease_seconds=60,
                project_root=PROJECT_ROOT,
                repository=repository,
                checkpointer=checkpointer,
                model_factory=model_factory,
                output_publisher=output_publisher,
            )
            artifact_count = len(repository.list_artifacts(request.session_id))
            _process_record(
                record,
                maximum_step_limit=25,
                lease_seconds=60,
                project_root=PROJECT_ROOT,
                repository=repository,
                checkpointer=checkpointer,
                model_factory=model_factory,
                output_publisher=output_publisher,
            )

        assert repository.get_session(request.session_id).status in {
            "completed",
            "completed_with_divergence",
        }
        artifacts = repository.list_artifacts(request.session_id)
        assert len(artifacts) == artifact_count
        assert len(output_publisher.events) == 1
        assert output_publisher.events[0].session_id == request.session_id
        assert {artifact.type for artifact in artifacts} >= {
            "alternative",
            "assessment",
            "facilitator_movement",
            "selection_result",
        }
        with psycopg.connect(configured_database_url()) as connection:
            row = connection.execute(
                "SELECT status, attempt_count FROM execution_requests "
                "WHERE request_id = %s",
                (request.request_id,),
            ).fetchone()
        assert row == ("completed", 1)
    finally:
        repository.close()


def test_output_queue_failure_retries_outbox_without_rerunning_graph() -> None:
    """Resume terminal delivery from the outbox after an SQS publication failure."""
    repository = PostgresRepository(configured_database_url(), pool_size=4)
    request = SessionRequest(
        request_id=str(uuid4()),
        session_id=str(uuid4()),
        thread_id=str(uuid4()),
        tenant_id="tests",
        user_id="ministack",
        context_id="outbox-retry",
        squad_id="technical-incident-triage",
        challenge="Retry the terminal session output.",
        information=("The workflow itself must run once.",),
        constraints=("Reuse the durable outbox event.",),
        step_limit=25,
    )
    record = SQSRecord(messageId=str(uuid4()), body=request.model_dump_json())
    scripts = workflow_scripts(request.session_id)
    output_publisher = FailOnceOutputPublisher()

    def first_factory(participant: ParticipantDefinition) -> ScriptedChatModel:
        """Create models for the first complete graph execution."""
        return ScriptedChatModel(
            messages=iter(scripts[participant.id]),
            disable_streaming=True,
        )

    def retry_factory(participant: ParticipantDefinition) -> ScriptedChatModel:
        """Create empty models that fail if the terminal graph is rerun."""
        del participant
        return ScriptedChatModel(messages=iter(()), disable_streaming=True)

    try:
        with open_checkpointer(configured_database_url()) as checkpointer:
            with pytest.raises(RuntimeError, match="injected output queue failure"):
                _process_record(
                    record,
                    maximum_step_limit=25,
                    lease_seconds=60,
                    project_root=PROJECT_ROOT,
                    repository=repository,
                    checkpointer=checkpointer,
                    model_factory=first_factory,
                    output_publisher=output_publisher,
                )
            artifact_count = len(repository.list_artifacts(request.session_id))
            _process_record(
                record,
                maximum_step_limit=25,
                lease_seconds=60,
                project_root=PROJECT_ROOT,
                repository=repository,
                checkpointer=checkpointer,
                model_factory=retry_factory,
                output_publisher=output_publisher,
            )

        assert output_publisher.attempts == 2
        assert len(output_publisher.events) == 1
        assert len(repository.list_artifacts(request.session_id)) == artifact_count
        with psycopg.connect(configured_database_url()) as connection:
            request_row = connection.execute(
                "SELECT status, attempt_count FROM execution_requests "
                "WHERE request_id = %s",
                (request.request_id,),
            ).fetchone()
            outbox_row = connection.execute(
                "SELECT payload, published_at FROM session_output_outbox "
                "WHERE session_id = %s",
                (request.session_id,),
            ).fetchone()
        assert request_row == ("completed", 2)
        assert outbox_row is not None
        assert outbox_row[0]["event_id"] == output_publisher.events[0].event_id
        assert outbox_row[1] is not None
    finally:
        repository.close()


def test_public_batch_boundary_completes_valid_record_and_reports_invalid_record() -> (
    None
):
    """Return only the invalid identifier from a mixed public batch response."""
    repository = PostgresRepository(configured_database_url(), pool_size=4)
    request = SessionRequest(
        request_id=str(uuid4()),
        session_id=str(uuid4()),
        thread_id=str(uuid4()),
        tenant_id="tests",
        user_id="ministack",
        context_id="batch-boundary",
        squad_id="technical-incident-triage",
        challenge="Validate the explicit public batch boundary.",
        information=("The service is degraded.",),
        constraints=("Report failures per record.",),
        step_limit=25,
    )
    valid_id = str(uuid4())
    invalid_id = str(uuid4())
    envelope = SQSEvent(
        Records=(
            SQSRecord(messageId=valid_id, body=request.model_dump_json()),
            SQSRecord(messageId=invalid_id, body="not-json"),
        )
    )
    scripts = workflow_scripts(request.session_id)

    def model_factory(participant: ParticipantDefinition) -> ScriptedChatModel:
        """Create one isolated deterministic participant model.

        Args:
            participant: Participant requesting a model.

        Returns:
            Scripted model for that participant.
        """
        return ScriptedChatModel(
            messages=iter(scripts[participant.id]),
            disable_streaming=True,
        )

    try:
        with open_checkpointer(configured_database_url()) as checkpointer:
            response = process_event(
                envelope,
                maximum_step_limit=25,
                lease_seconds=60,
                project_root=PROJECT_ROOT,
                repository=repository,
                checkpointer=checkpointer,
                model_factory=model_factory,
                output_publisher=RecordingOutputPublisher(),
            )
        assert response == {
            "batchItemFailures": [{"itemIdentifier": invalid_id}],
        }
        assert repository.get_session(request.session_id).status == "completed"
    finally:
        repository.close()


def test_failed_handler_record_resumes_from_postgres_checkpoint() -> None:
    """Resume a released delivery from its persisted workflow checkpoint."""
    repository = PostgresRepository(configured_database_url(), pool_size=4)
    context_id = f"checkpoint-resume-{uuid4()}"
    request = SessionRequest(
        request_id=str(uuid4()),
        session_id=str(uuid4()),
        thread_id=str(uuid4()),
        tenant_id="tests",
        user_id="ministack",
        context_id=context_id,
        squad_id="technical-incident-triage",
        challenge="Resume a failed local Lambda workflow.",
        information=("The service is degraded.",),
        constraints=("Preserve all checkpointed work.",),
        step_limit=25,
    )
    record = SQSRecord(messageId=str(uuid4()), body=request.model_dump_json())
    memory_id = ""
    created_at = ""
    expires_at = ""
    origin: dict[str, object] = {}
    first_scripts = workflow_scripts()
    memory_configuration = load_configuration("crew_application")
    memory_configuration = replace(
        memory_configuration,
        rag=None,
        memory=replace(
            memory_configuration.memory,
            agent_bindings=[
                replace(binding, ttl_seconds=300.0)
                for binding in memory_configuration.memory.agent_bindings
            ],
        ),
    )

    def fail_after_memory(request_dump: ModelRequestDump) -> AIMessage:
        """Capture the confirmed write, then interrupt before phase completion."""
        nonlocal memory_id, created_at, expires_at, origin
        message = next(
            item
            for item in request_dump["messages"]
            if item["type"] == "tool" and item["tool_call_id"] == "replay-memory"
        )
        payload = json.loads(str(message["content"]))
        assert payload["effect"] == "created"
        memory_id = payload["memory_ids"][0]
        created_at = payload["records"][0]["created_at"]
        expires_at = payload["records"][0]["expires_at"]
        origin = payload["records"][0]["origin"]
        assert origin["source_session_id"] == request.session_id
        assert origin["author_id"] == "problem_discovery"
        assert (
            datetime.fromisoformat(expires_at) - datetime.fromisoformat(created_at)
        ) == timedelta(seconds=300)
        raise RuntimeError("injected failure after confirmed memory write")

    first_scripts["problem_discovery"] = [
        AIMessage(
            content="",
            tool_calls=[
                {
                    "name": "create_memory",
                    "args": {
                        "content": "Replay-safe Atlas experience",
                        "context": "checkpoint replay",
                    },
                    "id": "replay-memory",
                    "type": "tool_call",
                }
            ],
        ),
        fail_after_memory,
    ]

    def failing_factory(participant: ParticipantDefinition) -> ScriptedChatModel:
        """Fail one evaluation after the alternatives checkpoint exists."""
        return ScriptedChatModel(
            messages=iter(first_scripts[participant.id]),
            disable_streaming=True,
        )

    retry_scripts = workflow_scripts()
    retry_scripts["experiment_design"] = retry_scripts["experiment_design"][1:]
    output_publisher = RecordingOutputPublisher()
    retry_models: dict[str, ScriptedChatModel] = {}

    def retry_factory(participant: ParticipantDefinition) -> ScriptedChatModel:
        """Supply responses for only the checkpointed pending phases."""
        model = ScriptedChatModel(
            messages=iter(retry_scripts[participant.id]),
            disable_streaming=True,
        )
        retry_models[participant.id] = model
        return model

    try:
        with open_checkpointer(configured_database_url()) as checkpointer:
            with pytest.raises(
                RuntimeError,
                match=(
                    "Explicit failure while problem_discovery authored an alternative"
                ),
            ):
                _process_record(
                    record,
                    maximum_step_limit=25,
                    lease_seconds=60,
                    project_root=PROJECT_ROOT,
                    repository=repository,
                    checkpointer=checkpointer,
                    model_factory=failing_factory,
                    output_publisher=output_publisher,
                    memory_configuration=memory_configuration,
                )
            assert memory_id
        with open_checkpointer(configured_database_url()) as checkpointer:
            _process_record(
                record,
                maximum_step_limit=25,
                lease_seconds=60,
                project_root=PROJECT_ROOT,
                repository=repository,
                checkpointer=checkpointer,
                model_factory=retry_factory,
                output_publisher=output_publisher,
                memory_configuration=memory_configuration,
            )

        assert repository.get_session(request.session_id).status in {
            "completed",
            "completed_with_divergence",
        }
        artifacts = repository.list_artifacts(request.session_id)
        assert any(artifact.type == "failure" for artifact in artifacts)
        assert any(artifact.type == "selection_result" for artifact in artifacts)
        assert len(output_publisher.events) == 1
        with psycopg.connect(configured_database_url()) as connection:
            row = connection.execute(
                "SELECT status, attempt_count FROM execution_requests "
                "WHERE request_id = %s",
                (request.request_id,),
            ).fetchone()
        assert row == ("completed", 2)
        prefix = ".".join(
            (
                "crew",
                request.tenant_id,
                request.user_id,
                request.squad_id,
                "problem_discovery",
                request.context_id,
                "experiential",
            )
        )
        with psycopg.connect(configured_database_url()) as connection:
            memories = connection.execute(
                "SELECT key, value FROM store WHERE prefix = %s",
                (prefix,),
            ).fetchall()
        assert len(memories) == 1
        assert memories[0][0] == memory_id
        envelope = memories[0][1]
        assert envelope["content"]["created_at"] == created_at
        assert envelope["content"]["expires_at"] == expires_at
        assert envelope["content"]["source_session_id"] == origin["source_session_id"]
        assert envelope["origin"] == origin
        assert len(envelope["observed_origins"]) == 1
        assert envelope["observed_origins"][0]["source_session_id"] == request.session_id
        with psycopg.connect(configured_database_url()) as connection:
            assert connection.execute(
                "SELECT key FROM store_vectors WHERE prefix = %s", (prefix,)
            ).fetchall() == [(memory_id,)]
        assert any(
            message.get("tool_call_id") == "replay-memory"
            and json.loads(str(message["content"]))["memory_ids"] == [memory_id]
            for item in retry_models["problem_discovery"].received_requests
            for message in item["messages"] if message.get("type") == "tool"
        ), "Retry must receive the checkpointed tool result."
    finally:
        repository.close()


@pytest.mark.parametrize(
    ("action", "scores", "pending_author", "expected_session", "selection_status"),
    [
        ("review", None, None, "completed", "selected"),
        ("end", None, None, "inconclusive", None),
        (
            "advance",
            {
                "problem_discovery": {
                    "problem_discovery": 2,
                    "experiment_design": 2,
                },
                "experiment_design": {
                    "problem_discovery": 2,
                    "experiment_design": 0,
                },
            },
            None,
            "completed_with_divergence",
            "tie",
        ),
        ("advance", None, "experiment_design", "inconclusive", "blocked"),
    ],
)
def test_lambda_runtime_preserves_supported_workflow_routes(
    action: str,
    scores: dict[str, dict[str, int]] | None,
    pending_author: str | None,
    expected_session: str,
    selection_status: str | None,
) -> None:
    """Preserve review, early end, tie, and blocked semantics in Lambda.

    Args:
        action: Facilitator route selected by the scenario.
        scores: Optional assessment scores producing a tie.
        pending_author: Optional author producing a blocked matrix.
        expected_session: Expected terminal business status.
        selection_status: Expected selection status, or no selection for end.
    """
    repository = PostgresRepository(configured_database_url(), pool_size=4)
    request = SessionRequest(
        request_id=str(uuid4()),
        session_id=str(uuid4()),
        thread_id=str(uuid4()),
        tenant_id="tests",
        user_id="ministack",
        context_id="workflow-routes",
        squad_id="technical-incident-triage",
        challenge=f"Validate the {action} Lambda route.",
        information=("The service is degraded.",),
        constraints=("Preserve workflow semantics.",),
        step_limit=25,
    )
    record = SQSRecord(messageId=str(uuid4()), body=request.model_dump_json())
    scripts = workflow_scripts(
        request.session_id,
        action=action,
        initial_scores=scores,
        initial_pending_author=pending_author,
    )

    def model_factory(participant: ParticipantDefinition) -> ScriptedChatModel:
        """Create one isolated deterministic participant model."""
        return ScriptedChatModel(
            messages=iter(scripts[participant.id]),
            disable_streaming=True,
        )

    try:
        with open_checkpointer(configured_database_url()) as checkpointer:
            _process_record(
                record,
                maximum_step_limit=25,
                lease_seconds=60,
                project_root=PROJECT_ROOT,
                repository=repository,
                checkpointer=checkpointer,
                model_factory=model_factory,
                output_publisher=RecordingOutputPublisher(),
            )
        session = repository.get_session(request.session_id)
        artifacts = repository.list_artifacts(request.session_id)
        assert session.status == expected_session
        if selection_status is None:
            assert not any(item.type == "selection_result" for item in artifacts)
            assert "chose end" in (session.result or "")
        else:
            selection = next(
                item for item in artifacts if item.type == "selection_result"
            )
            assert selection.data["status"] == selection_status
        if action == "review":
            alternatives = [item for item in artifacts if item.type == "alternative"]
            authored_versions = {
                (item.author_id, item.data["version"]) for item in alternatives
            }
            assert authored_versions == {
                ("problem_discovery", 1),
                ("experiment_design", 1),
                ("experiment_design", 2),
            }
            final = [
                item
                for item in artifacts
                if item.type == "assessment" and item.data["round"] == "final"
            ]
            assert len(final) == len(SPECIALIST_IDS) ** 2
    finally:
        repository.close()

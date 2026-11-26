"""Deterministic tests for queue and runtime boundary contracts."""

import json
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError

from domain.events import SessionOutputEvent, SessionRequest, SQSEvent
from infrastructure.configuration import PostgresConfiguration
from infrastructure.output_queue import SQSOutputPublisher
from services.repository_factory import create_repository


class RecordingSQSClient:
    """Record output queue calls through the boto3-compatible boundary."""

    def __init__(self) -> None:
        """Create an empty call history."""
        self.calls: list[tuple[str, str]] = []

    def send_message(self, *, QueueUrl: str, MessageBody: str) -> object:
        """Record one SQS message.

        Args:
            QueueUrl: Destination queue URL.
            MessageBody: Serialized event body.

        Returns:
            Empty response object.
        """
        self.calls.append((QueueUrl, MessageBody))
        return {}


def test_session_request_hash_is_stable_and_rejects_extra_fields() -> None:
    """Hash equivalent requests identically and reject undeclared input."""
    message = SessionRequest(
        request_id=str(uuid4()), session_id=str(uuid4()), thread_id=str(uuid4()),
        squad_id="technical-incident-triage",
        challenge="Diagnose the incident",
        information=["Alert started at 10:00"],
        constraints=["No production writes"],
        step_limit=25,
        tenant_id="tenant-a",
        user_id="user-a",
        context_id="incident-a",
    ).model_dump(mode="json")
    request = SessionRequest.model_validate(message)

    assert (
        request.payload_hash()
        == SessionRequest.model_validate_json(json.dumps(message)).payload_hash()
    )
    with pytest.raises(ValidationError, match="extra_forbidden"):
        SessionRequest.model_validate({**message, "unexpected": True})


def test_sqs_event_decodes_body_and_enforces_maximum_step_limit() -> None:
    """Decode the SQS body only through the strict request contract."""
    message = SessionRequest(
        request_id=str(uuid4()), session_id=str(uuid4()), thread_id=str(uuid4()),
        squad_id="technical-incident-triage",
        challenge="Diagnose the incident",
        information=[],
        constraints=[],
        step_limit=25,
        tenant_id="tenant-a",
        user_id="user-a",
        context_id="incident-a",
    ).model_dump(mode="json")
    event = SQSEvent.model_validate(
        {"Records": [{"messageId": "message-1", "body": json.dumps(message)}]}
    )

    assert event.Records[0].request(maximum_step_limit=25).step_limit == 25
    with pytest.raises(ValueError, match="exceeds 24"):
        event.Records[0].request(maximum_step_limit=24)


def test_sqs_request_preserves_canonical_distinct_identifiers() -> None:
    """Retain each producer identity through the real SQS decoding boundary."""
    message = SessionRequest(
        request_id=str(uuid4()), session_id=str(uuid4()), thread_id=str(uuid4()),
        squad_id="technical-incident-triage",
        challenge="Diagnose the incident",
        information=[],
        constraints=[],
        step_limit=25,
        tenant_id="tenant-a",
        user_id="user-a",
        context_id="incident-a",
    ).model_dump(mode="json")
    event = SQSEvent.model_validate({
        "Records": [{"messageId": "message-1", "body": json.dumps(message)}],
    })
    decoded = event.Records[0].request(maximum_step_limit=25)
    assert decoded.model_dump(mode="json") == message
    identifiers = {
        message["request_id"],
        message["session_id"],
        message["thread_id"],
    }

    assert len(identifiers) == 3
    assert all(str(UUID(identifier)) == identifier for identifier in identifiers)


def test_repository_factory_rejects_undeclared_backend() -> None:
    """Reject persistence modes without a concrete implementation."""
    with pytest.raises(ValueError, match="Unsupported repository backend"):
        create_repository(
            PostgresConfiguration(url="postgresql://unused", backend="rest")
        )


def test_session_output_event_is_published_as_canonical_json() -> None:
    """Send one strict session-level output event through the SQS boundary."""
    event = SessionOutputEvent(
        event_id="event-1",
        event_type="session.completed",
        request_id="request-1",
        session_id="session-1",
        thread_id="thread-1",
        squad_id="squad-1",
        session_status="completed",
        selection_status="selected",
        result="Selected alternative alt-1.",
        artifact_ids=("artifact-1", "artifact-2"),
        completed_at="2026-09-23T12:00:00+00:00",
    )
    client = RecordingSQSClient()

    SQSOutputPublisher(client, "https://sqs.local/results").publish(event)

    assert client.calls == [
        ("https://sqs.local/results", event.model_dump_json()),
    ]
    with pytest.raises(ValidationError, match="literal_error"):
        SessionOutputEvent.model_validate(
            {**event.model_dump(), "event_type": "artifact.completed"}
        )

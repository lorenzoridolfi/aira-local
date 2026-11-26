"""Application-boundary parity tests for SQS and PostgreSQL execution."""

import os
from pathlib import Path
from uuid import uuid4

import pytest
from dotenv import load_dotenv
from fakes import RecordingOutputPublisher, ScriptedChatModel

from domain.events import SessionRequest, SQSRecord
from domain.models import ParticipantDefinition
from infrastructure.postgres_checkpoints import open_checkpointer
from infrastructure.postgres_repository import PostgresRepository
from services.lambda_handler import _process_record
from services.outputs import current_stage, export_session_markdown, selection_status

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env")
pytestmark = pytest.mark.integration


def _database_url() -> str:
    """Return the required MiniStack PostgreSQL connection string."""
    value = os.environ.get("CREW_DATABASE_URL", "").strip()
    if not value:
        raise RuntimeError("Application integration requires CREW_DATABASE_URL.")
    return value


def _request(*, squad_id: str = "technical-incident-triage") -> SessionRequest:
    """Create one unique valid queue request."""
    return SessionRequest(
        schema_version=1,
        request_id=str(uuid4()),
        session_id=str(uuid4()),
        thread_id=str(uuid4()),
        squad_id=squad_id,
        challenge="Validate the Lambda application boundary.",
        information=("The service is degraded.",),
        constraints=("Do not change production.",),
        step_limit=25,
    )


def test_model_construction_failure_is_persisted_without_output_event() -> None:
    """Persist a failed session when explicit model construction fails."""
    request = _request()
    repository = PostgresRepository(_database_url())
    publisher = RecordingOutputPublisher()

    def fail_model(participant: ParticipantDefinition) -> ScriptedChatModel:
        """Fail before any participant agent can be compiled."""
        raise OSError(f"Cannot construct model for {participant.id}.")

    try:
        with (
            open_checkpointer(_database_url()) as checkpointer,
            pytest.raises(OSError, match="Cannot construct model"),
        ):
            _process_record(
                    SQSRecord(
                        messageId=str(uuid4()),
                        body=request.model_dump_json(),
                    ),
                    maximum_step_limit=25,
                    lease_seconds=60,
                    project_root=PROJECT_ROOT,
                    repository=repository,
                    checkpointer=checkpointer,
                    model_factory=fail_model,
                    output_publisher=publisher,
                )
        session = repository.get_session(request.session_id)
        artifacts = repository.list_artifacts(request.session_id)
        failure = next(item for item in artifacts if item.type == "failure")
        assert session.status == "failed"
        assert failure.data["stage"] == "execution"
        assert "Cannot construct model" in failure.data["message"]
        assert publisher.events == []
    finally:
        repository.close()


def test_invalid_squad_does_not_change_an_existing_session() -> None:
    """Fail catalog loading without reconciling unrelated persisted sessions."""
    repository = PostgresRepository(_database_url())
    existing_request = str(uuid4())
    existing_session = str(uuid4())
    owner_id = str(uuid4())
    repository.claim_request(
        request_id=existing_request,
        session_id=existing_session,
        payload_hash="b" * 64,
        owner_id=owner_id,
        lease_seconds=60,
    )
    with repository.execution_scope(existing_request, existing_session, owner_id):
        repository.create_session(
            session_id=existing_session,
            thread_id=str(uuid4()),
            challenge="Existing challenge",
            information=(),
            constraints=(),
            participants={},
            composition={},
        )
        repository.update_status(existing_session, "running")
        repository.update_status(
            existing_session,
            "completed",
            result="Existing result",
        )
    request = _request(squad_id="missing-squad")
    try:
        with (
            open_checkpointer(_database_url()) as checkpointer,
            pytest.raises(FileNotFoundError),
        ):
            _process_record(
                    SQSRecord(
                        messageId=str(uuid4()),
                        body=request.model_dump_json(),
                    ),
                    maximum_step_limit=25,
                    lease_seconds=60,
                    project_root=PROJECT_ROOT,
                    repository=repository,
                    checkpointer=checkpointer,
                    model_factory=lambda participant: ScriptedChatModel(
                        messages=iter(()), disable_streaming=True
                    ),
                    output_publisher=RecordingOutputPublisher(),
                )
        existing = repository.get_session(existing_session)
        assert existing.status == "completed"
        assert existing.result == "Existing result"
        with pytest.raises(KeyError):
            repository.get_session(request.session_id)
    finally:
        repository.close()


def test_persisted_business_view_replaces_cli_show_and_export() -> None:
    """Derive status and Markdown from PostgreSQL without invoking a model."""
    repository = PostgresRepository(_database_url())
    request_id = str(uuid4())
    session_id = str(uuid4())
    owner_id = str(uuid4())
    repository.claim_request(
        request_id=request_id,
        session_id=session_id,
        payload_hash="c" * 64,
        owner_id=owner_id,
        lease_seconds=60,
    )
    try:
        with repository.execution_scope(request_id, session_id, owner_id):
            repository.create_session(
                session_id=session_id,
                thread_id=str(uuid4()),
                challenge="Challenge",
                information=("Fact",),
                constraints=("Constraint",),
                participants={"id": "participants", "version": "1"},
                composition={"squad": {"id": "squad", "version": "1"}},
            )
            repository.update_status(session_id, "running")
            repository.record_artifact(
                artifact_id=str(uuid4()),
                session_id=session_id,
                type="selection_result",
                author_id=None,
                data={"status": "selected"},
            )
            repository.update_status(session_id, "completed", result="Selected")
        session = repository.get_session(session_id)
        artifacts = repository.list_artifacts(session_id)
        markdown = export_session_markdown(repository, session_id)
        assert current_stage(session.status, artifacts) == "completed"
        assert selection_status(session.status, artifacts) == "selected"
        assert "# Session" in markdown
        assert '"id": "participants"' in markdown
        assert "selection_result" in markdown
        assert "Selected" in markdown
    finally:
        repository.close()

"""PostgreSQL adaptations of the original business repository contract tests."""

from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

import psycopg
import pytest
from service_support import database_url as _database_url

from infrastructure.postgres_repository import PostgresRepository

ROOT = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.integration



@contextmanager
def _owned_repository(
    *,
    session_id: str | None = None,
    create_session: bool = True,
) -> Iterator[tuple[PostgresRepository, str, str, str]]:
    """Yield a repository inside one active request lease.

    Args:
        session_id: Optional session identity.
        create_session: Whether to create the default session.

    Yields:
        Repository, request ID, session ID, and owner ID.
    """
    repository = PostgresRepository(_database_url())
    request_id = str(uuid4())
    resolved_session_id = session_id or str(uuid4())
    owner_id = str(uuid4())
    claim = repository.claim_request(
        request_id=request_id,
        session_id=resolved_session_id,
        payload_hash="a" * 64,
        owner_id=owner_id,
        lease_seconds=60,
    )
    assert claim.acquired
    try:
        with repository.execution_scope(
            request_id,
            resolved_session_id,
            owner_id,
        ):
            if create_session:
                repository.create_session(
                    session_id=resolved_session_id,
                    thread_id=str(uuid4()),
                    challenge="Challenge",
                    information=(),
                    constraints=(),
                    participants={},
                    composition={},
                )
            yield repository, request_id, resolved_session_id, owner_id
    finally:
        repository.close()


def test_artifact_write_is_idempotent_but_rejects_changed_content() -> None:
    """Accept identical replay and reject changed content under one ID."""
    with _owned_repository() as (repository, _, session_id, _):
        artifact_id = str(uuid4())
        values = {
            "artifact_id": artifact_id,
            "session_id": session_id,
            "type": "contribution",
            "author_id": "problem_discovery",
            "data": {"content": "First"},
        }
        repository.record_artifact(**values)
        repository.record_artifact(**values)
        assert len(repository.list_artifacts(session_id)) == 1
        with pytest.raises(ValueError, match="different content"):
            repository.record_artifact(**{**values, "data": {"content": "Second"}})


def test_terminal_session_status_cannot_be_reversed() -> None:
    """Reject transition from a terminal session back to running."""
    with _owned_repository() as (repository, _, session_id, _):
        repository.update_status(session_id, "running")
        repository.update_status(session_id, "completed", result="Result")
        with pytest.raises(ValueError, match="completed -> running"):
            repository.update_status(session_id, "running")
        assert repository.get_session(session_id).status == "completed"


def test_failure_record_and_status_update_are_atomic() -> None:
    """Roll back the failure artifact when its status update is rejected."""
    with _owned_repository() as (repository, _, session_id, _):
        suffix = uuid4().hex
        function_name = f"reject_failed_{suffix}"
        trigger_name = f"reject_failed_trigger_{suffix}"
        with psycopg.connect(_database_url()) as connection, connection.transaction():
            connection.execute(
                f"""
                CREATE FUNCTION {function_name}() RETURNS trigger AS $$
                BEGIN
                    IF NEW.status = 'failed' THEN
                        RAISE EXCEPTION 'blocked failure status';
                    END IF;
                    RETURN NEW;
                END;
                $$ LANGUAGE plpgsql
                """
            )
            connection.execute(
                f"""
                CREATE TRIGGER {trigger_name}
                BEFORE UPDATE OF status ON sessions
                FOR EACH ROW EXECUTE FUNCTION {function_name}()
                """
            )
        try:
            with pytest.raises(psycopg.Error, match="blocked failure status"):
                repository.record_failure(
                    session_id=session_id,
                    stage="test",
                    error=RuntimeError("failure"),
                )
            assert repository.get_session(session_id).status == "created"
            assert repository.list_artifacts(session_id) == []
        finally:
            with (
                psycopg.connect(_database_url()) as connection,
                connection.transaction(),
            ):
                connection.execute(f"DROP TRIGGER {trigger_name} ON sessions")
                connection.execute(f"DROP FUNCTION {function_name}()")


@pytest.mark.parametrize("field", ["session_id", "thread_id", "challenge"])
def test_session_requires_non_empty_identity_and_challenge(field: str) -> None:
    """Reject blank identities and challenges before persistence."""
    session_id = str(uuid4())
    with _owned_repository(session_id=session_id, create_session=False) as values:
        repository, _, _, _ = values
        inputs = {
            "session_id": session_id,
            "thread_id": str(uuid4()),
            "challenge": "Challenge",
        }
        inputs[field] = " "
        with pytest.raises(ValueError, match="required"):
            repository.create_session(
                **inputs,
                information=(),
                constraints=(),
                participants={},
                composition={},
            )


@pytest.mark.parametrize("duplicate", ["session", "thread"])
def test_session_identity_collisions_fail(duplicate: str) -> None:
    """Reject duplicate session and checkpoint-thread identities."""
    first_session = str(uuid4())
    thread_id = str(uuid4())
    with _owned_repository(session_id=first_session, create_session=False) as values:
        repository, _, _, _ = values
        repository.create_session(
            session_id=first_session,
            thread_id=thread_id,
            challenge="Challenge",
            information=(),
            constraints=(),
            participants={},
            composition={},
        )
        if duplicate == "session":
            with pytest.raises(ValueError, match="different content"):
                repository.create_session(
                    session_id=first_session,
                    thread_id=str(uuid4()),
                    challenge="Challenge",
                    information=(),
                    constraints=(),
                    participants={},
                    composition={},
                )
        else:
            second_session = str(uuid4())
            second_request = str(uuid4())
            second_owner = str(uuid4())
            second_repository = PostgresRepository(_database_url())
            try:
                second_repository.claim_request(
                    request_id=second_request,
                    session_id=second_session,
                    payload_hash="b" * 64,
                    owner_id=second_owner,
                    lease_seconds=60,
                )
                with (
                    second_repository.execution_scope(
                        second_request, second_session, second_owner
                    ),
                    pytest.raises(psycopg.errors.UniqueViolation),
                ):
                    second_repository.create_session(
                        session_id=second_session,
                        thread_id=thread_id,
                        challenge="Challenge",
                        information=(),
                        constraints=(),
                        participants={},
                        composition={},
                    )
            finally:
                second_repository.close()


def test_repository_rejects_missing_session_and_mismatched_thread() -> None:
    """Fail for missing sessions and incorrect checkpoint threads."""
    repository = PostgresRepository(_database_url())
    try:
        with pytest.raises(KeyError, match="does not exist"):
            repository.get_session(str(uuid4()))
    finally:
        repository.close()
    with (
        _owned_repository() as (repository, _, session_id, _),
        pytest.raises(ValueError, match="does not belong"),
    ):
        repository.validate_thread(session_id, "wrong-thread")


@pytest.mark.parametrize(
    "terminal_status",
    ["completed", "completed_with_divergence", "inconclusive", "interrupted", "failed"],
)
def test_repository_accepts_each_declared_terminal_transition(
    terminal_status: str,
) -> None:
    """Persist every declared running-to-terminal workflow outcome."""
    with _owned_repository() as (repository, _, session_id, _):
        repository.update_status(session_id, "running")
        if terminal_status == "failed":
            repository.record_failure(
                session_id=session_id,
                stage="test",
                error=RuntimeError("failure"),
            )
        else:
            repository.update_status(session_id, terminal_status, result="Result")
        assert repository.get_session(session_id).status == terminal_status


def test_completed_session_records_late_failure_without_changing_outcome() -> None:
    """Preserve terminal outcome while recording a later technical failure."""
    with _owned_repository() as (repository, _, session_id, _):
        repository.update_status(session_id, "running")
        repository.update_status(session_id, "completed", result="Result")
        repository.record_failure(
            session_id=session_id,
            stage="late",
            error=RuntimeError("late"),
        )
        assert repository.get_session(session_id).status == "completed"
        failures = [
            artifact
            for artifact in repository.list_artifacts(session_id)
            if artifact.type == "failure"
        ]
        assert failures[0].data["stage"] == "late"
        assert failures[0].data["message"] == ("Failure in late: RuntimeError: late")


def test_business_mutations_require_the_owned_execution_scope() -> None:
    """Reject writes without an active request lease scope."""
    repository = PostgresRepository(_database_url())
    try:
        with pytest.raises(RuntimeError, match="require an execution scope"):
            repository.create_session(
                session_id=str(uuid4()),
                thread_id=str(uuid4()),
                challenge="Challenge",
                information=(),
                constraints=(),
                participants={},
                composition={},
            )
    finally:
        repository.close()


def test_session_rejects_a_second_request_identity() -> None:
    """Bind one logical request identity to each private session."""
    repository = PostgresRepository(_database_url())
    session_id = str(uuid4())
    try:
        first = repository.claim_request(
            request_id=str(uuid4()),
            session_id=session_id,
            payload_hash="a" * 64,
            owner_id=str(uuid4()),
            lease_seconds=60,
        )
        assert first.acquired
        with pytest.raises(ValueError, match="already belongs to request"):
            repository.claim_request(
                request_id=str(uuid4()),
                session_id=session_id,
                payload_hash="b" * 64,
                owner_id=str(uuid4()),
                lease_seconds=60,
            )
    finally:
        repository.close()


def test_execution_scope_excludes_another_repository_for_the_same_session() -> None:
    """Hold the session lock across repository instances for the full execution."""
    first = PostgresRepository(_database_url())
    second = PostgresRepository(_database_url())
    request_id, session_id, owner_id = str(uuid4()), str(uuid4()), str(uuid4())
    try:
        claim = first.claim_request(
            request_id=request_id,
            session_id=session_id,
            payload_hash="a" * 64,
            owner_id=owner_id,
            lease_seconds=60,
        )
        assert claim.acquired
        with first.execution_scope(request_id, session_id, owner_id):
            with pytest.raises(RuntimeError, match="active executor"):
                with second.execution_scope(request_id, session_id, owner_id):
                    pytest.fail("Concurrent execution unexpectedly entered the scope.")
            with pytest.raises(RuntimeError, match="already has an active"):
                with first.execution_scope(request_id, session_id, owner_id):
                    pytest.fail("Nested execution unexpectedly entered the scope.")
    finally:
        first.close()
        second.close()


def test_execution_scope_rejects_a_stale_lease_before_business_work() -> None:
    """Release the acquired session lock when the supplied lease is not active."""
    repository = PostgresRepository(_database_url(), pool_size=1)
    request_id, session_id, owner_id = str(uuid4()), str(uuid4()), str(uuid4())
    try:
        assert repository.claim_request(
            request_id=request_id,
            session_id=session_id,
            payload_hash="a" * 64,
            owner_id=owner_id,
            lease_seconds=60,
        ).acquired
        with pytest.raises(RuntimeError, match="does not own an active"):
            with repository.execution_scope(request_id, session_id, str(uuid4())):
                pytest.fail("A stale owner unexpectedly entered the execution scope.")
        with repository.execution_scope(request_id, session_id, owner_id):
            pass
    finally:
        repository.close()


def test_artifacts_preserve_insertion_order() -> None:
    """Return immutable artifacts in persisted insertion order."""
    with _owned_repository() as (repository, _, session_id, _):
        artifact_ids = [f"{uuid4()}-{label}" for label in ("third", "first", "second")]
        for artifact_id in artifact_ids:
            repository.record_artifact(
                artifact_id=artifact_id,
                session_id=session_id,
                type="artifact",
                author_id=None,
                data={"id": artifact_id},
            )
        assert [
            item.id for item in repository.list_artifacts(session_id)
        ] == artifact_ids


def test_active_execution_cannot_mutate_another_active_session() -> None:
    """Fence each active request to its own session and owner."""
    first = PostgresRepository(_database_url())
    second = PostgresRepository(_database_url())
    first_request, second_request = str(uuid4()), str(uuid4())
    first_session, second_session = str(uuid4()), str(uuid4())
    first_owner, second_owner = str(uuid4()), str(uuid4())
    first.claim_request(
        request_id=first_request,
        session_id=first_session,
        payload_hash="a" * 64,
        owner_id=first_owner,
        lease_seconds=60,
    )
    second.claim_request(
        request_id=second_request,
        session_id=second_session,
        payload_hash="b" * 64,
        owner_id=second_owner,
        lease_seconds=60,
    )
    try:
        with first.execution_scope(first_request, first_session, first_owner):
            first.create_session(
                session_id=first_session,
                thread_id=str(uuid4()),
                challenge="First",
                information=(),
                constraints=(),
                participants={},
                composition={},
            )
            with pytest.raises(ValueError, match="outside request"):
                first.update_status(second_session, "running")
        with second.execution_scope(second_request, second_session, second_owner):
            second.create_session(
                session_id=second_session,
                thread_id=str(uuid4()),
                challenge="Second",
                information=(),
                constraints=(),
                participants={},
                composition={},
            )
            second.update_status(second_session, "running")
        assert first.get_session(first_session).status == "created"
        assert second.get_session(second_session).status == "running"
    finally:
        first.close()
        second.close()

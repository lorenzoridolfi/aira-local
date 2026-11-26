"""PostgreSQL implementation of Crew business persistence."""

import hashlib
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from psycopg import connect
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool
from pydantic import BaseModel

from domain.events import (
    ExecutionClaim,
    SessionOutputDelivery,
    SessionOutputEvent,
)
from domain.models import Artifact, JSONObject, Session, SessionStatus

ALLOWED_STATUS_PREDECESSORS: dict[SessionStatus, tuple[SessionStatus, ...]] = {
    "created": (),
    "running": ("created",),
    "completed": ("running",),
    "completed_with_divergence": ("running",),
    "inconclusive": ("running",),
    "interrupted": ("created", "running"),
    "failed": ("created", "running"),
}


class PostgresRepository:
    """Persist Crew business records through a bounded PostgreSQL pool."""

    path = "postgresql"

    def __init__(self, connection_info: str, *, pool_size: int = 4) -> None:
        """Create a reusable pool without creating or migrating schemas.

        Args:
            connection_info: PostgreSQL connection URL.
            pool_size: Maximum pooled connections.

        Raises:
            ValueError: If connection information or pool size is invalid.
        """
        if not connection_info.strip():
            raise ValueError("PostgreSQL connection information is required.")
        if pool_size < 1:
            raise ValueError("PostgreSQL pool size must be positive.")
        self._connection_info = connection_info
        self.pool = ConnectionPool(
            connection_info,
            min_size=1,
            max_size=pool_size,
            open=True,
            kwargs={"row_factory": dict_row},
        )
        self._execution: tuple[str, str, str] | None = None

    def close(self) -> None:
        """Close all pooled PostgreSQL connections."""
        self.pool.close()

    def create_session(
        self,
        *,
        session_id: str,
        thread_id: str,
        challenge: str,
        information: tuple[str, ...],
        constraints: tuple[str, ...],
        participants: JSONObject,
        composition: JSONObject,
    ) -> Session:
        """Create a session or accept an identical repeated request.

        Args:
            session_id: Stable session identifier.
            thread_id: LangGraph checkpoint thread identifier.
            challenge: Runtime challenge text.
            information: Runtime factual context.
            constraints: Runtime constraints.
            participants: Immutable participant snapshot.
            composition: Immutable squad composition snapshot.

        Returns:
            Persisted session.

        Raises:
            ValueError: If required values are blank or persisted content differs.
            RuntimeError: If the active execution does not own the session lease.
        """
        if not session_id.strip() or not thread_id.strip() or not challenge.strip():
            raise ValueError("Session, thread, and challenge are required.")
        now = datetime.now(UTC)
        values = {
            "id": session_id,
            "thread_id": thread_id,
            "challenge": challenge,
            "information": list(information),
            "constraints": list(constraints),
            "participants": participants,
            "composition": composition,
        }
        with self.pool.connection() as connection, connection.transaction():
            self._assert_active_execution(connection, session_id)
            row = connection.execute(
                "SELECT * FROM sessions WHERE id = %s FOR UPDATE", (session_id,)
            ).fetchone()
            if row is None:
                connection.execute(
                    """
                    INSERT INTO sessions (
                        id, thread_id, challenge, information, constraints,
                        participants, composition, status, result,
                        created_at, updated_at
                    ) VALUES (
                        %(id)s, %(thread_id)s, %(challenge)s,
                        %(information)s, %(constraints)s, %(participants)s,
                        %(composition)s, 'created', NULL, %(now)s, %(now)s
                    )
                    """,
                    {
                        **values,
                        "information": Jsonb(values["information"]),
                        "constraints": Jsonb(values["constraints"]),
                        "participants": Jsonb(participants),
                        "composition": Jsonb(composition),
                        "now": now,
                    },
                )
            else:
                received = {
                    key: row[key]
                    for key in (
                        "id",
                        "thread_id",
                        "challenge",
                        "information",
                        "constraints",
                        "participants",
                        "composition",
                    )
                }
                if received != values:
                    raise ValueError(
                        f"Session {session_id} already exists with different content."
                    )
        return self.get_session(session_id)

    def get_session(self, session_id: str) -> Session:
        """Return one persisted session.

        Args:
            session_id: Session identifier.

        Returns:
            Persisted session record.

        Raises:
            KeyError: If the session does not exist.
        """
        with self.pool.connection() as connection:
            row = connection.execute(
                "SELECT * FROM sessions WHERE id = %s", (session_id,)
            ).fetchone()
        if row is None:
            raise KeyError(f"Session does not exist: {session_id}")
        return Session(
            id=row["id"],
            thread_id=row["thread_id"],
            challenge=row["challenge"],
            information=tuple(row["information"]),
            constraints=tuple(row["constraints"]),
            participants=row["participants"],
            composition=row["composition"],
            status=row["status"],
            result=row["result"],
            created_at=row["created_at"].isoformat(),
            updated_at=row["updated_at"].isoformat(),
        )

    def validate_thread(self, session_id: str, thread_id: str) -> None:
        """Fail when a graph thread does not belong to its session.

        Args:
            session_id: Session identifier.
            thread_id: Expected checkpoint thread identifier.

        Raises:
            KeyError: If the session does not exist.
            ValueError: If the persisted thread differs.
        """
        if self.get_session(session_id).thread_id != thread_id:
            raise ValueError(
                f"Thread {thread_id} does not belong to session {session_id}."
            )

    def update_status(
        self,
        session_id: str,
        status: SessionStatus,
        *,
        result: str | None = None,
    ) -> None:
        """Apply one conditional status transition.

        Args:
            session_id: Session identifier.
            status: Requested target status.
            result: Optional rendered result summary.

        Raises:
            KeyError: If the session does not exist.
            ValueError: If the status transition is invalid.
            RuntimeError: If the execution lease is no longer active.
        """
        predecessors = ALLOWED_STATUS_PREDECESSORS[status]
        if not predecessors:
            raise ValueError(f"No session may transition to {status}.")
        with self.pool.connection() as connection, connection.transaction():
            self._assert_active_execution(connection, session_id)
            cursor = connection.execute(
                """
                UPDATE sessions
                SET status = %s, result = COALESCE(%s, result), updated_at = %s
                WHERE id = %s AND status = ANY(%s)
                """,
                (status, result, datetime.now(UTC), session_id, list(predecessors)),
            )
            if cursor.rowcount == 1:
                return
            row = connection.execute(
                "SELECT status FROM sessions WHERE id = %s", (session_id,)
            ).fetchone()
        if row is None:
            raise KeyError(f"Session does not exist: {session_id}")
        raise ValueError(
            f"Invalid session status transition: {row['status']} -> {status}."
        )

    def prepare_retry(self, session_id: str, *, started: bool) -> None:
        """Restore a failed session before retrying its persisted graph state.

        Args:
            session_id: Failed session identifier.
            started: Whether the checkpoint has entered graph execution.

        Raises:
            KeyError: If the session does not exist.
            ValueError: If its state cannot be restored consistently.
            RuntimeError: If the execution lease is no longer active.
        """
        target_status: SessionStatus = "running" if started else "created"
        with self.pool.connection() as connection, connection.transaction():
            self._assert_active_execution(connection, session_id)
            cursor = connection.execute(
                """
                UPDATE sessions SET status = %s, updated_at = %s
                WHERE id = %s AND status = 'failed'
                """,
                (target_status, datetime.now(UTC), session_id),
            )
            if cursor.rowcount == 1:
                return
            row = connection.execute(
                "SELECT status FROM sessions WHERE id = %s", (session_id,)
            ).fetchone()
        if row is None:
            raise KeyError(f"Session does not exist: {session_id}")
        if row["status"] != target_status:
            raise ValueError(
                f"Session {session_id} cannot be prepared from {row['status']}."
            )

    def record_artifact(
        self,
        *,
        artifact_id: str,
        session_id: str,
        type: str,
        author_id: str | None,
        data: BaseModel | JSONObject,
    ) -> None:
        """Insert one immutable artifact or accept an identical write.

        Args:
            artifact_id: Stable artifact identifier.
            session_id: Owning session identifier.
            type: Artifact discriminator.
            author_id: Optional participant author.
            data: Validated artifact payload.

        Raises:
            ValueError: If an existing artifact has different content.
            RuntimeError: If the execution lease is no longer active.
        """
        content = data.model_dump(mode="json") if isinstance(data, BaseModel) else data
        expected = {
            "session_id": session_id,
            "type": type,
            "author_id": author_id,
            "data": content,
        }
        with self.pool.connection() as connection, connection.transaction():
            self._assert_active_execution(connection, session_id)
            row = connection.execute(
                """
                SELECT session_id, type, author_id, data
                FROM artifacts WHERE id = %s FOR UPDATE
                """,
                (artifact_id,),
            ).fetchone()
            if row is not None:
                if dict(row) == expected:
                    return
                raise ValueError(
                    f"Artifact {artifact_id} already exists with different content."
                )
            connection.execute(
                """
                INSERT INTO artifacts (
                    id, session_id, type, author_id, data, created_at
                ) VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (
                    artifact_id,
                    session_id,
                    type,
                    author_id,
                    Jsonb(content),
                    datetime.now(UTC),
                ),
            )

    def record_failure(
        self,
        *,
        session_id: str,
        stage: str,
        error: BaseException,
        participant_id: str | None = None,
        invocation_id: str | None = None,
    ) -> None:
        """Persist a technical failure and fail an active session.

        Args:
            session_id: Owning session identifier.
            stage: Execution stage that failed.
            error: Primary failure.
            participant_id: Optional participant correlation.
            invocation_id: Optional invocation correlation.

        Raises:
            KeyError: If the session does not exist.
            RuntimeError: If the execution lease is no longer active.
        """
        data: JSONObject = {
            "stage": stage,
            "participant_id": participant_id,
            "invocation_id": invocation_id,
            "category": type(error).__name__,
            "message": f"Failure in {stage}: {type(error).__name__}: {error}",
        }
        now = datetime.now(UTC)
        with self.pool.connection() as connection, connection.transaction():
            self._assert_active_execution(connection, session_id)
            row = connection.execute(
                "SELECT status FROM sessions WHERE id = %s FOR UPDATE", (session_id,)
            ).fetchone()
            if row is None:
                raise KeyError(f"Session does not exist: {session_id}")
            connection.execute(
                """
                INSERT INTO artifacts (
                    id, session_id, type, author_id, data, created_at
                ) VALUES (%s, %s, 'failure', NULL, %s, %s)
                """,
                (str(uuid4()), session_id, Jsonb(data), now),
            )
            connection.execute(
                """
                UPDATE sessions SET status = 'failed', updated_at = %s
                WHERE id = %s AND status IN ('created', 'running')
                """,
                (now, session_id),
            )

    def list_artifacts(self, session_id: str) -> list[Artifact]:
        """Return session artifacts in stable insertion order.

        Args:
            session_id: Owning session identifier.

        Returns:
            Persisted artifacts ordered by creation and identity.
        """
        with self.pool.connection() as connection:
            rows = connection.execute(
                """
                SELECT * FROM artifacts
                WHERE session_id = %s ORDER BY created_at, id
                """,
                (session_id,),
            ).fetchall()
        return [
            Artifact(
                id=row["id"],
                session_id=row["session_id"],
                type=row["type"],
                author_id=row["author_id"],
                data=row["data"],
                created_at=row["created_at"].isoformat(),
            )
            for row in rows
        ]

    def claim_request(
        self,
        *,
        request_id: str,
        session_id: str,
        payload_hash: str,
        owner_id: str,
        lease_seconds: int,
    ) -> ExecutionClaim:
        """Acquire a new, expired, or explicitly released request lease.

        Args:
            request_id: Stable idempotency identifier.
            session_id: Session bound to the request.
            payload_hash: Canonical request SHA-256 digest.
            owner_id: Attempt-specific owner identifier.
            lease_seconds: Positive lease duration.

        Returns:
            Persisted claim state and acquisition result.

        Raises:
            ValueError: If inputs are invalid or persisted content differs.
            RuntimeError: If the inserted claim cannot be read back.
        """
        if not request_id.strip() or not session_id.strip() or not owner_id.strip():
            raise ValueError("Request, session, and owner identifiers are required.")
        if lease_seconds < 1:
            raise ValueError("Request lease duration must be positive.")
        now = datetime.now(UTC)
        lease_expires_at = now + timedelta(seconds=lease_seconds)
        with self.pool.connection() as connection, connection.transaction():
            inserted = connection.execute(
                """
                INSERT INTO execution_requests (
                    request_id, session_id, payload_hash, status, owner_id,
                    lease_expires_at, attempt_count, started_at,
                    completed_at, error
                ) VALUES (
                    %s, %s, %s, 'processing', %s, %s, 1, %s, NULL, NULL
                )
                ON CONFLICT DO NOTHING
                """,
                (
                    request_id,
                    session_id,
                    payload_hash,
                    owner_id,
                    lease_expires_at,
                    now,
                ),
            )
            row = connection.execute(
                "SELECT * FROM execution_requests WHERE request_id = %s FOR UPDATE",
                (request_id,),
            ).fetchone()
            if row is None:
                session_row = connection.execute(
                    "SELECT request_id FROM execution_requests WHERE session_id = %s",
                    (session_id,),
                ).fetchone()
                if session_row is not None:
                    raise ValueError(
                        f"Session {session_id} already belongs to request "
                        f"{session_row['request_id']}."
                    )
                raise RuntimeError(f"Request claim disappeared: {request_id}")
            if inserted.rowcount == 1:
                return ExecutionClaim(
                    request_id=request_id,
                    session_id=session_id,
                    status="processing",
                    acquired=True,
                    owner_id=owner_id,
                )
            if row["session_id"] != session_id or row["payload_hash"] != payload_hash:
                raise ValueError(
                    f"Request {request_id} already exists with different content."
                )
            if row["status"] != "completed" and (
                row["status"] == "failed" or row["lease_expires_at"] <= now
            ):
                connection.execute(
                    """
                    UPDATE execution_requests
                    SET status = 'processing', owner_id = %s,
                        lease_expires_at = %s, attempt_count = attempt_count + 1,
                        completed_at = NULL, error = NULL
                    WHERE request_id = %s
                    """,
                    (owner_id, lease_expires_at, request_id),
                )
                return ExecutionClaim(
                    request_id=request_id,
                    session_id=session_id,
                    status="processing",
                    acquired=True,
                    owner_id=owner_id,
                )
            return ExecutionClaim(
                request_id=request_id,
                session_id=session_id,
                status=row["status"],
                acquired=False,
                owner_id=row["owner_id"],
                error=row["error"],
            )

    def complete_request(self, request_id: str, owner_id: str) -> None:
        """Complete a request only while the caller owns its active lease.

        Args:
            request_id: Claimed request identifier.
            owner_id: Current lease owner identifier.

        Raises:
            ValueError: If ownership is stale or the lease expired.
        """
        with self.pool.connection() as connection, connection.transaction():
            cursor = connection.execute(
                """
                UPDATE execution_requests
                SET status = 'completed', completed_at = %s, owner_id = NULL,
                    lease_expires_at = NULL, error = NULL
                WHERE request_id = %s AND status = 'processing'
                    AND owner_id = %s AND lease_expires_at > %s
                """,
                (datetime.now(UTC), request_id, owner_id, datetime.now(UTC)),
            )
        if cursor.rowcount != 1:
            raise ValueError(
                f"Request {request_id} is not owned by {owner_id} with an active lease."
            )

    @contextmanager
    def execution_scope(
        self, request_id: str, session_id: str, owner_id: str
    ) -> Iterator[None]:
        """Fence all business mutations to one request lease.

        Args:
            request_id: Claimed request identifier.
            session_id: Business session owned by the request.
            owner_id: Active lease owner identifier.

        Yields:
            Control while the repository is bound to the owned execution.

        Raises:
            RuntimeError: If another execution scope is already active.
        """
        if self._execution is not None:
            raise RuntimeError("Repository already has an active execution scope.")
        with connect(
            self._connection_info,
            autocommit=True,
            row_factory=dict_row,
        ) as lock_connection:
            acquired_row = lock_connection.execute(
                """
                SELECT pg_try_advisory_lock(hashtextextended(%s, 0)) AS acquired
                """,
                (session_id,),
            ).fetchone()
            if acquired_row is None or not acquired_row["acquired"]:
                raise RuntimeError(
                    f"Session {session_id} already has an active executor."
                )
            lease = lock_connection.execute(
                """
                SELECT 1 FROM execution_requests
                WHERE request_id = %s AND session_id = %s
                    AND status = 'processing' AND owner_id = %s
                    AND lease_expires_at > %s
                """,
                (request_id, session_id, owner_id, datetime.now(UTC)),
            ).fetchone()
            if lease is None:
                lock_connection.execute(
                    "SELECT pg_advisory_unlock(hashtextextended(%s, 0))",
                    (session_id,),
                )
                raise RuntimeError(
                    f"Request {request_id} does not own an active execution lease."
                )
            self._execution = (request_id, session_id, owner_id)
            primary_error: BaseException | None = None
            try:
                yield
            except BaseException as error:
                primary_error = error
                raise
            finally:
                self._execution = None
                try:
                    released = lock_connection.execute(
                        """
                        SELECT pg_advisory_unlock(hashtextextended(%s, 0)) AS released
                        """,
                        (session_id,),
                    ).fetchone()
                    if released is None or not released["released"]:
                        raise RuntimeError(
                            f"Session execution lock was lost: {session_id}"
                        )
                except BaseException as cleanup_error:
                    lock_connection.close()
                    if primary_error is not None:
                        primary_error.add_note(
                            "Session lock cleanup also failed: "
                            f"{type(cleanup_error).__name__}: {cleanup_error}"
                        )
                    else:
                        raise

    def renew_request(
        self, request_id: str, owner_id: str, *, lease_seconds: int
    ) -> None:
        """Extend an unexpired request lease owned by the caller.

        Args:
            request_id: Claimed request identifier.
            owner_id: Current lease owner identifier.
            lease_seconds: Positive duration granted from renewal time.

        Raises:
            ValueError: If the duration is invalid or ownership is no longer active.
        """
        if lease_seconds < 1:
            raise ValueError("Request lease duration must be positive.")
        now = datetime.now(UTC)
        with self.pool.connection() as connection, connection.transaction():
            cursor = connection.execute(
                """
                UPDATE execution_requests
                SET lease_expires_at = %s
                WHERE request_id = %s AND status = 'processing'
                    AND owner_id = %s AND lease_expires_at > %s
                """,
                (now + timedelta(seconds=lease_seconds), request_id, owner_id, now),
            )
        if cursor.rowcount != 1:
            raise ValueError(
                f"Request {request_id} is not owned by {owner_id} with an active lease."
            )

    def stage_session_output(
        self,
        *,
        request_id: str,
        session_id: str,
        squad_id: str,
    ) -> SessionOutputDelivery:
        """Persist the immutable output event assembled from business records.

        Args:
            request_id: Idempotent input request identifier.
            session_id: Terminal session identifier.
            squad_id: Squad that executed the session.

        Returns:
            Canonical event and whether it was already published.

        Raises:
            KeyError: If the session does not exist.
            ValueError: If the session is not terminal or persisted event differs.
            RuntimeError: If the active execution no longer owns the lease.
        """
        if not request_id.strip() or not squad_id.strip():
            raise ValueError("Request and squad identifiers are required.")
        with self.pool.connection() as connection, connection.transaction():
            self._assert_active_execution(connection, session_id)
            session = connection.execute(
                "SELECT * FROM sessions WHERE id = %s FOR UPDATE", (session_id,)
            ).fetchone()
            if session is None:
                raise KeyError(f"Session does not exist: {session_id}")
            if session["status"] not in {
                "completed",
                "completed_with_divergence",
                "inconclusive",
            }:
                raise ValueError(
                    f"Session {session_id} is not terminal: {session['status']}."
                )
            artifacts = connection.execute(
                """
                SELECT id, type, data FROM artifacts
                WHERE session_id = %s ORDER BY created_at, id
                """,
                (session_id,),
            ).fetchall()
            selections = [row for row in artifacts if row["type"] == "selection_result"]
            if len(selections) > 1:
                raise ValueError(
                    f"Session {session_id} has multiple selection results."
                )
            selection_status = selections[0]["data"]["status"] if selections else None
            event_id = hashlib.sha256(
                f"session.completed:1:{session_id}".encode()
            ).hexdigest()
            event = SessionOutputEvent(
                event_id=event_id,
                event_type="session.completed",
                request_id=request_id,
                session_id=session_id,
                thread_id=session["thread_id"],
                squad_id=squad_id,
                session_status=session["status"],
                selection_status=selection_status,
                result=session["result"],
                artifact_ids=tuple(row["id"] for row in artifacts),
                completed_at=session["updated_at"].isoformat(),
            )
            payload = event.model_dump(mode="json")
            existing = connection.execute(
                """
                SELECT payload, published_at FROM session_output_outbox
                WHERE event_id = %s FOR UPDATE
                """,
                (event_id,),
            ).fetchone()
            if existing is None:
                connection.execute(
                    """
                    INSERT INTO session_output_outbox (
                        event_id, session_id, event_type, payload
                    ) VALUES (%s, %s, %s, %s)
                    """,
                    (event_id, session_id, event.event_type, Jsonb(payload)),
                )
                return SessionOutputDelivery(event=event, published=False)
            if existing["payload"] != payload:
                raise ValueError(
                    f"Session output event {event_id} has different persisted content."
                )
            return SessionOutputDelivery(
                event=event,
                published=existing["published_at"] is not None,
            )

    def mark_session_output_published(
        self,
        *,
        event_id: str,
        session_id: str,
    ) -> None:
        """Mark one output event as published under its active execution lease.

        Args:
            event_id: Stable output event identifier.
            session_id: Owning terminal session identifier.

        Raises:
            KeyError: If the output event does not exist for the session.
            RuntimeError: If the active execution no longer owns the lease.
        """
        with self.pool.connection() as connection, connection.transaction():
            self._assert_active_execution(connection, session_id)
            cursor = connection.execute(
                """
                UPDATE session_output_outbox
                SET published_at = COALESCE(published_at, %s)
                WHERE event_id = %s AND session_id = %s
                """,
                (datetime.now(UTC), event_id, session_id),
            )
            if cursor.rowcount != 1:
                raise KeyError(f"Session output event does not exist: {event_id}")

    def fail_request(
        self,
        request_id: str,
        owner_id: str,
        error: BaseException,
    ) -> None:
        """Persist the failure and expire the owned lease for redelivery.

        Args:
            request_id: Claimed request identifier.
            owner_id: Current lease owner identifier.
            error: Primary attempt failure.

        Raises:
            ValueError: If the caller no longer owns the request.
        """
        message = f"{type(error).__name__}: {error}"
        now = datetime.now(UTC)
        with self.pool.connection() as connection, connection.transaction():
            cursor = connection.execute(
                """
                UPDATE execution_requests
                SET lease_expires_at = %s, error = %s
                WHERE request_id = %s AND status = 'processing' AND owner_id = %s
                """,
                (now, message, request_id, owner_id),
            )
        if cursor.rowcount != 1:
            raise ValueError(f"Request {request_id} is not owned by {owner_id}.")

    def _assert_active_execution(self, connection: object, session_id: str) -> None:
        """Reject a business mutation outside its current request lease.

        Args:
            connection: Transaction-bound PostgreSQL connection.
            session_id: Session targeted by the pending mutation.

        Raises:
            RuntimeError: If no active owned lease fences the mutation.
            ValueError: If the session differs from the execution scope.
        """
        if self._execution is None:
            raise RuntimeError("Business mutations require an execution scope.")
        request_id, expected_session_id, owner_id = self._execution
        if session_id != expected_session_id:
            raise ValueError(
                f"Session {session_id} is outside request {request_id} execution scope."
            )
        row = connection.execute(
            """
            SELECT 1 FROM execution_requests
            WHERE request_id = %s AND session_id = %s AND status = 'processing'
                AND owner_id = %s AND lease_expires_at > %s
            """,
            (request_id, session_id, owner_id, datetime.now(UTC)),
        ).fetchone()
        if row is None:
            raise RuntimeError(
                f"Request {request_id} no longer owns an active execution lease."
            )

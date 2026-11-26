"""Persistence protocol shared by Crew services and concrete adapters."""

from contextlib import AbstractContextManager
from typing import Protocol

from pydantic import BaseModel

from domain.events import ExecutionClaim, SessionOutputDelivery
from domain.models import Artifact, JSONObject, Session, SessionStatus


class BusinessRepository(Protocol):
    """Define business persistence required by one Crew execution.

    Attributes:
        path: Adapter-specific persistence location used for diagnostics.
    """

    path: str

    def close(self) -> None:
        """Release resources owned by this adapter."""
        ...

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
        """Create or validate an identical session.

        Args:
            session_id: Stable session identifier.
            thread_id: LangGraph checkpoint thread identifier.
            challenge: User-provided problem statement.
            information: Facts supplied with the challenge.
            constraints: Restrictions supplied with the challenge.
            participants: Immutable participant snapshot.
            composition: Immutable composition snapshot.

        Returns:
            Persisted session.
        """
        ...

    def get_session(self, session_id: str) -> Session:
        """Return one persisted session.

        Args:
            session_id: Session identifier to load.

        Returns:
            Persisted session.
        """
        ...

    def validate_thread(self, session_id: str, thread_id: str) -> None:
        """Require the thread to belong to the session.

        Args:
            session_id: Persisted session identifier.
            thread_id: Expected checkpoint thread identifier.
        """
        ...

    def update_status(
        self,
        session_id: str,
        status: SessionStatus,
        *,
        result: str | None = None,
    ) -> None:
        """Apply one valid session status transition.

        Args:
            session_id: Session to update.
            status: Target business status.
            result: Optional terminal result summary.
        """
        ...

    def prepare_retry(self, session_id: str, *, started: bool) -> None:
        """Restore a failed session to the state required by its checkpoint.

        Args:
            session_id: Failed session to resume.
            started: Whether checkpointed graph execution already started.
        """
        ...

    def record_artifact(
        self,
        *,
        artifact_id: str,
        session_id: str,
        type: str,
        author_id: str | None,
        data: BaseModel | JSONObject,
    ) -> None:
        """Persist one immutable artifact idempotently.

        Args:
            artifact_id: Stable artifact identifier.
            session_id: Owning session identifier.
            type: Business artifact discriminator.
            author_id: Author identifier, when the artifact has one.
            data: Validated artifact payload.
        """
        ...

    def record_failure(
        self,
        *,
        session_id: str,
        stage: str,
        error: BaseException,
        participant_id: str | None = None,
        invocation_id: str | None = None,
    ) -> None:
        """Persist one technical failure.

        Args:
            session_id: Owning session identifier.
            stage: Failing workflow stage.
            error: Primary execution error.
            participant_id: Failing participant, when applicable.
            invocation_id: Failing invocation, when applicable.
        """
        ...

    def list_artifacts(self, session_id: str) -> list[Artifact]:
        """Return business artifacts in stable persistence order.

        Args:
            session_id: Owning session identifier.

        Returns:
            Persisted artifacts in insertion order.
        """
        ...

    def claim_request(
        self,
        *,
        request_id: str,
        session_id: str,
        payload_hash: str,
        owner_id: str,
        lease_seconds: int,
    ) -> ExecutionClaim:
        """Atomically claim a request or report its persisted state.

        Args:
            request_id: Stable request identifier.
            session_id: Session bound to the request.
            payload_hash: Canonical request payload digest.
            owner_id: Prospective lease owner identifier.
            lease_seconds: Positive lease duration.

        Returns:
            Persisted claim and ownership result.
        """
        ...

    def execution_scope(
        self, request_id: str, session_id: str, owner_id: str
    ) -> AbstractContextManager[None]:
        """Fence business writes to one actively leased execution.

        Args:
            request_id: Claimed request identifier.
            session_id: Session owned by the request.
            owner_id: Active lease owner identifier.

        Returns:
            Context manager enforcing the execution fence.
        """
        ...

    def renew_request(
        self, request_id: str, owner_id: str, *, lease_seconds: int
    ) -> None:
        """Extend an active lease owned by the caller.

        Args:
            request_id: Claimed request identifier.
            owner_id: Active lease owner identifier.
            lease_seconds: Positive duration granted from renewal time.
        """
        ...

    def stage_session_output(
        self,
        *,
        request_id: str,
        session_id: str,
        squad_id: str,
    ) -> SessionOutputDelivery:
        """Persist or return the immutable terminal event for one session.

        Args:
            request_id: Input request identifier.
            session_id: Terminal session identifier.
            squad_id: Squad used by the session.

        Returns:
            Immutable staged event and publication state.
        """
        ...

    def mark_session_output_published(
        self,
        *,
        event_id: str,
        session_id: str,
    ) -> None:
        """Mark one staged event as published under the active lease.

        Args:
            event_id: Stable output event identifier.
            session_id: Owning session identifier.
        """
        ...

    def complete_request(self, request_id: str, owner_id: str) -> None:
        """Mark an owned request as completed.

        Args:
            request_id: Claimed request identifier.
            owner_id: Active lease owner identifier.
        """
        ...

    def fail_request(
        self,
        request_id: str,
        owner_id: str,
        error: BaseException,
    ) -> None:
        """Release a failed owned request for SQS redelivery.

        Args:
            request_id: Claimed request identifier.
            owner_id: Active lease owner identifier.
            error: Primary processing failure.
        """
        ...

"""Strict contracts for SQS-triggered Crew executions."""

import hashlib
import json
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from domain.models import JSONObject


class SessionRequest(BaseModel):
    """Describe one idempotent Crew execution requested through SQS.

    Attributes:
        request_id: Stable idempotency identifier.
        session_id: Business session identifier.
        thread_id: LangGraph checkpoint thread identifier.
        tenant_id: Tenant owning the execution and its private memory.
        user_id: User owning the execution and its private memory.
        context_id: Work context shared by related sessions.
        squad_id: Configured squad identifier.
        challenge: Problem submitted to the Crew.
        information: Facts supplied with the challenge.
        constraints: Restrictions supplied with the challenge.
        step_limit: Maximum recursion depth for each agent invocation.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    request_id: str = Field(min_length=1)
    session_id: str = Field(min_length=1)
    thread_id: str = Field(min_length=1)
    tenant_id: str = Field(min_length=1)
    user_id: str = Field(min_length=1)
    context_id: str = Field(min_length=1)
    squad_id: str = Field(min_length=1)
    challenge: str = Field(min_length=1)
    information: tuple[str, ...] = ()
    constraints: tuple[str, ...] = ()
    step_limit: int = Field(gt=0)

    @model_validator(mode="after")
    def reject_blank_values(self) -> "SessionRequest":
        """Reject identifiers and challenges containing only whitespace.

        Returns:
            Validated request.

        Raises:
            ValueError: If an identifier or the challenge is blank.
        """
        values = (
            self.request_id,
            self.session_id,
            self.thread_id,
            self.tenant_id,
            self.user_id,
            self.context_id,
            self.squad_id,
            self.challenge,
        )
        if any(not value.strip() for value in values):
            raise ValueError("Request identifiers and challenge must not be blank.")
        return self

    def payload_hash(self) -> str:
        """Return the stable SHA-256 hash used for delivery idempotency.

        Returns:
            Hexadecimal SHA-256 digest of the canonical request payload.
        """
        payload = json.dumps(
            self.model_dump(mode="json"),
            ensure_ascii=False,
            separators=(",", ":"),
            sort_keys=True,
        ).encode("utf-8")
        return hashlib.sha256(payload).hexdigest()


class SQSRecord(BaseModel):
    """Represent the SQS fields required by the Lambda handler.

    Attributes:
        messageId: SQS delivery identifier used for partial batch failures.
        body: Serialized ``SessionRequest`` payload.
    """

    model_config = ConfigDict(extra="allow", frozen=True)

    messageId: str = Field(min_length=1)
    body: str = Field(min_length=1)

    def request(self, *, maximum_step_limit: int) -> SessionRequest:
        """Decode and validate the record body against runtime limits.

        Args:
            maximum_step_limit: Largest accepted agent recursion limit.

        Returns:
            Validated session request.

        Raises:
            ValueError: If the requested step limit exceeds the runtime limit.
            pydantic.ValidationError: If the record body violates the request schema.
        """
        request = SessionRequest.model_validate_json(self.body)
        if request.step_limit > maximum_step_limit:
            raise ValueError(
                f"step_limit {request.step_limit} exceeds {maximum_step_limit}."
            )
        return request


class SQSEvent(BaseModel):
    """Validate the Lambda event envelope before any side effect.

    Attributes:
        Records: SQS records delivered in the Lambda invocation.
    """

    model_config = ConfigDict(extra="allow", frozen=True)

    Records: tuple[SQSRecord, ...]

    @model_validator(mode="after")
    def require_records(self) -> "SQSEvent":
        """Require at least one record in every invocation.

        Returns:
            Validated event envelope.

        Raises:
            ValueError: If the invocation contains no records.
        """
        if not self.Records:
            raise ValueError("SQS event must contain at least one record.")
        return self


class ExecutionClaim(BaseModel):
    """Report whether this consumer owns execution of one request.

    Attributes:
        request_id: Stable request identifier.
        session_id: Session bound to the request.
        status: Persisted request state.
        acquired: Whether the caller owns the active lease.
        owner_id: Current lease owner, when present.
        error: Most recent execution error, when present.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    request_id: str
    session_id: str
    status: Literal["processing", "completed", "failed"]
    acquired: bool
    owner_id: str | None = None
    error: str | None = None


class SessionOutputEvent(BaseModel):
    """Describe one terminal session event sent to SQS.

    Attributes:
        event_id: Stable identifier used by consumers for deduplication.
        event_type: Terminal event discriminator.
        request_id: Input request that produced the session.
        session_id: Completed business session identifier.
        thread_id: LangGraph checkpoint thread identifier.
        squad_id: Squad used by the session.
        session_status: Terminal business status.
        selection_status: Minimax selection outcome, when available.
        result: Persisted result summary, when available.
        artifact_ids: Persisted artifact identifiers in stable order.
        completed_at: UTC completion timestamp.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    event_id: str = Field(min_length=1)
    event_type: Literal["session.completed"]
    request_id: str = Field(min_length=1)
    session_id: str = Field(min_length=1)
    thread_id: str = Field(min_length=1)
    squad_id: str = Field(min_length=1)
    session_status: Literal["completed", "completed_with_divergence", "inconclusive"]
    selection_status: Literal["selected", "tie", "blocked"] | None
    result: str | None
    artifact_ids: tuple[str, ...]
    completed_at: str = Field(min_length=1)


class SessionOutputDelivery(BaseModel):
    """Report one staged output event and its publication state.

    Attributes:
        event: Immutable terminal event staged in the outbox.
        published: Whether the event was already marked as published.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    event: SessionOutputEvent
    published: bool


class BatchItemFailure(BaseModel):
    """Identify one SQS record that Lambda must redeliver.

    Attributes:
        itemIdentifier: Failed SQS message identifier.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    itemIdentifier: str


def batch_response(failures: list[BatchItemFailure]) -> JSONObject:
    """Build the partial batch response required by SQS event mappings.

    Args:
        failures: Records that must be returned to the source queue.

    Returns:
        AWS partial-batch response object.
    """
    return {"batchItemFailures": [item.model_dump() for item in failures]}

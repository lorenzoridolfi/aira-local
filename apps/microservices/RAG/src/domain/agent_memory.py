"""Vendor-independent memory contracts with explicit effects and provenance."""

from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal, Protocol, Self, runtime_checkable

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from domain.models import JSONObject

Identifier = Annotated[str, Field(min_length=1, pattern=r"\S")]


class MemoryContract(BaseModel):
    """Reject unknown fields and coercion at the memory boundary."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)


def utc_timestamp(value: datetime) -> datetime:
    """Require an aware timestamp; never infer a timezone for stored evidence."""
    if value.utcoffset() is None:
        raise ValueError("Memory timestamps require an explicit timezone.")
    return value.astimezone(UTC)


class MemoryScope(MemoryContract):
    """Application-bound ownership; callers cannot supply native namespaces."""

    tenant_id: Identifier
    user_id: Identifier
    squad_id: Identifier
    participant_id: Identifier
    context_id: Identifier

    @field_validator("tenant_id", "user_id", "squad_id", "participant_id", "context_id")
    @classmethod
    def validate_segment(cls, value: str) -> str:
        """Prevent collisions with PostgreSQL Store's namespace encoding."""
        if any(character in value for character in (".", "\x00", "{", "}")):
            raise ValueError(
                "Scope identifiers cannot contain namespace separators or templates."
            )
        return value


class MemoryOrigin(MemoryContract):
    """Administrative provenance supplied by the application, never inferred."""

    source_session_id: Identifier
    author_id: Identifier | None = None
    references: tuple[Identifier, ...] = ()


class MemoryTimePolicy(MemoryContract):
    """Logical applicability; reuse never renews the original expiration."""

    expires_at: datetime | None = None
    valid_from: datetime | None = None
    valid_until: datetime | None = None
    ttl_seconds: float | None = Field(default=None, gt=0, allow_inf_nan=False)

    @field_validator("expires_at", "valid_from", "valid_until")
    @classmethod
    def normalize_timestamp(cls, value: datetime | None) -> datetime | None:
        """Normalize supplied boundaries without inventing missing timestamps."""
        return utc_timestamp(value) if value is not None else None

    @model_validator(mode="after")
    def validate_interval(self) -> Self:
        """Reject empty or reversed applicability intervals."""
        if (
            self.valid_from is not None
            and self.valid_until is not None
            and self.valid_until <= self.valid_from
        ):
            raise ValueError("valid_until must follow valid_from.")
        return self

    def expiration(self, created_at: datetime) -> datetime | None:
        """Resolve explicit expiry before TTL, as in the existing Crew policy."""
        created_at = utc_timestamp(created_at)
        if self.expires_at is not None:
            return self.expires_at
        if self.ttl_seconds is not None:
            return created_at + timedelta(seconds=self.ttl_seconds)
        return None


class MemoryInput(MemoryContract):
    """Complete authorized content; external references do not trigger I/O."""

    content: Identifier | JSONObject
    context: Identifier
    origin: MemoryOrigin
    schema_id: Identifier = "experience"
    temporal: MemoryTimePolicy = Field(default_factory=MemoryTimePolicy)


class MemoryRecord(MemoryContract):
    """Known stored content and provenance, including retained predecessors."""

    memory_id: Identifier
    scope: MemoryScope
    content: Identifier | JSONObject
    context: Identifier
    origin: MemoryOrigin
    observed_origins: tuple[MemoryOrigin, ...]
    schema_id: Identifier
    created_at: datetime
    expires_at: datetime | None
    valid_from: datetime | None
    valid_until: datetime | None
    superseded_by: Identifier | None

    @field_validator("created_at", "expires_at", "valid_from", "valid_until")
    @classmethod
    def normalize_timestamp(cls, value: datetime | None) -> datetime | None:
        """Keep database timestamps aware and comparable."""
        return utc_timestamp(value) if value is not None else None

    @model_validator(mode="after")
    def validate_interval(self) -> Self:
        """Reject inconsistent stored applicability instead of silently filtering."""
        MemoryTimePolicy(valid_from=self.valid_from, valid_until=self.valid_until)
        if not self.observed_origins or self.observed_origins[0] != self.origin:
            raise ValueError("Observed origins must begin with the canonical origin.")
        return self

    def eligible(self, at: datetime) -> bool:
        """Evaluate all boundaries at the same application-supplied instant."""
        at = utc_timestamp(at)
        return (
            self.superseded_by is None
            and (self.expires_at is None or at < self.expires_at)
            and (self.valid_from is None or at >= self.valid_from)
            and (self.valid_until is None or at < self.valid_until)
        )


class MemoryWriteResult(MemoryContract):
    """Confirmed mutation or reuse; absence has an explicit result."""

    operation: Identifier
    effect: Literal["created", "reused", "replaced", "expired", "deleted", "absent"]
    memory_ids: tuple[Identifier, ...]
    records: tuple[MemoryRecord, ...] = ()


class MemoryPage(MemoryContract):
    """Backend-order page; pagination does not promise a concurrent snapshot."""

    records: tuple[MemoryRecord, ...]
    continuation: str | None
    complete: bool


class MemorySearchRequest(MemoryContract):
    """Search within the scope already bound by the application."""

    query: Identifier
    limit: Annotated[int, Field(gt=0)] | None = None
    filters: JSONObject = Field(default_factory=dict)


class MemorySearchResult(MemoryContract):
    """Eligible results with actual scores and a bounded-search diagnostic."""

    records: tuple[MemoryRecord, ...]
    scores: tuple[float | None, ...]
    evaluated_at: datetime
    candidates_examined: int
    exhausted: bool
    budget_exhausted: bool


class MemoryRecallRequest(MemoryContract):
    """Search from authorized messages without granting access to other scopes."""

    messages: tuple["MemoryMessage", ...]
    limit: Annotated[int, Field(gt=0)] | None = None


class MemoryHistoryResult(MemoryContract):
    """Forward replacement chain; missing links and cycles remain visible."""

    records: tuple[MemoryRecord, ...]
    complete: bool
    continuation: str | None = None


class ConversationIdentity(MemoryContract):
    """Separate summaries by session, participant and official invocation branch."""

    session_id: Identifier
    participant_id: Identifier
    branch_id: Identifier


class MemoryToolCall(MemoryContract):
    """Preserve a tool invocation identity and its JSON arguments."""

    call_id: Identifier
    name: Identifier
    arguments: JSONObject


class MemoryMessage(MemoryContract):
    """Text message with stable identity and explicit tool relationships."""

    message_id: Identifier
    role: Literal["system", "user", "assistant", "tool"]
    content: str
    tool_calls: tuple[MemoryToolCall, ...] = ()
    tool_call_id: Identifier | None = None
    tool_name: Identifier | None = None
    tool_status: Literal["success", "error"] = "success"

    @model_validator(mode="after")
    def validate_tool_fields(self) -> Self:
        """Reject ambiguous roles instead of silently dropping tool fields."""
        if self.tool_calls and self.role != "assistant":
            raise ValueError("Only assistant messages may call tools.")
        if (self.role == "tool") != (self.tool_call_id is not None):
            raise ValueError("Only tool results require tool_call_id.")
        if self.role != "tool" and (
            self.tool_name is not None or self.tool_status != "success"
        ):
            raise ValueError("Tool result metadata requires the tool role.")
        identities = [call.call_id for call in self.tool_calls]
        if len(identities) != len(set(identities)):
            raise ValueError("Tool call IDs must be distinct.")
        return self


class SummaryState(MemoryContract):
    """Summary and exact ordered coverage, to be persisted together by the caller."""

    identity: ConversationIdentity
    text: Identifier
    covered_message_ids: tuple[Identifier, ...]
    last_message_id: Identifier
    digest: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]

    @model_validator(mode="after")
    def validate_frontier(self) -> Self:
        """Require one non-empty, unambiguous prefix ending at the frontier."""
        if not self.covered_message_ids or (
            len(set(self.covered_message_ids)) != len(self.covered_message_ids)
            or self.covered_message_ids[-1] != self.last_message_id
        ):
            raise ValueError("Summary coverage and frontier are inconsistent.")
        return self


class SummaryRequest(MemoryContract):
    """Authorized full history; no external reference triggers implicit I/O."""

    identity: ConversationIdentity
    messages: tuple[MemoryMessage, ...]
    previous_summary: SummaryState | None = None


class SummaryResult(MemoryContract):
    """Reduced messages and unpersisted summary with explicit reuse status."""

    messages: tuple[MemoryMessage, ...]
    summary: SummaryState | None
    reused: bool


class ContextMaterial(MemoryContract):
    """Already-authorized reference data; smaller priorities are removed first."""

    material_id: Identifier
    content: str
    priority: int
    required: bool = False


class ContextRequest(SummaryRequest):
    """Entire model-call context, including tool and response schema costs."""

    instructions: str
    mandatory_state: JSONObject = Field(default_factory=dict)
    tool_schemas: tuple[JSONObject, ...] = ()
    response_schema: JSONObject | None = None
    materials: tuple[ContextMaterial, ...] = ()


class PreparedContext(SummaryResult):
    """Model input and counting diagnostics; this result does not save a checkpoint."""

    used_material_ids: tuple[str, ...]
    omitted_material_ids: tuple[str, ...]
    input_tokens: int
    response_tokens: int
    counting: Literal["approximate", "exact"]


class MemoryProcessingRequest(MemoryContract):
    """Authorized inputs for proposals; existing IDs remain scoped by the service."""

    messages: tuple[MemoryMessage, ...]
    origin: MemoryOrigin
    context: Identifier
    schema_id: Identifier = "experience"
    existing_ids: tuple[Identifier, ...] = ()
    materials: tuple[ContextMaterial, ...] = ()
    temporal: MemoryTimePolicy = Field(default_factory=MemoryTimePolicy)


class MemoryProposal(MemoryContract):
    """One proposed effect; updates require complete content and an explicit target."""

    action: Literal["create", "update", "delete", "reuse"]
    memory_id: Identifier | None = None
    memory: MemoryInput | None = None

    @model_validator(mode="after")
    def validate_action(self) -> Self:
        """Reject incomplete or ambiguous actions before applying any batch item."""
        if (self.action == "create") != (self.memory_id is None):
            raise ValueError("Only create omits an existing memory ID.")
        if (self.action in {"create", "update"}) != (self.memory is not None):
            raise ValueError("Create and update require complete memory content.")
        return self


class MemoryProposalBatch(MemoryContract):
    """Unpersisted proposals from one execution, bound to the authorized scope."""

    scope: MemoryScope
    proposals: tuple[MemoryProposal, ...]


class MemoryApplyItem(MemoryContract):
    """Position-preserving effect or failure; unknown effects are not rolled back."""

    position: int
    status: Literal["completed", "conflict", "absent", "unknown", "not_attempted"]
    result: MemoryWriteResult | None = None
    error_category: str | None = None


class MemoryApplyResult(MemoryContract):
    """Confirmed batch effects, including a failed item and unattempted suffix."""

    items: tuple[MemoryApplyItem, ...]
    complete: bool


class MemoryProcessingResult(MemoryContract):
    """Distinguish proposals from their actual application results."""

    proposals: MemoryProposalBatch
    applied: MemoryApplyResult


class ConversationExtractionRequest(MemoryContract):
    """Extract only from supplied messages using a registered application schema."""

    messages: tuple[MemoryMessage, ...]
    schema_id: Identifier


class ConversationExtractionResult(MemoryContract):
    """Validated structured content; extraction does not persist memory."""

    schema_id: Identifier
    content: JSONObject


class PromptTarget(MemoryContract):
    """One authorized adjustable prompt; tools and response schemas stay outside it."""

    prompt_id: Identifier
    text: Identifier
    update_instructions: Identifier


class PromptTrajectory(MemoryContract):
    """Already-authorized conversation and feedback for prompt optimization."""

    messages: tuple[MemoryMessage, ...]
    feedback: str | None = None


class PromptOptimizationRequest(MemoryContract):
    """Propose changes only to explicitly supplied prompts."""

    prompts: tuple[PromptTarget, ...]
    trajectories: tuple[PromptTrajectory, ...]

    @model_validator(mode="after")
    def validate_prompts(self) -> Self:
        """Require distinct targets so proposals cannot be misattributed."""
        if not self.prompts or len({p.prompt_id for p in self.prompts}) != len(
            self.prompts
        ):
            raise ValueError("Optimization requires distinct prompt identities.")
        return self


class PromptProposal(MemoryContract):
    """Original text and proposed replacement; nothing is installed automatically."""

    prompt_id: Identifier
    original_text: str
    proposed_text: Identifier


class PromptOptimizationResult(MemoryContract):
    """ID-preserving prompt proposals, without an unsupported quality claim."""

    proposals: tuple[PromptProposal, ...]


class ProcessingHandle(MemoryContract):
    """Executor-local identity; acceptance never implies completed processing."""

    handle_id: Identifier
    scope: Literal["process", "external"]
    durable: bool


class ProcessingStatus(MemoryContract):
    """Only observable executor state and confirmed completed result."""

    handle: ProcessingHandle
    state: Literal["pending", "running", "completed", "failed", "cancelled"]
    result: MemoryProcessingResult | None = None
    error_category: str | None = None
    partial_result: MemoryApplyResult | None = None


class MemoryHandoff(MemoryContract):
    """Authorized content transfer through the application's existing transport."""

    author_id: Identifier
    recipient_ids: tuple[Identifier, ...]
    content: Identifier | JSONObject
    origin: MemoryOrigin
    conditions: Identifier


class MemoryCapabilities(MemoryContract):
    """Describe the bound profile's actual support and context reduction policy."""

    operations: tuple[str, ...]
    content_types: tuple[str, ...]
    counting: Literal["approximate", "exact"]
    persists_summary: bool = False
    material_priority: int = 1
    schemas: tuple[str, ...] = ("experience",)
    search_filters: tuple[str, ...] = ()
    guarantees: tuple[str, ...] = ()
    limitations: tuple[str, ...] = ()


class MemoryError(RuntimeError):
    """Public failure retaining the technical cause without serializing inputs."""


class InvalidArgument(MemoryError):
    """A supplied history, profile or material violates its contract."""


class InvalidSummaryState(MemoryError):
    """Summary identity or available source history cannot support safe reuse."""


class ContextBudgetExceeded(MemoryError):
    """Mandatory messages or an indivisible block exceed the configured budget."""


class RuntimeUnavailable(MemoryError):
    """The adapter is closed, closing or otherwise unavailable."""


class BackendFailure(MemoryError):
    """A provider failed; confirmed batch effects remain available when known."""

    partial_result: MemoryApplyResult | None = None


class MemoryConflict(MemoryError):
    """A requested mutation conflicts with the persisted predecessor."""


class MemoryNotFound(MemoryError):
    """An explicitly requested record is absent from the authorized scope."""


@runtime_checkable
class AgentMemoryService(Protocol):
    """Application-facing operations; native providers remain implementation details."""

    scope: MemoryScope | None

    async def submit_processing(
        self, request: MemoryProcessingRequest
    ) -> ProcessingHandle:
        """Submit only through an explicitly composed executor."""
        ...

    async def get_processing_status(self, handle: ProcessingHandle) -> ProcessingStatus:
        """Read observed completion; acceptance is not completion."""
        ...

    async def cancel_processing(self, handle: ProcessingHandle) -> ProcessingStatus:
        """Report whether cancellation actually succeeded; never imply rollback."""
        ...

    async def recall_from_messages(
        self, request: MemoryRecallRequest
    ) -> MemorySearchResult:
        """Recover memories through contextual query generation and scoped search."""
        ...

    async def propose_memory_changes(
        self, request: MemoryProcessingRequest
    ) -> MemoryProposalBatch:
        """Extract proposed changes without persistence."""
        ...

    async def apply_memory_changes(
        self, batch: MemoryProposalBatch
    ) -> MemoryApplyResult:
        """Apply authorized proposals, retaining confirmed effects on failure."""
        ...

    async def process_memories(
        self, request: MemoryProcessingRequest
    ) -> MemoryProcessingResult:
        """Explicitly propose and apply changes under the same write policies."""
        ...

    async def extract_conversation(
        self, request: ConversationExtractionRequest
    ) -> ConversationExtractionResult:
        """Return structured extraction without persisting it."""
        ...

    async def optimize_prompt(
        self, request: PromptOptimizationRequest
    ) -> PromptOptimizationResult:
        """Propose one prompt update without applying it."""
        ...

    async def optimize_prompts(
        self, request: PromptOptimizationRequest
    ) -> PromptOptimizationResult:
        """Propose updates associated with their original prompt identities."""
        ...

    async def create_memory(self, request: MemoryInput) -> MemoryWriteResult:
        """Create or reuse an eligible equivalent record without renewing it."""
        ...

    async def get_memory(self, memory_id: str) -> MemoryRecord | None:
        """Read one exact identity in the bound scope, including historic records."""
        ...

    async def list_memories(
        self,
        *,
        continuation: str | None = None,
        limit: int | None = None,
    ) -> MemoryPage:
        """List exact-scope records, with explicit bounded pagination."""
        ...

    async def search_memories(self, request: MemorySearchRequest) -> MemorySearchResult:
        """Search eligible records using the configured candidate budget."""
        ...

    async def replace_memory(
        self,
        memory_id: str,
        request: MemoryInput,
    ) -> MemoryWriteResult:
        """Atomically replace a predecessor while preserving its original content."""
        ...

    async def update_memory(
        self,
        memory_id: str,
        request: MemoryInput,
    ) -> MemoryWriteResult:
        """Use the same replacement policy as explicit replacement."""
        ...

    async def expire_memories(
        self,
        memory_ids: tuple[str, ...],
        *,
        expires_at: datetime,
    ) -> tuple[MemoryWriteResult, ...]:
        """Shorten expiration for explicitly selected IDs in one transaction."""
        ...

    async def delete_memory(self, memory_id: str) -> MemoryWriteResult:
        """Delete only when the application authorizes this administrative operation."""
        ...

    async def get_memory_history(self, memory_id: str) -> MemoryHistoryResult:
        """Follow retained successors without fabricating missing chain members."""
        ...

    async def open(self) -> None:
        """Validate and enable explicitly supplied resources."""
        ...

    async def close(self) -> None:
        """Stop new calls and drain in-flight operations."""
        ...

    def get_capabilities(self) -> MemoryCapabilities:
        """Read implemented capabilities without opening providers."""
        ...

    async def summarize_history(self, request: SummaryRequest) -> SummaryResult:
        """Reduce authorized history without writing it to persistence."""
        ...

    async def prepare_context(self, request: ContextRequest) -> PreparedContext:
        """Prepare the complete call while preserving mandatory context."""
        ...

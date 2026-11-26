"""Vendor-independent contracts for asynchronous RAG with graphs."""

from collections.abc import AsyncIterator
from datetime import datetime
from typing import (
    Annotated,
    Literal,
    Protocol,
    Self,
    runtime_checkable,
)

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from domain.models import JSONObject

NonEmpty = Annotated[str, Field(min_length=1)]
Positive = Annotated[int, Field(gt=0, strict=True)]
DocumentState = Literal["pending", "processing", "ready", "failed", "unknown"]
Effects = Literal["none", "possible", "confirmed"]
Outcome = Literal["completed", "accepted", "not_found", "partial", "unknown"]


class Contract(BaseModel):
    """Immutable public object rejecting unknown fields and coercion."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)


class KnowledgeScope(Contract):
    """Logical corpus selected by the application, not by an agent."""

    corpus_id: NonEmpty
    tenant_id: NonEmpty | None = None


class SourceOrigin(Contract):
    """Informative provenance, without permission to read external locations."""

    source_id: NonEmpty | None = None
    location: NonEmpty | None = None
    attributes: JSONObject = Field(default_factory=dict)


class DocumentInput(Contract):
    """Already-loaded text with optional native identity and provenance."""

    content: NonEmpty
    document_id: NonEmpty | None = None
    origin: SourceOrigin | None = None
    attributes: JSONObject = Field(default_factory=dict)

    @field_validator("content")
    @classmethod
    def require_text(cls, value: str) -> str:
        """Reject blank input without changing the supplied text."""
        if not value.strip():
            raise ValueError("Document content must contain text.")
        return value


class DocumentStatus(Contract):
    """Known processing state; readiness is not semantic correctness."""

    document_id: NonEmpty
    state: DocumentState
    diagnostic: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    @field_validator("created_at", "updated_at")
    @classmethod
    def require_timezone(cls, value: datetime | None) -> datetime | None:
        """Reject naive instants rather than guessing their timezone."""
        if value is not None and value.utcoffset() is None:
            raise ValueError("An explicit timezone is required.")
        return value


class DocumentRecord(Contract):
    """Known identity, processing state and preserved source metadata."""

    document_id: NonEmpty
    state: DocumentState
    origin: SourceOrigin | None = None
    attributes: JSONObject = Field(default_factory=dict)


class ChunkRecord(Contract):
    """Actual stored chunk text with known document association."""

    chunk_id: NonEmpty
    text: str
    document_id: NonEmpty | None = None
    position: int | None = Field(default=None, ge=0)
    attributes: JSONObject = Field(default_factory=dict)


class SourceReference(Contract):
    """Source fields actually available for one retrieval execution."""

    reference_id: NonEmpty
    document_id: NonEmpty | None = None
    chunk_id: NonEmpty | None = None
    origin: SourceOrigin | None = None
    location: str | None = None
    excerpt: str | None = None


class Page[T](Contract):
    """Bounded items; absent totals or completeness explicitly mean unknown."""

    items: tuple[T, ...]
    next_cursor: str | None = None
    has_more: bool | None = None
    total: int | None = Field(default=None, ge=0)


class PageRequest(Contract):
    """Declared document pagination, filtering and ordering controls."""

    limit: Positive = 50
    cursor: str | None = None
    state: DocumentState | None = None
    order_by: NonEmpty = "created_at"
    descending: bool = True


class ProcessingHandle(Contract):
    """Native tracking identity, not a Crew-owned job."""

    handle_id: NonEmpty


class IngestionItem(Contract):
    """Known result associated with one original input position."""

    position: int = Field(ge=0)
    document_id: NonEmpty | None = None
    state: DocumentState = "unknown"


class IngestionResult(Contract):
    """Non-atomic input outcomes and native tracking when available."""

    items: tuple[IngestionItem, ...]
    handle: ProcessingHandle | None = None
    effects: Effects = "possible"


class MutationResult(Contract):
    """Known effects without a durable operation log or rollback promise."""

    operation: NonEmpty
    targets: tuple[str, ...] = ()
    outcome: Outcome
    messages: tuple[str, ...] = ()
    effects: Effects = "possible"
    details: JSONObject = Field(default_factory=dict)


class HistoryMessage(Contract):
    """Query history, not persisted agent memory."""

    role: Literal["system", "user", "assistant"]
    content: str


class RetrievalRequest(Contract):
    """Portable retrieval controls without infrastructure or document grants."""

    query: NonEmpty
    profile: NonEmpty | None = None
    context_token_budget: Positive | None = None
    chunk_limit: Positive | None = None
    rerank: bool | None = None
    history: tuple[HistoryMessage, ...] = ()
    reference_policy: Literal["available", "required"] = "available"

    @field_validator("query")
    @classmethod
    def require_query(cls, value: str) -> str:
        """Reject blank queries without silently rewriting them."""
        if not value.strip():
            raise ValueError("Query must contain text.")
        return value


class Evidence(Contract):
    """Structured evidence with optional, non-universal native score."""

    kind: Literal["chunk", "entity", "relation"]
    evidence_id: NonEmpty
    properties: JSONObject
    references: tuple[SourceReference, ...] = ()
    score: float | None = Field(default=None, allow_inf_nan=False)


class RetrievalResult(Contract):
    """Context and sources from one execution, without final generation."""

    status: Literal["ready", "empty"]
    context: str
    references: tuple[SourceReference, ...] = ()
    evidence: tuple[Evidence, ...] = ()
    effective_profile: NonEmpty
    diagnostics: JSONObject = Field(default_factory=dict)

    @model_validator(mode="after")
    def check_context(self) -> Self:
        """Enforce usable ready context and exactly empty empty context."""
        if (self.status == "ready" and not self.context.strip()) or (
            self.status == "empty" and self.context != ""
        ):
            raise ValueError("Retrieval status and context are inconsistent.")
        return self


class RetrievalDataResult(Contract):
    """Structured results whose textual context need not be exposed."""

    status: Literal["ready", "empty"]
    chunks: tuple[ChunkRecord, ...] = ()
    entities: tuple[Evidence, ...] = ()
    relations: tuple[Evidence, ...] = ()
    references: tuple[SourceReference, ...] = ()
    context: str | None = None
    effective_profile: NonEmpty
    diagnostics: JSONObject = Field(default_factory=dict)


class GenerationRequest(Contract):
    """Explicit generation using providers bound by trusted composition."""

    retrieval: RetrievalRequest
    instruction: str | None = None
    options: JSONObject = Field(default_factory=dict)
    on_empty: Literal["return_empty", "generate"] = "return_empty"


class GenerationResult(Contract):
    """Response and only sources available from its own execution."""

    response: str
    retrieval_status: Literal["ready", "empty", "not_requested"]
    retrieval: RetrievalResult | RetrievalDataResult | None = None
    references: tuple[SourceReference, ...] = ()
    complete: bool = True


class PreparedPrompt(Contract):
    """Prompt actually exposed by the mechanism, not an inferred prompt."""

    text: str
    retrieval: RetrievalResult | RetrievalDataResult | None = None


class StreamEvent(Contract):
    """Real incremental output and completion, not simulated streaming."""

    kind: Literal["text_delta", "retrieval", "completed"]
    text: str | None = None
    retrieval: RetrievalResult | RetrievalDataResult | None = None
    result: GenerationResult | None = None


class EntityRecord(Contract):
    """Opaque identity, label and supported native entity properties."""

    entity_id: NonEmpty
    name: NonEmpty
    entity_type: str | None = None
    description: str | None = None
    properties: JSONObject = Field(default_factory=dict)


class RelationRecord(Contract):
    """Known endpoints; direction and multiplicity depend on capabilities."""

    source: NonEmpty
    target: NonEmpty
    relation_id: NonEmpty | None = None
    relation_type: str | None = None
    properties: JSONObject = Field(default_factory=dict)


class GraphInput(Contract):
    """Caller graph data without fabricated documentary provenance."""

    entities: tuple[EntityRecord, ...] = ()
    relations: tuple[RelationRecord, ...] = ()
    chunks: tuple[ChunkRecord, ...] = ()


class GraphQuery(Contract):
    """Bounded graph request rooted at a supported label or pattern."""

    start: NonEmpty
    depth: Positive = 3
    limit: Positive = 100


class GraphResult(Contract):
    """Graph objects and truncation only when the backend reports it."""

    entities: tuple[EntityRecord, ...]
    relations: tuple[RelationRecord, ...]
    truncated: bool | None = None


class ExportRequest(Contract):
    """Application-owned export destination and supported native format."""

    destination: NonEmpty
    format: NonEmpty
    include_vectors: bool = False


class Capabilities(Contract):
    """Version-bound operations, profiles and explicit implementation limits."""

    adapter_id: NonEmpty
    mechanism_version: NonEmpty
    operations: tuple[str, ...]
    profiles: dict[str, JSONObject]
    restrictions: JSONObject


class GraphRAGError(Exception):
    """Safe public error preserving the technical cause through chaining.

    Attributes:
        effects: Known absence, possibility or confirmation of effects.
        partial_result: Available public result, never a native instance.
        correlation_id: Optional diagnostic identity, not persistent idempotency.
    """

    def __init__(
        self,
        message: str,
        *,
        effects: Effects = "none",
        partial_result: Contract | None = None,
        correlation_id: str | None = None,
    ) -> None:
        """Construct an error without exposing provider credentials.

        Args:
            message: Safe public diagnostic.
            effects: Known native effects.
            partial_result: Public result available before failure.
            correlation_id: Optional diagnostic correlation.
        """
        super().__init__(message)
        self.effects = effects
        self.partial_result = partial_result
        self.correlation_id = correlation_id


class InvalidArgument(GraphRAGError):
    """Invalid input or unknown field."""


class UnsupportedCapability(GraphRAGError):
    """Known operation or option unavailable in this configuration."""


class AccessDenied(GraphRAGError):
    """Operation outside the application's authorization."""


class NotFound(GraphRAGError):
    """Read target confirmed absent."""


class Conflict(GraphRAGError):
    """Known identity, state or operation conflict."""


class RuntimeUnavailable(GraphRAGError):
    """Instance unopened, closing or closed."""


class BackendFailure(GraphRAGError):
    """Storage, model, processing or malformed-result failure."""


class Timeout(GraphRAGError):
    """Deadline exceeded without permission to retry unknown effects."""


class InsufficientProvenance(GraphRAGError):
    """Required evidence references unavailable."""


@runtime_checkable
class GraphRAGService(Protocol):
    """Core and capability operations implemented directly by an adapter."""

    async def open(self) -> None:
        """Initialize owned resources without modifying existing corpus data."""
        ...

    async def close(self) -> None:
        """Block new operations and release resources after active calls."""
        ...

    def get_capabilities(self) -> Capabilities:
        """Read local coverage without storage access."""
        ...

    async def ingest_documents(self, documents: list[DocumentInput]) -> IngestionResult:
        """Ingest supplied text and report known input outcomes."""
        ...

    async def get_document(self, document_id: str) -> DocumentRecord:
        """Read identity and state or raise NotFound."""
        ...

    async def get_document_status(self, document_id: str) -> DocumentStatus:
        """Read known processing state."""
        ...

    async def query_context(self, request: RetrievalRequest) -> RetrievalResult:
        """Retrieve context without generating a final answer."""
        ...

    async def delete_document(self, document_id: str) -> MutationResult:
        """Delegate native deletion and report known effects."""
        ...

    async def list_documents(self, request: PageRequest) -> Page[DocumentRecord]:
        """List documents using declared pagination and ordering."""
        ...

    async def get_document_content(self, document_id: str) -> str:
        """Return actual full text, not a summary."""
        ...

    async def list_document_chunks(self, document_id: str) -> Page[ChunkRecord]:
        """Read document chunk associations."""
        ...

    async def get_chunk(self, chunk_id: str) -> ChunkRecord:
        """Read stored chunk content."""
        ...

    async def enqueue_documents(
        self, documents: list[DocumentInput]
    ) -> IngestionResult:
        """Accept native pending work without launching a Crew worker."""
        ...

    async def process_pending_documents(self) -> MutationResult:
        """Process native pending corpus work."""
        ...

    async def get_processing_status(
        self,
        handle: ProcessingHandle | None = None,
    ) -> JSONObject:
        """Read native counts or tracking state."""
        ...

    async def ingest_chunks(
        self,
        document: DocumentInput,
        chunks: list[str],
    ) -> MutationResult:
        """Delegate supplied segmentation and native extraction."""
        ...

    async def ingest_graph(self, graph: GraphInput) -> MutationResult:
        """Delegate caller graph data without fictitious source documents."""
        ...

    async def query_data(self, request: RetrievalRequest) -> RetrievalDataResult:
        """Retrieve structured evidence from one execution."""
        ...

    async def prepare_prompt(self, request: GenerationRequest) -> PreparedPrompt:
        """Return the prompt exposed by the native mechanism."""
        ...

    async def generate_answer(self, request: GenerationRequest) -> GenerationResult:
        """Generate explicitly with same-execution evidence."""
        ...

    def stream_answer(self, request: GenerationRequest) -> AsyncIterator[StreamEvent]:
        """Stream real deltas and actual completion."""
        ...

    async def generate_text(
        self,
        prompt: str,
        instruction: str | None = None,
    ) -> GenerationResult:
        """Generate without retrieval or automatic fallback."""
        ...

    async def get_entity(self, entity_id: str) -> EntityRecord:
        """Read an entity by opaque identity."""
        ...

    async def get_relation(self, source: str, target: str) -> RelationRecord:
        """Read a relationship by known endpoints."""
        ...

    async def query_graph(self, request: GraphQuery) -> GraphResult:
        """Read a bounded subgraph."""
        ...

    async def list_graph_labels(self) -> Page[str]:
        """Read labels with honest completeness."""
        ...

    async def search_graph(self, query: str, limit: int) -> Page[str]:
        """Search native labels with a bounded result."""
        ...

    async def create_entity(self, entity: EntityRecord) -> MutationResult:
        """Delegate supported entity creation."""
        ...

    async def update_entity(
        self,
        entity_id: str,
        properties: JSONObject,
        *,
        allow_rename: bool = False,
    ) -> MutationResult:
        """Delegate explicit updates and authorized renaming."""
        ...

    async def delete_entity(self, entity_id: str) -> MutationResult:
        """Delegate deletion and native derived cleanup."""
        ...

    async def create_relation(self, relation: RelationRecord) -> MutationResult:
        """Delegate native relationship creation."""
        ...

    async def update_relation(
        self,
        source: str,
        target: str,
        properties: JSONObject,
    ) -> MutationResult:
        """Delegate native property updates."""
        ...

    async def delete_relation(self, source: str, target: str) -> MutationResult:
        """Delegate relationship deletion."""
        ...

    async def merge_entities(
        self,
        sources: list[str],
        target: str,
        policy: dict[str, str] | None = None,
        *,
        target_properties: JSONObject | None = None,
    ) -> MutationResult:
        """Consolidate natively; explicit target properties override merged values."""
        ...

    async def clear_cache(self) -> MutationResult:
        """Clear the declared native cache scope."""
        ...

    async def export_data(self, request: ExportRequest) -> MutationResult:
        """Delegate export in a declared native format."""
        ...

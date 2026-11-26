"""What the orchestration needs from the client corpus of the ``dossiers`` module (spec
``api-ai-squad-v4-rag-do-cliente``), implemented there by ``KnowledgeFacade`` and adapted in
the composition root.

The tenant is always the RUN's: the engine never lets the model, a body or a prompt choose
whose corpus is read (RAG-07).
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Final, Protocol
from uuid import UUID

from app.modules.orchestration.domain.challenge_context import AttachmentSummary

# The index state of a session's deliverable (spec ``api-ai-squad-v4-chat-do-entregavel-rag``,
# CHR-01, CHR-06, CHR-07): the values of the ``dossiers`` ``SessionIndexState``, as plain
# strings so the orchestration never imports that module.
MISSING: Final = "MISSING"
"""The run has no ``deliverable`` document of the tenant yet."""
PENDING: Final = "PENDING"
"""The document exists and its ingestion has not finished."""
READY: Final = "READY"
"""The document is chunked and embedded: it can be searched."""
FAILED: Final = "FAILED"
"""The ingestion of the document failed; :meth:`KnowledgeBase.reindex_session` retries it."""


@dataclass(frozen=True, slots=True)
class KnowledgePassage:
    chunk_id: str
    document_id: str
    title: str
    kind: str
    """``dossier``, ``attachment`` or ``deliverable``."""
    section_path: tuple[str, ...]
    content: str
    score: float


@dataclass(frozen=True, slots=True)
class SessionPassages:
    """The index state of a session's deliverable and, only when ``READY``, its passages that
    best answer a query, best first (CHR-01)."""

    state: str
    """One of ``MISSING``, ``PENDING``, ``READY`` or ``FAILED``."""
    passages: tuple[KnowledgePassage, ...] = ()


@dataclass(frozen=True, slots=True)
class SpacedPassages:
    """The lens search in its two spaces, never fused (ANX-44..48, D-11): the session's own
    attachments and the squad's dossiers, each best first. Neither holds a deliverable."""

    attachments: list[KnowledgePassage]
    dossiers: list[KnowledgePassage]


class KnowledgeBase(Protocol):
    async def search(
        self,
        query: str,
        *,
        tenant_id: str,
        session_attachment_ids: Sequence[UUID],
        shared_dossier_slugs: Sequence[str],
        top_k: int,
    ) -> SpacedPassages:
        """Two independent searches (D-11): the tenant's attachments among
        ``session_attachment_ids`` and the dossiers it sees (its own plus the shared ones
        among ``shared_dossier_slugs``); up to ``top_k`` passages in each. A space with
        nothing to read comes back empty (ANX-47)."""
        ...

    async def attachment_summaries(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[AttachmentSummary, ...]:
        """The session's attachments in the order of ``document_ids``, with their status and
        summary (ANX-07, ANX-53); any id that is not an attachment of the tenant is
        ``NotFoundError``."""
        ...

    async def index_session(
        self, *, tenant_id: str, run_id: UUID, title: str, content: str
    ) -> bool:
        """Index the outcome of a finished session; ``False`` when it already was."""
        ...

    async def check_attachments(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[UUID, ...]:
        """The ids, deduplicated, when every one is an attachment of the tenant; otherwise
        ``NotFoundError`` (RAG-02)."""
        ...

    async def session_passages(
        self, query: str, *, tenant_id: str, run_id: UUID
    ) -> SessionPassages:
        """The state of the ``deliverable`` document of ``run_id`` OF ``tenant_id`` and, when
        ``READY``, its best passages for ``query`` (top-K of ``KNOWLEDGE_TOP_K``). The search
        reads only that document: no other deliverable, attachment or dossier (D-1, CHR-05)."""
        ...

    async def reindex_session(self, *, tenant_id: str, run_id: UUID) -> bool:
        """Schedule the ingestion of the tenant's ``deliverable`` of ``run_id`` again when it
        ``FAILED`` (CHR-07); ``False`` (nothing done) in any other state."""
        ...

"""What the orchestration module needs from the ``dossiers`` module (implemented there by a
facade of its application layer). The dossier filter is mandatory in every call."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True, slots=True)
class RetrievedChunk:
    chunk_id: str
    dossier_id: int
    document_id: str
    section_path: tuple[str, ...]
    content: str
    score: float


@dataclass(frozen=True, slots=True)
class DossierSummary:
    id: int
    name: str
    ready: bool
    total_bytes: int
    total_tokens: int


class DossierRetriever(Protocol):
    async def retrieve(
        self, query: str, *, dossier_ids: Sequence[int], tenant_id: str, top_k: int
    ) -> list[RetrievedChunk]:
        """Best chunks for ``query`` restricted to ``dossier_ids`` (must not be empty)."""
        ...

    async def load_all(self, *, dossier_ids: Sequence[int], tenant_id: str) -> list[RetrievedChunk]:
        """Every chunk of the dossiers, in document order (small-dossier policy)."""
        ...


class DossierCatalog(Protocol):
    async def get_summaries(
        self, dossier_ids: Sequence[int], *, tenant_id: str
    ) -> list[DossierSummary]:
        """Summaries of the dossiers visible to the tenant; unknown ids are left out."""
        ...

"""In-memory implementation of the orchestration-side dossier ports
(``DossierRetriever`` and ``DossierCatalog``)."""

from collections.abc import Sequence
from dataclasses import dataclass, replace

from app.modules.orchestration.application.ports.outbound.dossiers import (
    DossierSummary,
    RetrievedChunk,
)
from app.shared.domain.errors import ValidationError


@dataclass
class _Dossier:
    summary: DossierSummary
    tenant_id: str | None
    chunks: list[RetrievedChunk]


class InMemoryDossierIndex:
    """Scores a chunk by how many query words it contains. Filtering by dossier is enforced."""

    def __init__(self) -> None:
        self.dossiers: dict[int, _Dossier] = {}
        self.queries: list[tuple[str, tuple[int, ...]]] = []

    def add_dossier(
        self,
        dossier_id: int,
        name: str,
        chunks: Sequence[str],
        *,
        tenant_id: str | None = None,
        ready: bool = True,
    ) -> None:
        built = [
            RetrievedChunk(
                chunk_id=f"d{dossier_id}-c{index}",
                dossier_id=dossier_id,
                document_id=f"doc-{dossier_id}",
                section_path=(name,),
                content=content,
                score=0.0,
            )
            for index, content in enumerate(chunks)
        ]
        total_bytes = sum(len(c.encode("utf-8")) for c in chunks)
        self.dossiers[dossier_id] = _Dossier(
            summary=DossierSummary(
                id=dossier_id,
                name=name,
                ready=ready,
                total_bytes=total_bytes,
                total_tokens=sum(-(-len(c) // 4) for c in chunks),
            ),
            tenant_id=tenant_id,
            chunks=built,
        )

    def _visible(self, dossier_ids: Sequence[int], tenant_id: str) -> list[_Dossier]:
        if not dossier_ids:
            raise ValidationError("dossier_ids must not be empty")
        return [
            d
            for dossier_id in dossier_ids
            if (d := self.dossiers.get(dossier_id)) is not None
            and (d.tenant_id is None or d.tenant_id == tenant_id)
        ]

    async def retrieve(
        self, query: str, *, dossier_ids: Sequence[int], tenant_id: str, top_k: int
    ) -> list[RetrievedChunk]:
        self.queries.append((query, tuple(dossier_ids)))
        words = {w for w in query.casefold().split() if w}
        scored = [
            replace(chunk, score=float(sum(w in chunk.content.casefold() for w in words)))
            for dossier in self._visible(dossier_ids, tenant_id)
            for chunk in dossier.chunks
        ]
        scored.sort(key=lambda c: (-c.score, c.chunk_id))
        return scored[:top_k]

    async def load_all(self, *, dossier_ids: Sequence[int], tenant_id: str) -> list[RetrievedChunk]:
        return [c for d in self._visible(dossier_ids, tenant_id) for c in d.chunks]

    async def get_summaries(
        self, dossier_ids: Sequence[int], *, tenant_id: str
    ) -> list[DossierSummary]:
        if not dossier_ids:
            return []
        return [d.summary for d in self._visible(dossier_ids, tenant_id)]

"""Adapts the dossiers facade to the orchestration ports.

The two modules are independent (import-linter), so the facade returns its own
``DossierPassage``/``DossierOverview`` and only the composition root, which sees both modules,
converts them into ``RetrievedChunk``/``DossierSummary``.
"""

from collections.abc import Sequence

from app.modules.dossiers.application.facade import (
    DossierOverview,
    DossierPassage,
    DossierRetrieverFacade,
)
from app.modules.orchestration.application.ports.outbound.dossiers import (
    DossierSummary,
    RetrievedChunk,
)


def _chunk(passage: DossierPassage) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=passage.chunk_id,
        dossier_id=passage.dossier_id,
        document_id=passage.document_id,
        section_path=passage.section_path,
        content=passage.content,
        score=passage.score,
    )


def _summary(overview: DossierOverview) -> DossierSummary:
    return DossierSummary(
        id=overview.id,
        name=overview.name,
        ready=overview.ready,
        total_bytes=overview.total_bytes,
        total_tokens=overview.total_tokens,
    )


class DossierPortsBridge:
    """Implements ``DossierRetriever`` and ``DossierCatalog`` on top of the facade."""

    def __init__(self, facade: DossierRetrieverFacade) -> None:
        self._facade = facade

    async def retrieve(
        self, query: str, *, dossier_ids: Sequence[int], tenant_id: str, top_k: int
    ) -> list[RetrievedChunk]:
        passages = await self._facade.retrieve(
            query, dossier_ids=dossier_ids, tenant_id=tenant_id, top_k=top_k
        )
        return [_chunk(p) for p in passages]

    async def load_all(self, *, dossier_ids: Sequence[int], tenant_id: str) -> list[RetrievedChunk]:
        passages = await self._facade.load_all(dossier_ids=dossier_ids, tenant_id=tenant_id)
        return [_chunk(p) for p in passages]

    async def get_summaries(
        self, dossier_ids: Sequence[int], *, tenant_id: str
    ) -> list[DossierSummary]:
        overviews = await self._facade.get_summaries(dossier_ids, tenant_id=tenant_id)
        return [_summary(o) for o in overviews]

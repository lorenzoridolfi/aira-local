"""Hybrid retrieval: vector (pgvector cosine) + full text (``portuguese`` tsvector), fused by
RRF, then reranked by the rerank provider. If the reranker fails, the RRF order is used.

Two entry points share the fusion: :meth:`HybridSearch.search` over given dossiers (the loop
engine and the dossier routes) and :meth:`HybridSearch.search_scope` over one client's corpus
(spec ``api-ai-squad-v4-rag-do-cliente``). The lens calls the latter once per space, the
session's attachments and the squad's dossiers, never fused (D-10/D-11).

The provider calls (query embedding and rerank) happen outside the database transaction.
"""

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from uuid import UUID

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.ports.providers import (
    EmbeddingGateway,
    EmbeddingInputType,
    Reranker,
    RerankerError,
)
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork, ScoredChunk
from app.modules.dossiers.application.rrf import reciprocal_rank_fusion
from app.modules.dossiers.domain.chunk import Chunk
from app.modules.dossiers.domain.dossier import require_dossier_ids
from app.modules.dossiers.domain.knowledge import KnowledgeScope
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import ValidationError

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class SearchHit:
    chunk: Chunk
    score: float
    """Rerank relevance; the RRF score when the reranker was unavailable."""


class HybridSearch:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        embeddings: EmbeddingGateway,
        reranker: Reranker,
        settings: DossierSettings,
    ) -> None:
        self._uow_factory = uow_factory
        self._embeddings = embeddings
        self._reranker = reranker
        self._settings = settings

    async def search(
        self, query: str, *, dossier_ids: Sequence[int], top_k: int
    ) -> list[SearchHit]:
        """``dossier_ids`` must already be checked for visibility by the caller."""
        ids = require_dossier_ids(dossier_ids)
        query = _checked(query, top_k)
        model = self._embeddings.model
        (query_vector,) = await self._embeddings.embed(
            [query], input_type=EmbeddingInputType.SEARCH_QUERY
        )
        async with self._uow_factory() as uow:
            by_vector = await uow.chunks.search_vector(
                query_vector,
                dossier_ids=ids,
                embedding_model=model,
                limit=self._settings.vector_candidates,
            )
            by_text = await uow.chunks.search_text(
                query,
                dossier_ids=ids,
                embedding_model=model,
                limit=self._settings.text_candidates,
            )

        return await self._fuse(query, [by_vector, by_text], top_k)

    async def search_scope(
        self, query: str, *, scope: KnowledgeScope, top_k: int
    ) -> list[SearchHit]:
        """The client corpus of ``scope`` (built by the caller from trusted data only)."""
        query = _checked(query, top_k)
        model = self._embeddings.model
        (query_vector,) = await self._embeddings.embed(
            [query], input_type=EmbeddingInputType.SEARCH_QUERY
        )
        async with self._uow_factory() as uow:
            by_vector = await uow.chunks.search_vector_in(
                query_vector,
                scope=scope,
                embedding_model=model,
                limit=self._settings.vector_candidates,
            )
            by_text = await uow.chunks.search_text_in(
                query,
                scope=scope,
                embedding_model=model,
                limit=self._settings.text_candidates,
            )
        return await self._fuse(query, [by_vector, by_text], top_k)

    async def _fuse(
        self, query: str, rankings: Sequence[Sequence[ScoredChunk]], top_k: int
    ) -> list[SearchHit]:
        chunks: dict[UUID, Chunk] = {s.chunk.id: s.chunk for r in rankings for s in r}
        fused = reciprocal_rank_fusion(
            [[s.chunk.id for s in ranking] for ranking in rankings],
            k=self._settings.rrf_k,
            limit=self._settings.fused_candidates,
        )
        candidates = [chunks[chunk_id] for chunk_id, _ in fused]
        if not candidates:
            return []

        try:
            ranked = await self._reranker.rerank(
                query, [c.content for c in candidates], top_n=min(top_k, len(candidates))
            )
        except RerankerError as error:
            logger.warning(
                "rerank_failed",
                extra={"error_type": type(error).__name__, "candidates": len(candidates)},
            )
            return [
                SearchHit(chunk=chunks[chunk_id], score=score) for chunk_id, score in fused[:top_k]
            ]
        return [SearchHit(chunk=candidates[r.index], score=r.score) for r in ranked]


def _checked(query: str, top_k: int) -> str:
    query = query.strip()
    if not query:
        raise ValidationError("query must not be empty")
    if top_k < 1:
        raise ValidationError("top_k must be at least 1")
    return query

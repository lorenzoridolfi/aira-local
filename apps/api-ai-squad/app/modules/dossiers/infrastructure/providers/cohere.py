"""Cohere Embed and Rerank adapters (SDK ``cohere``, ``AsyncClientV2``).

Nothing from the SDK leaves this module: every provider failure is wrapped in
``EmbeddingError``/``RerankerError`` (the application relies on that to fall back), and only
the exception type is logged, never texts or queries.

The API key is a callable so a rotated secret is picked up without restarting.
"""

import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass

import httpx
from cohere import AsyncClientV2

from app.modules.dossiers.application.ports.providers import (
    EmbeddingError,
    EmbeddingInputType,
    RerankerError,
    RerankResult,
)
from app.modules.dossiers.domain.chunk import Embedding

logger = logging.getLogger(__name__)

type ApiKeyProvider = Callable[[], str]

MAX_TEXTS_PER_EMBED_CALL = 96
"""Limit of the Cohere Embed API per request."""


@dataclass(frozen=True, slots=True)
class CohereConfig:
    embed_model: str
    rerank_model: str
    dimensions: int
    timeout_seconds: float = 30.0
    max_retries: int = 2
    base_url: str | None = None


def create_cohere_client(
    config: CohereConfig,
    *,
    api_key: ApiKeyProvider,
    http_client: httpx.AsyncClient | None = None,
) -> AsyncClientV2:
    return AsyncClientV2(
        api_key=api_key,
        base_url=config.base_url or "https://api.cohere.com",
        timeout=config.timeout_seconds,
        max_retries=config.max_retries,
        httpx_client=http_client,
        log_warning_experimental_features=False,
    )


class CohereEmbeddingGateway:
    def __init__(
        self,
        client: AsyncClientV2,
        *,
        model: str,
        dimensions: int,
        batch_size: int = MAX_TEXTS_PER_EMBED_CALL,
    ) -> None:
        self._client = client
        self._model = model
        self._dimensions = dimensions
        self._batch_size = min(batch_size, MAX_TEXTS_PER_EMBED_CALL)

    @property
    def model(self) -> str:
        return self._model

    async def embed(
        self, texts: Sequence[str], *, input_type: EmbeddingInputType
    ) -> list[Embedding]:
        vectors: list[Embedding] = []
        for start in range(0, len(texts), self._batch_size):
            vectors.extend(
                await self._embed_batch(texts[start : start + self._batch_size], input_type)
            )
        return vectors

    async def _embed_batch(
        self, texts: Sequence[str], input_type: EmbeddingInputType
    ) -> list[Embedding]:
        try:
            response = await self._client.embed(
                model=self._model,
                input_type=input_type.value,
                texts=list(texts),
                embedding_types=["float"],
                # embed-v4.0 answers 1536 by default; the pgvector column is EMBEDDING_DIMENSIONS.
                output_dimension=self._dimensions,
            )
        except Exception as error:
            logger.warning("embedding_failed", extra={"error_type": type(error).__name__})
            raise EmbeddingError(type(error).__name__) from error
        floats = response.embeddings.float_
        if floats is None or len(floats) != len(texts):
            raise EmbeddingError("embedding response does not match the request")
        vectors = [tuple(float(v) for v in vector) for vector in floats]
        if any(len(vector) != self._dimensions for vector in vectors):
            raise EmbeddingError(
                f"embedding model {self._model} does not return {self._dimensions} dimensions"
            )
        return vectors


class CohereReranker:
    def __init__(self, client: AsyncClientV2, *, model: str) -> None:
        self._client = client
        self._model = model

    async def rerank(
        self, query: str, documents: Sequence[str], *, top_n: int
    ) -> list[RerankResult]:
        if not documents:
            return []
        try:
            response = await self._client.rerank(
                model=self._model,
                query=query,
                documents=list(documents),
                top_n=min(top_n, len(documents)),
            )
        except Exception as error:
            logger.warning("rerank_request_failed", extra={"error_type": type(error).__name__})
            raise RerankerError(type(error).__name__) from error
        results = [
            RerankResult(index=item.index, score=float(item.relevance_score))
            for item in response.results
            if 0 <= item.index < len(documents)
        ]
        results.sort(key=lambda r: (-r.score, r.index))
        return results[:top_n]

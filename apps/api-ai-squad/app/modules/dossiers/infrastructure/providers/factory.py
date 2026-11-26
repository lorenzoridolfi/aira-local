"""Selects the search providers by ``SEARCH_PROVIDER`` (``cohere`` | ``fake``).

Receives plain values from the composition root: infrastructure never imports ``Settings``.
"""

from dataclasses import dataclass

import httpx

from app.modules.dossiers.application.ports.providers import EmbeddingGateway, Reranker
from app.modules.dossiers.infrastructure.providers.cohere import (
    ApiKeyProvider,
    CohereConfig,
    CohereEmbeddingGateway,
    CohereReranker,
    create_cohere_client,
)
from app.modules.dossiers.infrastructure.providers.fake import (
    HashEmbeddingGateway,
    PassThroughReranker,
)

COHERE = "cohere"
FAKE = "fake"


@dataclass(frozen=True, slots=True)
class SearchProviders:
    embeddings: EmbeddingGateway
    reranker: Reranker


def build_search_providers(
    provider: str,
    *,
    dimensions: int,
    cohere: CohereConfig | None = None,
    api_key: ApiKeyProvider | None = None,
    embed_batch_size: int = 96,
    http_client: httpx.AsyncClient | None = None,
) -> SearchProviders:
    if provider == FAKE:
        return SearchProviders(
            embeddings=HashEmbeddingGateway(dimensions=dimensions),
            reranker=PassThroughReranker(),
        )
    if provider == COHERE:
        if cohere is None or api_key is None:
            raise ValueError("cohere provider requires its configuration and an API key")
        client = create_cohere_client(cohere, api_key=api_key, http_client=http_client)
        return SearchProviders(
            embeddings=CohereEmbeddingGateway(
                client,
                model=cohere.embed_model,
                dimensions=cohere.dimensions,
                batch_size=embed_batch_size,
            ),
            reranker=CohereReranker(client, model=cohere.rerank_model),
        )
    raise ValueError(f"unknown search provider: {provider!r}")

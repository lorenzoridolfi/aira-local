"""Smoke test against the real Cohere API (``-m external``; off by default).

Needs ``COHERE_API_KEY``, ``COHERE_EMBED_MODEL``, ``COHERE_RERANK_MODEL`` and
``EMBEDDING_DIMENSIONS``; skipped when any is missing.
"""

import os

import pytest

from app.modules.dossiers.application.ports.providers import EmbeddingInputType
from app.modules.dossiers.infrastructure.providers.cohere import (
    CohereConfig,
    CohereEmbeddingGateway,
    CohereReranker,
    create_cohere_client,
)

pytestmark = pytest.mark.external

_REQUIRED = ("COHERE_API_KEY", "COHERE_EMBED_MODEL", "COHERE_RERANK_MODEL", "EMBEDDING_DIMENSIONS")


@pytest.fixture
def config() -> CohereConfig:
    missing = [name for name in _REQUIRED if not os.environ.get(name)]
    if missing:
        pytest.skip(f"missing {', '.join(missing)}")
    return CohereConfig(
        embed_model=os.environ["COHERE_EMBED_MODEL"],
        rerank_model=os.environ["COHERE_RERANK_MODEL"],
        dimensions=int(os.environ["EMBEDDING_DIMENSIONS"]),
    )


async def test_embed_and_rerank(config: CohereConfig) -> None:
    key = os.environ["COHERE_API_KEY"]
    client = create_cohere_client(config, api_key=lambda: key)
    embeddings = CohereEmbeddingGateway(
        client, model=config.embed_model, dimensions=config.dimensions
    )
    reranker = CohereReranker(client, model=config.rerank_model)

    vectors = await embeddings.embed(
        ["juros do crédito consignado"], input_type=EmbeddingInputType.SEARCH_DOCUMENT
    )
    ranked = await reranker.rerank(
        "taxa de juros", ["receita de bolo", "juros do crédito consignado"], top_n=1
    )

    assert len(vectors[0]) == config.dimensions
    assert ranked[0].index == 1

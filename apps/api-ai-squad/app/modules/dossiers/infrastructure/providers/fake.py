"""Local providers for ``SEARCH_PROVIDER=fake``: no network, no cost, deterministic.

The embedding is a unit vector derived from the SHA-256 of the text (same text, same vector),
so the vector search finds exact repeats and the full-text search does the rest. The
reranker keeps the fused order it receives.
"""

import hashlib
import math
from collections.abc import Sequence

from app.modules.dossiers.application.ports.providers import EmbeddingInputType, RerankResult
from app.modules.dossiers.domain.chunk import Embedding

FAKE_EMBED_MODEL = "fake-hash-embed-v1"


def hash_embedding(text: str, dimensions: int) -> Embedding:
    values: list[float] = []
    counter = 0
    while len(values) < dimensions:
        digest = hashlib.sha256(f"{counter}:{text}".encode()).digest()
        values.extend((byte - 127.5) / 127.5 for byte in digest)
        counter += 1
    vector = values[:dimensions]
    norm = math.sqrt(sum(v * v for v in vector)) or 1.0
    return tuple(v / norm for v in vector)


class HashEmbeddingGateway:
    def __init__(self, *, dimensions: int, model: str = FAKE_EMBED_MODEL) -> None:
        self._dimensions = dimensions
        self._model = model

    @property
    def model(self) -> str:
        return self._model

    async def embed(
        self, texts: Sequence[str], *, input_type: EmbeddingInputType
    ) -> list[Embedding]:
        return [hash_embedding(text, self._dimensions) for text in texts]


class PassThroughReranker:
    """Keeps the incoming (RRF) order; scores decrease with the position."""

    async def rerank(
        self, query: str, documents: Sequence[str], *, top_n: int
    ) -> list[RerankResult]:
        count = min(top_n, len(documents))
        return [RerankResult(index=i, score=1.0 / (i + 1)) for i in range(count)]

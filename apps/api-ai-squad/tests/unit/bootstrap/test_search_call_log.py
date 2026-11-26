"""Embedding and rerank calls in the call log (spec CLT-02, CLT-03, CLT-04)."""

from collections.abc import Sequence
from datetime import UTC, datetime

import pytest

from app.bootstrap.search_call_log import CallLoggingEmbeddingGateway, CallLoggingReranker
from app.modules.dossiers.application.ports.providers import (
    EmbeddingError,
    EmbeddingInputType,
    RerankResult,
)
from app.modules.dossiers.domain.chunk import Embedding
from app.modules.dossiers.infrastructure.providers.fake import (
    HashEmbeddingGateway,
    PassThroughReranker,
)
from app.shared.application.llm_call_context import call_context
from app.shared.application.llm_usage import usage_scope
from tests.fakes.call_log import RecordingCallRecorder

NOW = datetime(2026, 10, 26, 12, 0, tzinfo=UTC)
RUN = "0199f0aa-0000-7000-8000-000000000001"


class _FailingEmbeddings:
    model = "embed-v4.0"

    async def embed(
        self, texts: Sequence[str], *, input_type: EmbeddingInputType
    ) -> list[Embedding]:
        raise EmbeddingError("TooManyRequestsError")


async def test_an_embedding_call_is_recorded_without_the_vectors() -> None:
    recorder = RecordingCallRecorder()
    inner = HashEmbeddingGateway(dimensions=8)
    gateway = CallLoggingEmbeddingGateway(inner, recorder, clock=lambda: NOW)

    with usage_scope(tenant_id="t1", correlation_id=RUN), call_context(run_id=RUN):
        vectors = await gateway.embed(["mercado"], input_type=EmbeddingInputType.SEARCH_QUERY)

    assert len(vectors) == 1
    assert gateway.model == inner.model
    (entry,) = recorder.entries
    assert entry.call_role == "embedding" and entry.operation == "squad_embedding"
    assert entry.purpose == "Gerar embeddings para a busca no conhecimento — consulta"
    assert entry.model == inner.model
    assert entry.input == [{"role": "search_query", "content": "mercado"}]
    assert entry.prompt == "### search_query\nmercado"
    assert entry.request_meta == {"input_type": "search_query", "texts": 1}
    assert entry.output == {"json": {"vectors": 1, "dimensions": 8}}
    assert (entry.tenant_id, entry.run_id, entry.status) == ("t1", RUN, "ok")
    assert entry.created_at == NOW


async def test_a_failed_embedding_is_recorded_and_reraised() -> None:
    recorder = RecordingCallRecorder()
    gateway = CallLoggingEmbeddingGateway(_FailingEmbeddings(), recorder)

    with pytest.raises(EmbeddingError):
        await gateway.embed(["doc"], input_type=EmbeddingInputType.SEARCH_DOCUMENT)

    (entry,) = recorder.entries
    assert entry.status == "error" and entry.output is None
    assert entry.error == "EmbeddingError: TooManyRequestsError"
    assert entry.purpose.endswith(" — documentos")
    assert entry.tenant_id == "unscoped"


class _FailingReranker:
    async def rerank(
        self, query: str, documents: Sequence[str], *, top_n: int
    ) -> list[RerankResult]:
        raise RuntimeError("down")


async def test_a_rerank_call_is_recorded_with_the_ranking() -> None:
    recorder = RecordingCallRecorder()
    reranker = CallLoggingReranker(
        PassThroughReranker(), recorder, model="rerank-v3.5", clock=lambda: NOW
    )

    results = await reranker.rerank("mercado", ["a", "b"], top_n=1)

    (entry,) = recorder.entries
    assert entry.call_role == "rerank" and entry.operation == "squad_rerank"
    assert entry.model == "rerank-v3.5"
    assert entry.input == [
        {"role": "query", "content": "mercado"},
        {"role": "document", "content": "a"},
        {"role": "document", "content": "b"},
    ]
    assert entry.request_meta == {"top_n": 1, "documents": 2}
    assert entry.output == {"json": [{"index": r.index, "score": r.score} for r in results]}


async def test_a_failed_rerank_is_recorded_and_reraised() -> None:
    recorder = RecordingCallRecorder()
    reranker = CallLoggingReranker(_FailingReranker(), recorder, model="rerank-v3.5")

    with pytest.raises(RuntimeError):
        await reranker.rerank("q", ["a"], top_n=1)

    (entry,) = recorder.entries
    assert entry.status == "error" and entry.error == "RuntimeError: down"

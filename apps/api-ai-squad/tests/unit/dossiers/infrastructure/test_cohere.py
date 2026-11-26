"""T26: Cohere adapters against a mocked HTTP transport (no network)."""

import json
import logging
from collections.abc import Callable

import httpx
import pytest

from app.modules.dossiers.application.ports.providers import (
    EmbeddingError,
    EmbeddingGateway,
    EmbeddingInputType,
    Reranker,
    RerankerError,
)
from app.modules.dossiers.infrastructure.providers.cohere import (
    CohereConfig,
    CohereEmbeddingGateway,
    CohereReranker,
    create_cohere_client,
)
from app.modules.dossiers.infrastructure.providers.factory import build_search_providers
from app.modules.dossiers.infrastructure.providers.fake import (
    FAKE_EMBED_MODEL,
    HashEmbeddingGateway,
    PassThroughReranker,
)

DIMS = 4
CONFIG = CohereConfig(
    embed_model="embed-multilingual-v3.0",
    rerank_model="rerank-v3.5",
    dimensions=DIMS,
    max_retries=0,
    base_url="https://cohere.test",
)

type Handler = Callable[[httpx.Request], httpx.Response]


class Recorder:
    def __init__(self, handler: Handler) -> None:
        self.handler = handler
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return self.handler(request)

    def bodies(self) -> list[dict[str, object]]:
        return [json.loads(r.content) for r in self.requests]


def _embed_ok(request: httpx.Request) -> httpx.Response:
    texts = json.loads(request.content)["texts"]
    vectors = [[float(len(t)), 0.0, 0.0, 1.0] for t in texts]
    return httpx.Response(
        200,
        json={
            "id": "e1",
            "response_type": "embeddings_by_type",
            "embeddings": {"float": vectors},
            "texts": texts,
        },
    )


def _clients(handler: Handler) -> tuple[CohereEmbeddingGateway, CohereReranker, Recorder]:
    recorder = Recorder(handler)
    http = httpx.AsyncClient(transport=httpx.MockTransport(recorder))
    client = create_cohere_client(CONFIG, api_key=lambda: "test-key", http_client=http)
    embeddings = CohereEmbeddingGateway(
        client, model=CONFIG.embed_model, dimensions=DIMS, batch_size=2
    )
    return embeddings, CohereReranker(client, model=CONFIG.rerank_model), recorder


def test_adapters_satisfy_the_ports() -> None:
    embeddings, reranker, _ = _clients(_embed_ok)
    as_port: tuple[EmbeddingGateway, Reranker] = (embeddings, reranker)
    fakes: tuple[EmbeddingGateway, Reranker] = (
        HashEmbeddingGateway(dimensions=DIMS),
        PassThroughReranker(),
    )
    assert as_port and fakes


async def test_embed_sends_model_input_type_and_float_in_batches() -> None:
    embeddings, _, recorder = _clients(_embed_ok)

    vectors = await embeddings.embed(
        ["a", "bb", "ccc"], input_type=EmbeddingInputType.SEARCH_DOCUMENT
    )

    assert vectors == [(1.0, 0.0, 0.0, 1.0), (2.0, 0.0, 0.0, 1.0), (3.0, 0.0, 0.0, 1.0)]
    assert [r.url.path for r in recorder.requests] == ["/v2/embed", "/v2/embed"]
    bodies = recorder.bodies()
    assert [b["texts"] for b in bodies] == [["a", "bb"], ["ccc"]]
    assert {b["model"] for b in bodies} == {CONFIG.embed_model}
    assert {b["input_type"] for b in bodies} == {"search_document"}
    assert all(b["embedding_types"] == ["float"] for b in bodies)
    assert {b["output_dimension"] for b in bodies} == {CONFIG.dimensions}
    assert recorder.requests[0].headers["authorization"] == "Bearer test-key"


async def test_query_uses_search_query_input_type() -> None:
    embeddings, _, recorder = _clients(_embed_ok)
    await embeddings.embed(["q"], input_type=EmbeddingInputType.SEARCH_QUERY)
    assert recorder.bodies()[0]["input_type"] == "search_query"


async def test_api_key_is_read_on_every_call_for_rotation() -> None:
    keys = iter(["key-1", "key-2"])
    recorder = Recorder(_embed_ok)
    http = httpx.AsyncClient(transport=httpx.MockTransport(recorder))
    client = create_cohere_client(CONFIG, api_key=lambda: next(keys), http_client=http)
    gateway = CohereEmbeddingGateway(client, model=CONFIG.embed_model, dimensions=DIMS)

    await gateway.embed(["a"], input_type=EmbeddingInputType.SEARCH_QUERY)
    await gateway.embed(["b"], input_type=EmbeddingInputType.SEARCH_QUERY)

    assert [r.headers["authorization"] for r in recorder.requests] == [
        "Bearer key-1",
        "Bearer key-2",
    ]


async def test_provider_error_is_wrapped_and_logs_no_content(
    caplog: pytest.LogCaptureFixture,
) -> None:
    embeddings, _, _ = _clients(lambda _: httpx.Response(500, json={"message": "boom"}))
    caplog.set_level(logging.DEBUG)

    with pytest.raises(EmbeddingError):
        await embeddings.embed(["segredo do dossiê"], input_type=EmbeddingInputType.SEARCH_QUERY)

    assert "segredo" not in caplog.text


async def test_transport_error_is_wrapped() -> None:
    def fail(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("timeout")

    embeddings, reranker, _ = _clients(fail)
    with pytest.raises(EmbeddingError):
        await embeddings.embed(["a"], input_type=EmbeddingInputType.SEARCH_QUERY)
    with pytest.raises(RerankerError):
        await reranker.rerank("q", ["a"], top_n=1)


async def test_wrong_dimension_is_refused() -> None:
    def three_dims(request: httpx.Request) -> httpx.Response:
        texts = json.loads(request.content)["texts"]
        return httpx.Response(
            200, json={"id": "e", "embeddings": {"float": [[0.1, 0.2, 0.3] for _ in texts]}}
        )

    embeddings, _, _ = _clients(three_dims)
    with pytest.raises(EmbeddingError, match="dimensions"):
        await embeddings.embed(["a"], input_type=EmbeddingInputType.SEARCH_DOCUMENT)


async def test_missing_float_embeddings_is_an_error() -> None:
    embeddings, _, _ = _clients(lambda _: httpx.Response(200, json={"id": "e", "embeddings": {}}))
    with pytest.raises(EmbeddingError):
        await embeddings.embed(["a"], input_type=EmbeddingInputType.SEARCH_DOCUMENT)


async def test_rerank_returns_best_first_and_sends_top_n() -> None:
    def rerank(_: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "id": "r",
                "results": [
                    {"index": 2, "relevance_score": 0.4},
                    {"index": 0, "relevance_score": 0.9},
                    {"index": 7, "relevance_score": 0.99},
                ],
            },
        )

    _, reranker, recorder = _clients(rerank)

    results = await reranker.rerank("juros", ["a", "b", "c"], top_n=5)

    assert [(r.index, r.score) for r in results] == [(0, 0.9), (2, 0.4)]
    body = recorder.bodies()[0]
    assert recorder.requests[0].url.path == "/v2/rerank"
    assert body == {
        "model": CONFIG.rerank_model,
        "query": "juros",
        "documents": ["a", "b", "c"],
        "top_n": 3,
    }


async def test_rerank_error_is_wrapped() -> None:
    _, reranker, _ = _clients(lambda _: httpx.Response(429, json={"message": "slow down"}))
    with pytest.raises(RerankerError):
        await reranker.rerank("q", ["a"], top_n=1)


async def test_rerank_of_nothing_skips_the_call() -> None:
    _, reranker, recorder = _clients(_embed_ok)
    assert await reranker.rerank("q", [], top_n=3) == []
    assert recorder.requests == []


async def test_fake_providers_are_deterministic() -> None:
    gateway = HashEmbeddingGateway(dimensions=8)
    first = await gateway.embed(["x", "y"], input_type=EmbeddingInputType.SEARCH_DOCUMENT)
    second = await gateway.embed(["x"], input_type=EmbeddingInputType.SEARCH_QUERY)
    assert first[0] == second[0]
    assert first[0] != first[1]
    assert len(first[0]) == 8
    assert gateway.model == FAKE_EMBED_MODEL
    ranked = await PassThroughReranker().rerank("q", ["a", "b", "c"], top_n=2)
    assert [r.index for r in ranked] == [0, 1]


def test_factory_selects_providers() -> None:
    fake = build_search_providers("fake", dimensions=DIMS)
    assert isinstance(fake.embeddings, HashEmbeddingGateway)
    assert isinstance(fake.reranker, PassThroughReranker)

    real = build_search_providers(
        "cohere", dimensions=DIMS, cohere=CONFIG, api_key=lambda: "k", embed_batch_size=500
    )
    assert isinstance(real.embeddings, CohereEmbeddingGateway)
    assert isinstance(real.reranker, CohereReranker)
    assert real.embeddings.model == CONFIG.embed_model

    with pytest.raises(ValueError, match="requires"):
        build_search_providers("cohere", dimensions=DIMS)
    with pytest.raises(ValueError, match="unknown"):
        build_search_providers("other", dimensions=DIMS)

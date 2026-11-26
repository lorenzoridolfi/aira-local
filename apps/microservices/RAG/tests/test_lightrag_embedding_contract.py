"""Exercise the public RAG API with standard embeddings and real BGE-M3 vectors."""

import asyncio
from dataclasses import replace

import pytest
from langchain_ollama import OllamaEmbeddings
from test_lightrag_adapter import config as config

from domain.rag_and_graph import ChunkRecord, GraphInput, RetrievalRequest
from infrastructure.configuration import load_configuration
from infrastructure.lightrag_adapter import LightRAGAdapter, LightRAGConfig


@pytest.mark.integration
def test_standard_embedding_provider_indexes_and_recovers_real_chunks(
    config: LightRAGConfig,
    request: pytest.FixtureRequest,
) -> None:
    """A list-returning real provider must work through ingestion and retrieval."""
    providers = load_configuration(
        request.config.getoption("rag_config"),
        overrides=tuple(request.config.getoption("config_override")),
        configuration_path=request.config.getoption("hydra_config_dir"),
    )
    embedding = OllamaEmbeddings(
        model=providers.embedding.model,
        base_url=providers.embedding.endpoint,
        dimensions=providers.embedding.dimension,
        client_kwargs={"timeout": providers.embedding.timeout_seconds},
    )
    source = (
        "A API de pedidos deve coletar ocupação, limite e fila do pool PostgreSQL "
        "quando houver timeout ao adquirir conexões."
    )

    async def run() -> None:
        """Persist and retrieve through the same public API used by consumers."""
        provider_vectors = await embedding.aembed_documents([source])
        assert isinstance(provider_vectors, list)
        assert len(provider_vectors[0]) == providers.embedding.dimension == 1024
        adapter = LightRAGAdapter(
            replace(
                config,
                embedding=embedding.aembed_documents,
                profiles={"padrao": {"mode": "naive", "enable_rerank": False}},
            )
        )
        await adapter.open()
        try:
            result = await adapter.ingest_graph(
                GraphInput(
                    chunks=(
                        ChunkRecord(
                            chunk_id="standard-embedding-source",
                            text=source,
                            attributes={"file_path": "runbook-api-pedidos"},
                        ),
                    )
                )
            )
            assert result.outcome == "completed"
            recovered = await adapter.query_data(
                RetrievalRequest(query="O que observar no pool quando há timeout?")
            )
            assert recovered.status == "ready"
            assert any(chunk.text == source for chunk in recovered.chunks)
        finally:
            await adapter.close()

    asyncio.run(run())

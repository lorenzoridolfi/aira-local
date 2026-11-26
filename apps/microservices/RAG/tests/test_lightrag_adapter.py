"""Exercise the public LightRAG adapter against real PostgreSQL and providers.

Configuration is required explicitly; missing dependencies fail rather than skip.
Test corpora have unique workspaces. Deletion scenarios remove only their own
fixture records; directories and unrelated corpora are retained.
"""

import ast
import asyncio
import csv
import io
import tempfile
import time
from collections.abc import AsyncIterator, Callable
from dataclasses import replace
from pathlib import Path
from uuid import uuid4

import numpy as np
import pytest
from fakes import ModelRequestDump, QueuedStep, ResponseQueue, ScriptedChatModel
from langchain_core.messages import AIMessage
from langchain_ollama import OllamaEmbeddings
from live_support import ACTIVE_EVIDENCE
from lightrag import LightRAG
from lightrag.constants import GRAPH_FIELD_SEP
from lightrag.kg.postgres_impl import ClientManager
from lightrag.prompt import PROMPTS
from lightrag.utils import compute_mdhash_id

from domain.rag_and_graph import (
    BackendFailure,
    ChunkRecord,
    Conflict,
    DocumentInput,
    EntityRecord,
    ExportRequest,
    GenerationRequest,
    GraphInput,
    GraphQuery,
    GraphRAGService,
    InvalidArgument,
    KnowledgeScope,
    NotFound,
    PageRequest,
    RelationRecord,
    RetrievalRequest,
    RuntimeUnavailable,
    SourceOrigin,
    Timeout,
    UnsupportedCapability,
)
from infrastructure.configuration import load_configuration
from infrastructure.lightrag_adapter import (
    OPERATIONS,
    LightRAGAdapter,
    LightRAGConfig,
    configured_model,
    configured_postgres,
)
from services.agent_knowledge import tenant_workspace

TEXT = (
    "Aurora January demand is 120 units and capacity is 100 units. "
    "Aurora February demand is 150 units and capacity is 160 units. "
    "Compare each month separately; February surplus does not cancel January deficit."
)

pytestmark = pytest.mark.integration


def test_real_rag_generation_uses_existing_queued_llm(config: LightRAGConfig) -> None:
    """Use real storage, embeddings and retrieval with the project's queued LLM."""

    async def run() -> None:
        """Require retrieved evidence in the model request and consume one answer."""
        question = "What is the queued workshop capacity?"
        source = "The queued workshop has capacity for 47 units per day."

        def answer(request: ModelRequestDump) -> AIMessage:
            """Validate the real RAG prompt before supplying the planned answer."""
            messages = request["messages"]
            assert messages[-1]["content"] == question
            assert any(source in message["content"] for message in messages)
            return AIMessage(content="The workshop capacity is 47 units per day.")

        queue = ResponseQueue("rag", [QueuedStep("grounded-answer", answer)])
        model = ScriptedChatModel(messages=queue, disable_streaming=True)

        async def queued_model(
            prompt: str,
            system_prompt: str | None = None,
            history_messages: list[dict[str, str]] | None = None,
            **kwargs: object,
        ) -> str:
            """Adapt the callback signature, preserving the model queue."""
            messages = []
            if system_prompt is not None:
                messages.append({"role": "system", "content": system_prompt})
            messages.extend(history_messages or [])
            messages.append({"role": "user", "content": prompt})
            result = await model.ainvoke(messages)
            assert isinstance(result.content, str)
            return result.content

        adapter = LightRAGAdapter(
            replace(
                config,
                language_model=queued_model,
                profiles={"padrao": {"mode": "naive", "enable_rerank": False}},
            )
        )
        await adapter.open()
        try:
            await adapter.ingest_graph(
                GraphInput(
                    chunks=(
                        ChunkRecord(
                            chunk_id="queued-source",
                            text=source,
                            attributes={"file_path": "queued-source.txt"},
                        ),
                    )
                )
            )
            request = GenerationRequest(
                retrieval=RetrievalRequest(
                    query=question,
                    reference_policy="required",
                )
            )
            prepared = await adapter.prepare_prompt(request)
            assert source in prepared.text
            assert queue.remaining == ("grounded-answer",)
            result = await adapter.generate_answer(request)
            assert result.response == "The workshop capacity is 47 units per day."
            assert [chunk.text for chunk in result.retrieval.chunks] == [source]
            assert [ref.location for ref in result.references] == ["queued-source.txt"]
            assert queue.consumed == ["grounded-answer"]
            assert queue.remaining == ()
            assert len(model.received_requests) == 1
        finally:
            await adapter.close()

    asyncio.run(run())


@pytest.fixture
def config(request: pytest.FixtureRequest) -> LightRAGConfig:
    """Require real providers and construct an isolated PostgreSQL corpus."""
    path = request.config.getoption("--rag-config")
    if not path:
        raise ValueError(
            "Provide --rag-config=crew and explicit --config-override values."
        )
    providers = load_configuration(
        path,
        overrides=tuple(request.config.getoption("--config-override")),
        configuration_path=request.config.getoption("hydra_config_dir"),
    )
    timeout = providers.model.timeout_seconds
    dimension = providers.embedding.dimension
    embedding_provider = OllamaEmbeddings(
        model=providers.embedding.model,
        base_url=providers.embedding.endpoint,
        dimensions=dimension,
        client_kwargs={"timeout": providers.embedding.timeout_seconds},
    )
    workspace = f"adapter-postgres-{uuid4()}"
    providers.storage.working_dir.mkdir(parents=True, exist_ok=True)
    directory = Path(
        tempfile.mkdtemp(prefix="adapter-postgres-", dir=providers.storage.working_dir)
    )

    async def embedding(texts: list[str]) -> np.ndarray:
        """Call the real embedding provider without depending on experiments."""
        vectors = np.asarray(
            await embedding_provider.aembed_documents(texts),
            dtype=np.float32,
        )
        if vectors.shape != (len(texts), dimension) or not np.isfinite(vectors).all():
            raise ValueError("Embedding response has invalid dimensions or values.")
        return vectors

    async def forbidden_model(*args: object, **kwargs: object) -> str:
        """Keep unmarked integration tests from accidentally consuming LLM tokens."""
        raise AssertionError("This test must replace the model or use real_llm.")

    return LightRAGConfig(
        scope=KnowledgeScope(corpus_id=workspace),
        workspace=workspace,
        working_dir=directory,
        language_model=(
            ACTIVE_EVIDENCE.get().native(configured_model(providers))
            if request.node.get_closest_marker("real_llm")
            else forbidden_model
        ),
        embedding=embedding,
        embedding_dimension=dimension,
        embedding_model=providers.embedding.model,
        embedding_max_tokens=providers.embedding.max_tokens,
        model_name=providers.model.name,
        close_timeout=timeout,
        postgres=configured_postgres(providers),
        options=providers.rag.options,
        profiles=providers.rag.profiles,
    )


async def publish(adapter: LightRAGAdapter) -> None:
    """Publish a unique source through real extraction and PostgreSQL storage."""
    result = await adapter.ingest_documents(
        [
            DocumentInput(
                document_id="aurora",
                content=TEXT,
                origin=SourceOrigin(location="aurora.txt"),
            )
        ]
    )
    assert result.items[0].document_id == "aurora"
    assert result.items[0].state == "ready"


def test_coverage_and_invalid_configuration(config: LightRAGConfig) -> None:
    """Validate capabilities without replacing the native implementation."""
    adapter = LightRAGAdapter(config)
    assert isinstance(adapter, GraphRAGService)
    assert adapter.get_capabilities().operations == OPERATIONS
    with pytest.raises(InvalidArgument):
        LightRAGAdapter(replace(config, options={"nonexistent_option": True}))


def test_required_graph_descriptions_fail_before_storage(
    config: LightRAGConfig,
) -> None:
    """Reject missing native requirements without writing graph records."""

    async def run() -> None:
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            before = await adapter.list_graph_labels()
            with pytest.raises(InvalidArgument):
                await adapter.create_entity(EntityRecord(entity_id="A", name="A"))
            with pytest.raises(InvalidArgument):
                await adapter.create_relation(RelationRecord(source="A", target="B"))
            assert await adapter.list_graph_labels() == before
        finally:
            await adapter.close()

    asyncio.run(run())


@pytest.mark.parametrize(
    "strategy,field,first,second,expected",
    [
        ("concatenate", "description", "alpha", "beta", f"alpha{GRAPH_FIELD_SEP}beta"),
        ("keep_first", "description", "alpha", "beta", "alpha"),
        ("keep_last", "description", "alpha", "beta", "beta"),
        (
            "join_unique",
            "description",
            f"alpha{GRAPH_FIELD_SEP}beta",
            "beta",
            f"alpha{GRAPH_FIELD_SEP}beta",
        ),
        (
            "join_unique_comma",
            "description",
            "alpha, beta",
            "beta,gamma",
            "alpha,beta,gamma",
        ),
        ("max", "created_at", "alpha", "beta", 20.0),
    ],
)
def test_real_merge_strategies_persist(
    config: LightRAGConfig,
    strategy: str,
    field: str,
    first: str,
    second: str,
    expected: str | float,
) -> None:
    """Exercise all native strategies and old positional calls against PostgreSQL."""

    async def run() -> None:
        """Merge controlled source values and inspect committed graph/vector data."""
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            capabilities = adapter.get_capabilities()
            assert strategy in capabilities.restrictions["merge_strategies"]
            for name, description, timestamp in (
                ("SourceA", first, 10),
                ("SourceB", second, 20),
            ):
                await adapter.create_entity(
                    EntityRecord(
                        entity_id=name,
                        name=name,
                        description=description,
                    )
                )
                if strategy == "max":
                    # Native numeric metadata is not writable through public
                    # entity properties. Seed distinct timestamps as fixture data.
                    graph = adapter._native.chunk_entity_relation_graph
                    node = await graph.get_node(name)
                    await graph.upsert_node(name, {**node, "created_at": timestamp})
            result = await adapter.merge_entities(
                ["SourceA", "SourceB"],
                "Merged",
                {field: strategy},
            )
            assert result.outcome == "completed"
            assert result.details["entity_name"] == "Merged"
        finally:
            await adapter.close()
        reopened = LightRAGAdapter(config)
        await reopened.open()
        try:
            merged = await reopened.get_entity("Merged")
            assert merged.properties[field] == expected
            for name in ("SourceA", "SourceB"):
                with pytest.raises(NotFound):
                    await reopened.get_entity(name)
                assert (
                    await reopened._native.entities_vdb.get_by_id(
                        compute_mdhash_id(name, prefix="ent-")
                    )
                    is None
                )
            vector = await reopened._native.entities_vdb.get_by_id(
                compute_mdhash_id("Merged", prefix="ent-")
            )
            assert vector is not None and merged.description in vector["content"]
        finally:
            await reopened.close()

    asyncio.run(run())


def test_real_merge_preserves_sources_and_redirects_relations(
    config: LightRAGConfig,
) -> None:
    """Persist explicit overrides and native consolidation of shared relations."""

    async def run() -> None:
        """Ingest two aliases and verify merge after reopening all native stores."""
        fixture = ExtractionFixture(config)

        async def alias_model(prompt: str, **kwargs: object) -> str:
            """Give each source its own alias and one common neighbor."""
            response = await fixture.model(prompt, **kwargs)
            if "violet" in prompt:
                return response.replace("Atlas", "Alias")
            return response

        settings = replace(fixture.configuration(config), language_model=alias_model)
        adapter = LightRAGAdapter(settings)
        await adapter.open()
        try:
            result = await adapter.ingest_documents(
                [
                    shared_document("amber", "amber"),
                    shared_document("violet", "violet"),
                ]
            )
            assert all(item.state == "ready" for item in result.items)
            chunk_ids = {
                chunk.chunk_id
                for identity in ("amber", "violet")
                for chunk in (await adapter.list_document_chunks(identity)).items
            }
            result = await adapter.merge_entities(
                ["Atlas", "Alias"],
                "Canonical",
                target_properties={
                    "description": "Consolidated supplier.",
                    "entity_type": "ORGANIZATION",
                },
            )
            assert result.outcome == "completed"
            assert result.details["entity_name"] == "Canonical"
        finally:
            await adapter.close()
        reopened = LightRAGAdapter(settings)
        await reopened.open()
        try:
            entity = await reopened.get_entity("Canonical")
            assert entity.description == "Consolidated supplier."
            assert entity.entity_type == "ORGANIZATION"
            relation = await reopened.get_relation("Beacon", "Canonical")
            for record in (entity.properties, relation.properties):
                assert set(record["source_id"].split(GRAPH_FIELD_SEP)) == chunk_ids
                assert set(record["file_path"].split(GRAPH_FIELD_SEP)) == {
                    "amber.txt",
                    "violet.txt",
                }
            assert relation.properties["weight"] == 2
            for source in ("Atlas", "Alias"):
                with pytest.raises(NotFound):
                    await reopened.get_entity(source)
                with pytest.raises(NotFound):
                    await reopened.get_relation(source, "Beacon")
                assert (
                    await reopened._native.entities_vdb.get_by_id(
                        compute_mdhash_id(source, prefix="ent-")
                    )
                    is None
                )
                for endpoints in (source + "Beacon", "Beacon" + source):
                    assert (
                        await reopened._native.relationships_vdb.get_by_id(
                            compute_mdhash_id(endpoints, prefix="rel-")
                        )
                        is None
                    )
            relation_vector = await reopened._native.relationships_vdb.get_by_id(
                compute_mdhash_id("BeaconCanonical", prefix="rel-")
            )
            assert relation_vector is not None
            # Persisted PG vector rows use source_id/target_id for endpoints;
            # documentary provenance is stored separately in chunk_ids.
            assert relation_vector["source_id"] == "Beacon"
            assert relation_vector["target_id"] == "Canonical"
            assert set(relation_vector["chunk_ids"]) == chunk_ids
            assert "amber" in relation_vector["content"]
            assert "violet" in relation_vector["content"]
            entity_vector = await reopened._native.entities_vdb.get_by_id(
                compute_mdhash_id("Canonical", prefix="ent-")
            )
            assert "Consolidated supplier." in entity_vector["content"]
        finally:
            await reopened.close()

    asyncio.run(run())


def test_real_entity_and_relation_deletion_preserve_unrelated_data(
    config: LightRAGConfig,
) -> None:
    """Exercise native graph deletion, vector cleanup and unrelated survivors."""

    async def run() -> None:
        """Delete only this test's relation and entity, then check persistence."""
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            for name in ("DeleteA", "KeepB", "KeepC"):
                await adapter.create_entity(
                    EntityRecord(
                        entity_id=name,
                        name=name,
                        description=f"Fixture {name}.",
                    )
                )
            for source, target in (("DeleteA", "KeepB"), ("KeepB", "KeepC")):
                await adapter.create_relation(
                    RelationRecord(
                        source=source,
                        target=target,
                        properties={"description": "Fixture connection."},
                    )
                )
            deletion = await adapter.delete_relation("DeleteA", "KeepB")
            assert deletion.outcome == "completed"
            with pytest.raises(NotFound):
                await adapter.get_relation("DeleteA", "KeepB")
            assert (await adapter.get_entity("DeleteA")).name == "DeleteA"
            deletion = await adapter.delete_relation("DeleteA", "KeepB")
            assert deletion.outcome == "not_found"
            await adapter.create_relation(
                RelationRecord(
                    source="DeleteA",
                    target="KeepB",
                    properties={"description": "Recreated fixture connection."},
                )
            )
            assert (await adapter.delete_entity("DeleteA")).outcome == "completed"
            assert (await adapter.delete_entity("DeleteA")).outcome == "not_found"
        finally:
            await adapter.close()
        reopened = LightRAGAdapter(config)
        await reopened.open()
        try:
            with pytest.raises(NotFound):
                await reopened.get_entity("DeleteA")
            with pytest.raises(NotFound):
                await reopened.get_relation("DeleteA", "KeepB")
            assert (await reopened.get_relation("KeepB", "KeepC")).properties
            assert (
                await reopened._native.entities_vdb.get_by_id(
                    compute_mdhash_id("DeleteA", prefix="ent-")
                )
                is None
            )
            assert (
                await reopened._native.relationships_vdb.get_by_id(
                    compute_mdhash_id("DeleteAKeepB", prefix="rel-")
                )
                is None
            )
            assert await reopened._native.entities_vdb.get_by_id(
                compute_mdhash_id("KeepB", prefix="ent-")
            )
        finally:
            await reopened.close()

    asyncio.run(run())


def test_real_direct_generation_has_no_retrieval(config: LightRAGConfig) -> None:
    """Prove bypass produces a direct response without retrieval or references."""

    async def run() -> None:
        """Verify that each bypass call directly reaches the configured provider."""
        calls = 0

        async def model(prompt: str, **kwargs: object) -> str:
            """Count actual native provider invocations with a fixed response."""
            nonlocal calls
            calls += 1
            return "Direct fixture answer."

        adapter = LightRAGAdapter(replace(config, language_model=model))
        await adapter.open()
        try:
            await adapter.create_entity(
                EntityRecord(
                    entity_id="Retained",
                    name="Retained",
                    description="Retained graph data.",
                )
            )
            for _ in range(2):
                result = await adapter.generate_text("Direct fixture question.")
                assert result.response == "Direct fixture answer."
                assert result.retrieval_status == "not_requested"
                assert result.retrieval is None and not result.references
                assert result.complete
            assert calls == 2
            retained = await adapter.get_entity("Retained")
            assert retained.description == "Retained graph data."
        finally:
            await adapter.close()

    asyncio.run(run())


def test_real_cache_clear_preserves_graph_and_documents(config: LightRAGConfig) -> None:
    """Clear persisted extraction cache while retaining documents and their graph."""

    async def run() -> None:
        """Inspect real native cache entries before clearing and after reopening."""
        settings = ExtractionFixture(config).configuration(config)
        adapter = LightRAGAdapter(settings)
        await adapter.open()
        try:
            result = await adapter.ingest_documents(
                [
                    shared_document("cached", "amber"),
                ]
            )
            assert result.items[0].state == "ready"
            chunks = (await adapter.list_document_chunks("cached")).items
            cache_ids: set[str] = set()
            for chunk in chunks:
                stored = await adapter._native.text_chunks.get_by_id(chunk.chunk_id)
                cache_ids.update(stored["llm_cache_list"])
            assert cache_ids
            for identity in cache_ids:
                assert await adapter._native.llm_response_cache.get_by_id(identity)
            assert (await adapter.clear_cache()).outcome == "completed"
        finally:
            await adapter.close()
        reopened = LightRAGAdapter(settings)
        await reopened.open()
        try:
            for identity in cache_ids:
                cached = await reopened._native.llm_response_cache.get_by_id(identity)
                assert cached is None
            assert await reopened.get_document_content("cached") == (
                shared_document("cached", "amber").content
            )
            assert (await reopened.get_document_status("cached")).state == "ready"
            assert "amber" in (await reopened.get_entity("Atlas")).description
            assert (await reopened.get_relation("Atlas", "Beacon")).properties
            for chunk in chunks:
                assert await reopened._native.chunks_vdb.get_by_id(chunk.chunk_id)
        finally:
            await reopened.close()

    asyncio.run(run())


def test_real_document_pagination_and_cursor_validation(config: LightRAGConfig) -> None:
    """Read two native pages without omissions and reject incompatible cursors."""

    async def run() -> None:
        """Use stable ID ordering across a page boundary with pending documents."""
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            identities = [f"page-{index:02}" for index in range(11)]
            await adapter.enqueue_documents(
                [
                    DocumentInput(document_id=identity, content=f"Fixture {identity}.")
                    for identity in identities
                ]
            )
            first = await adapter.list_documents(
                PageRequest(
                    limit=10,
                    order_by="id",
                    descending=False,
                )
            )
            assert first.total == 11 and first.has_more and first.next_cursor
            second = await adapter.list_documents(
                PageRequest(
                    limit=10,
                    order_by="id",
                    descending=False,
                    cursor=first.next_cursor,
                )
            )
            returned_ids = [item.document_id for item in (*first.items, *second.items)]
            assert returned_ids == identities
            assert second.total == 11 and not second.has_more
            assert second.next_cursor is None
            with pytest.raises(InvalidArgument):
                await adapter.list_documents(
                    PageRequest(
                        limit=10,
                        order_by="id",
                        descending=True,
                        cursor=first.next_cursor,
                    )
                )
        finally:
            await adapter.close()

    asyncio.run(run())


def test_real_entity_rename_moves_relations_and_vectors(config: LightRAGConfig) -> None:
    """Require explicit rename permission and preserve connected native data."""

    async def run() -> None:
        """Rename a fixture node, then verify old identities are gone on disk."""
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            for name in ("Before", "Neighbor"):
                await adapter.create_entity(
                    EntityRecord(
                        entity_id=name,
                        name=name,
                        description=f"Fixture {name}.",
                    )
                )
            await adapter.create_relation(
                RelationRecord(
                    source="Before",
                    target="Neighbor",
                    properties={"description": "Retained connection."},
                )
            )
            with pytest.raises(InvalidArgument):
                await adapter.update_entity("Before", {"entity_name": "After"})
            assert (await adapter.get_entity("Before")).name == "Before"
            result = await adapter.update_entity(
                "Before",
                {"entity_name": "After"},
                allow_rename=True,
            )
            assert result.outcome == "completed"
            assert result.details["entity_name"] == "After"
        finally:
            await adapter.close()
        reopened = LightRAGAdapter(config)
        await reopened.open()
        try:
            with pytest.raises(NotFound):
                await reopened.get_entity("Before")
            assert (await reopened.get_entity("After")).description == "Fixture Before."
            relation = await reopened.get_relation("After", "Neighbor")
            assert relation.properties["description"] == "Retained connection."
            for storage, obsolete, current, prefix in (
                (reopened._native.entities_vdb, "Before", "After", "ent-"),
                (
                    reopened._native.relationships_vdb,
                    "BeforeNeighbor",
                    "AfterNeighbor",
                    "rel-",
                ),
            ):
                old_vector = await storage.get_by_id(
                    compute_mdhash_id(obsolete, prefix=prefix)
                )
                assert old_vector is None
                assert await storage.get_by_id(
                    compute_mdhash_id(current, prefix=prefix)
                )
        finally:
            await reopened.close()

    asyncio.run(run())


def test_real_subgraph_depth_limits_and_search_identity(config: LightRAGConfig) -> None:
    """Verify bounded traversal and exact search results in a nontrivial graph."""

    async def run() -> None:
        """Build a chain and disconnected node to expose ignored query controls."""
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            for name in ("QueryA", "QueryB", "QueryC", "Other"):
                await adapter.create_entity(
                    EntityRecord(
                        entity_id=name,
                        name=name,
                        description=f"Fixture {name}.",
                    )
                )
            for source, target in (("QueryA", "QueryB"), ("QueryB", "QueryC")):
                await adapter.create_relation(
                    RelationRecord(
                        source=source,
                        target=target,
                        properties={"description": f"{source} connects to {target}."},
                    )
                )
            shallow = await adapter.query_graph(
                GraphQuery(
                    start="QueryA",
                    depth=1,
                    limit=4,
                )
            )
            assert {node.entity_id for node in shallow.entities} == {"QueryA", "QueryB"}
            shallow_edges = {
                frozenset((edge.source, edge.target)) for edge in shallow.relations
            }
            assert shallow_edges == {
                frozenset(("QueryA", "QueryB")),
            }
            deep = await adapter.query_graph(
                GraphQuery(
                    start="QueryA",
                    depth=2,
                    limit=4,
                )
            )
            assert {node.entity_id for node in deep.entities} == {
                "QueryA",
                "QueryB",
                "QueryC",
            }
            assert deep.truncated is False
            limited = await adapter.query_graph(
                GraphQuery(
                    start="QueryA",
                    depth=2,
                    limit=2,
                )
            )
            assert {node.entity_id for node in limited.entities} == {"QueryA", "QueryB"}
            assert limited.truncated is True
            assert (await adapter.search_graph("QueryC", 1)).items == ("QueryC",)
            matching = (await adapter.search_graph("Query", 2)).items
            assert len(matching) == 2
            assert set(matching) <= {"QueryA", "QueryB", "QueryC"}
            assert (await adapter.search_graph("missing-label", 2)).items == ()
            absent = await adapter.query_graph(GraphQuery(start="missing-label"))
            assert absent.entities == absent.relations == ()
        finally:
            await adapter.close()

    asyncio.run(run())


def test_real_export_contains_records_and_refuses_overwrite(
    config: LightRAGConfig,
) -> None:
    """Parse actual CSV records and verify that an existing export is preserved."""

    async def run() -> None:
        """Check record values, CSV quoting, overwrite refusal and write failure."""
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            descriptions = {"ExportA": 'Supplier, named "A".', "ExportB": "Buyer B."}
            for name, description in descriptions.items():
                await adapter.create_entity(
                    EntityRecord(
                        entity_id=name,
                        name=name,
                        description=description,
                    )
                )
            await adapter.create_relation(
                RelationRecord(
                    source="ExportA",
                    target="ExportB",
                    properties={"description": "A supplies B.", "weight": 2},
                )
            )
            path = config.working_dir / "verified-export.csv"
            request = ExportRequest(destination=str(path), format="csv")
            assert (await adapter.export_data(request)).outcome == "completed"
            original = path.read_bytes()
            text = path.read_text(encoding="utf-8")
            entities_text, separator, relations_text = text.partition("# RELATIONS\n")
            assert separator and entities_text.startswith("# ENTITIES\n")
            entities = list(
                csv.DictReader(
                    io.StringIO(
                        entities_text.removeprefix("# ENTITIES\n").strip(),
                    )
                )
            )
            assert {row["entity_name"] for row in entities} == set(descriptions)
            for row in entities:
                data = ast.literal_eval(row["graph_data"])
                assert data["description"] == descriptions[row["entity_name"]]
            relations = list(csv.DictReader(io.StringIO(relations_text.strip())))
            assert relations
            exported_edges = {
                frozenset((row["src_entity"], row["tgt_entity"])) for row in relations
            }
            assert exported_edges == {
                frozenset(("ExportA", "ExportB")),
            }
            for row in relations:
                data = ast.literal_eval(row["graph_data"])
                assert data["description"] == "A supplies B."
                assert data["weight"] == 2
            with pytest.raises(Conflict):
                await adapter.export_data(request)
            assert path.read_bytes() == original
            invalid = config.working_dir / "absent-directory" / "export.csv"
            with pytest.raises(BackendFailure):
                await adapter.export_data(
                    ExportRequest(
                        destination=str(invalid),
                        format="csv",
                    )
                )
            assert not invalid.exists()
        finally:
            await adapter.close()

    asyncio.run(run())


def test_real_retrieval_chunk_limit_changes_result_count(
    config: LightRAGConfig,
) -> None:
    """Require enough candidates to detect an ignored chunk limit in real queries."""

    async def run() -> None:
        """Ingest five similar sources and compare native retrieval cardinalities."""
        settings = ExtractionFixture(config).configuration(config)
        adapter = LightRAGAdapter(settings)
        await adapter.open()
        try:
            documents = [
                DocumentInput(
                    document_id=f"limit-{index}",
                    content=(
                        f"Atlas supplies Beacon with amber material in batch {index}."
                    ),
                    origin=SourceOrigin(location=f"batch-{index}.txt"),
                )
                for index in range(5)
            ]
            inserted = await adapter.ingest_documents(documents)
            assert all(item.state == "ready" for item in inserted.items)
            request = RetrievalRequest(
                query="Atlas supplies Beacon with amber material.",
                chunk_limit=5,
                reference_policy="required",
            )
            all_data = await adapter.query_data(request)
            limited = await adapter.query_data(
                request.model_copy(update={"chunk_limit": 2}),
            )
            assert len(all_data.chunks) == 5
            assert len(limited.chunks) == 2
            assert {chunk.chunk_id for chunk in limited.chunks} <= {
                chunk.chunk_id for chunk in all_data.chunks
            }
            assert {ref.location for ref in limited.references} == {
                chunk.attributes["file_path"] for chunk in limited.chunks
            }
        finally:
            await adapter.close()

    asyncio.run(run())


class ExtractionFixture:
    """Control provider outcomes while retaining native extraction and storage."""

    def __init__(self, config: LightRAGConfig) -> None:
        """Keep the real embedding provider and an optional failure stage."""
        self.embedding_provider = config.embedding
        self.failure_stage: str | None = None
        self.failures = 0

    async def model(self, prompt: str, **kwargs: object) -> str:
        """Return two shared entities and a relation with source-specific facts."""
        if self.failure_stage == "extraction" and "violet" in prompt:
            self.failures += 1
            raise ValueError("Controlled extraction provider failure")
        marker = "violet" if "violet" in prompt else "amber"
        delimiter = PROMPTS["DEFAULT_TUPLE_DELIMITER"]
        return "\n".join(
            [
                delimiter.join(("entity", "Atlas", "Organization", f"Atlas {marker}.")),
                delimiter.join(
                    ("entity", "Beacon", "Organization", f"Beacon {marker}.")
                ),
                delimiter.join(
                    (
                        "relation",
                        "Atlas",
                        "Beacon",
                        "supply",
                        f"Atlas supplies Beacon with {marker} material.",
                    )
                ),
                PROMPTS["DEFAULT_COMPLETION_DELIMITER"],
            ]
        )

    async def embedding(self, texts: list[str]) -> np.ndarray:
        """Fail before vector persistence only for the selected fixture source."""
        if self.failure_stage == "embedding" and any(
            "violet" in text for text in texts
        ):
            self.failures += 1
            raise ValueError("Controlled embedding provider failure")
        return await self.embedding_provider(texts)

    def configuration(self, config: LightRAGConfig) -> LightRAGConfig:
        """Disable optional extraction passes to keep provider failures precise."""
        return replace(
            config,
            language_model=self.model,
            embedding=self.embedding,
            options={
                **config.options,
                "entity_extract_max_gleaning": 0,
                "entity_extraction_use_json": False,
            },
            profiles={
                "padrao": {
                    "mode": "naive",
                    "top_k": 10,
                    "enable_rerank": False,
                }
            },
        )


def shared_document(identity: str, marker: str) -> DocumentInput:
    """Create distinct chunks that deliberately share the same graph identities."""
    return DocumentInput(
        document_id=identity,
        content=f"Atlas supplies Beacon with {marker} material.",
        origin=SourceOrigin(location=f"{marker}.txt"),
    )


@pytest.mark.parametrize("removed,retained", [("amber", "violet"), ("violet", "amber")])
def test_real_deletion_rebuilds_shared_sources(
    config: LightRAGConfig,
    removed: str,
    retained: str,
) -> None:
    """Delete only fixture data and verify surviving graph, vectors and sources."""

    async def run() -> None:
        fixture = ExtractionFixture(config)
        settings = fixture.configuration(config)
        adapter = LightRAGAdapter(settings)
        await adapter.open()
        try:
            result = await adapter.ingest_documents(
                [
                    shared_document("amber", "amber"),
                    shared_document("violet", "violet"),
                ]
            )
            assert [item.state for item in result.items] == ["ready", "ready"]
            removed_chunks = (await adapter.list_document_chunks(removed)).items
            retained_chunks = (await adapter.list_document_chunks(retained)).items
            assert removed_chunks and retained_chunks
            chunk_ids = {
                chunk.chunk_id for chunk in (*removed_chunks, *retained_chunks)
            }
            entity = await adapter.get_entity("Atlas")
            relation = await adapter.get_relation("Atlas", "Beacon")
            for record in (entity.properties, relation.properties):
                assert set(record["source_id"].split(GRAPH_FIELD_SEP)) == chunk_ids
            assert (await adapter.delete_document(removed)).outcome == "completed"
        finally:
            await adapter.close()

        # Reopening forces assertions to observe committed storage, not buffers.
        adapter = LightRAGAdapter(settings)
        await adapter.open()
        try:
            with pytest.raises(NotFound):
                await adapter.get_document(removed)
            assert (await adapter.get_document_status(retained)).state == "ready"
            remaining_ids = {chunk.chunk_id for chunk in retained_chunks}
            entity = await adapter.get_entity("Atlas")
            relation = await adapter.get_relation("Atlas", "Beacon")
            for record in (entity.properties, relation.properties):
                assert set(record["source_id"].split(GRAPH_FIELD_SEP)) == remaining_ids
                assert removed not in record["description"]
                assert retained in record["description"]
            for chunk in removed_chunks:
                with pytest.raises(NotFound):
                    await adapter.get_chunk(chunk.chunk_id)
                vector = await adapter._native.chunks_vdb.get_by_id(chunk.chunk_id)
                assert vector is None
            for chunk in retained_chunks:
                assert await adapter.get_chunk(chunk.chunk_id) == chunk
                assert await adapter._native.chunks_vdb.get_by_id(chunk.chunk_id)
            for storage, identity in (
                (
                    adapter._native.entities_vdb,
                    compute_mdhash_id("Atlas", prefix="ent-"),
                ),
                (
                    adapter._native.relationships_vdb,
                    compute_mdhash_id("AtlasBeacon", prefix="rel-"),
                ),
            ):
                vector = await storage.get_by_id(identity)
                assert vector is not None
                assert retained in vector["content"]
                assert removed not in vector["content"]
            retrieval = await adapter.query_context(
                RetrievalRequest(
                    query="Atlas supplies Beacon material",
                    reference_policy="required",
                )
            )
            assert retrieval.status == "ready"
            assert {ref.location for ref in retrieval.references} == {f"{retained}.txt"}
            assert removed not in retrieval.context
            assert (await adapter.delete_document(removed)).outcome == "not_found"
        finally:
            await adapter.close()

    asyncio.run(run())


def test_real_workspaces_isolate_identical_ids(config: LightRAGConfig) -> None:
    """Keep simultaneous corpora isolated across reads, retrieval and deletion."""

    async def run() -> None:
        fixture = ExtractionFixture(config)
        settings = fixture.configuration(config)
        base = f"adapter-isolation-{uuid4()}"
        first_tenant, second_tenant = f"tenant-{uuid4()}", f"tenant-{uuid4()}"
        settings = replace(settings, workspace=tenant_workspace(base, first_tenant), scope=KnowledgeScope(corpus_id=first_tenant, tenant_id=first_tenant))
        other_workspace = tenant_workspace(base, second_tenant)
        other_settings = replace(
            settings,
            workspace=other_workspace,
            scope=KnowledgeScope(corpus_id=second_tenant, tenant_id=second_tenant),
        )
        first, second = LightRAGAdapter(settings), LightRAGAdapter(other_settings)
        await asyncio.gather(first.open(), second.open())
        shared_pool = ClientManager._instances["db"]
        shared_references = ClientManager._instances["ref_count"]
        assert shared_pool is not None
        assert shared_references > 0
        try:
            try:
                results = await asyncio.gather(
                    first.ingest_documents([shared_document("same-id", "amber")]),
                    second.ingest_documents([shared_document("same-id", "violet")]),
                )
                assert all(result.items[0].state == "ready" for result in results)
                for adapter, own, foreign in (
                    (first, "amber", "violet"),
                    (second, "violet", "amber"),
                ):
                    content = await adapter.get_document_content("same-id")
                    assert content == shared_document("same-id", own).content
                    assert own in (await adapter.get_entity("Atlas")).description
                    relation = await adapter.get_relation("Atlas", "Beacon")
                    assert foreign not in relation.properties["description"]
                    retrieval = await adapter.query_context(
                        RetrievalRequest(
                            query="Atlas supplies Beacon material",
                            reference_policy="required",
                        )
                    )
                    assert retrieval.status == "ready"
                    assert {ref.location for ref in retrieval.references} == {
                        f"{own}.txt",
                    }
                    assert foreign not in retrieval.context
                assert (await first.delete_document("same-id")).outcome == "completed"
                with pytest.raises(NotFound):
                    await first.get_entity("Atlas")
                assert (await first.list_documents(PageRequest(limit=10))).total == 0
                assert (await second.get_document_status("same-id")).state == "ready"
                assert "violet" in (await second.get_entity("Atlas")).description
                relation = await second.get_relation("Atlas", "Beacon")
                assert "violet" in relation.properties["description"]
                assert (await second.list_document_chunks("same-id")).items
                request = RetrievalRequest(
                    query="Atlas supplies Beacon material",
                    reference_policy="required",
                )
                assert (await first.query_context(request)).status == "empty"
                surviving = await second.query_context(request)
                assert surviving.status == "ready"
                assert {ref.location for ref in surviving.references} == {"violet.txt"}
                await first.close()
                assert ClientManager._instances["db"] is shared_pool
                assert 0 < ClientManager._instances["ref_count"] < shared_references
                assert (await second.get_document_status("same-id")).state == "ready"
            finally:
                await second.close()
        finally:
            await first.close()
        assert ClientManager._instances["db"] is None
        assert ClientManager._instances["ref_count"] == 0

    asyncio.run(run())


@pytest.mark.parametrize("stage", ["extraction", "embedding"])
def test_real_pipeline_failure_preserves_state_until_explicit_reingestion(
    config: LightRAGConfig,
    stage: str,
) -> None:
    """Expose failed native processing and retain the successful batch member."""

    async def run() -> None:
        fixture = ExtractionFixture(config)
        fixture.failure_stage = stage
        settings = fixture.configuration(config)
        adapter = LightRAGAdapter(settings)
        await adapter.open()
        try:
            result = await adapter.ingest_documents(
                [
                    shared_document("first", "amber"),
                    shared_document("second", "violet"),
                ]
            )
            assert [item.state for item in result.items] == ["ready", "failed"]
            assert result.handle is not None
            status = await adapter.get_processing_status(result.handle)
            assert status["second"]["state"] == "failed"
            assert fixture.failures > 0
        finally:
            await adapter.close()
        adapter = LightRAGAdapter(settings)
        await adapter.open()
        try:
            assert (await adapter.get_document_status("first")).state == "ready"
            assert (await adapter.get_document_status("second")).state == "failed"
            content = await adapter.get_document_content("second")
            assert content == shared_document("second", "violet").content
            assert (await adapter.get_processing_status())["failed"] == 1
            assert (await adapter.process_pending_documents()).outcome == "unknown"
            assert (await adapter.get_document_status("second")).state == "failed"
            fixture.failure_stage = None
            # Failed inputs are not pending work. Recovery here is an explicit
            # public delete and reingestion, never an implicit mutation retry.
            assert (await adapter.process_pending_documents()).outcome == "unknown"
            assert (await adapter.get_document_status("second")).state == "failed"
            assert (await adapter.delete_document("second")).outcome == "completed"
            recovered = await adapter.ingest_documents(
                [
                    shared_document("second", "violet"),
                ]
            )
            assert recovered.items[0].state == "ready"
            assert (await adapter.get_document_status("second")).state == "ready"
            assert (await adapter.list_documents(PageRequest(limit=10))).total == 2
            assert "violet" in (await adapter.get_entity("Atlas")).description
        finally:
            await adapter.close()

    asyncio.run(run())


def test_real_close_flush_failure_keeps_buffers_for_explicit_retry(
    config: LightRAGConfig,
) -> None:
    """Keep clients and embedding workers until pending vectors are committed."""

    async def run() -> None:
        fixture = ExtractionFixture(config)
        fixture.failure_stage = "extraction"
        settings = fixture.configuration(config)
        adapter = LightRAGAdapter(settings)
        await adapter.open()
        try:
            result = await adapter.ingest_documents(
                [
                    shared_document("second", "violet"),
                ]
            )
            assert result.items[0].state == "failed"
            chunks = (await adapter.list_document_chunks("second")).items
            assert chunks
            fixture.failure_stage = "embedding"
            with pytest.raises(BackendFailure) as failure:
                await adapter.close()
            assert failure.value.effects == "possible"
            # Retain exactly this owner; a retry must not reconstruct a storage
            # that has already discarded its uncommitted vectors.
            assert adapter._native.chunks_vdb.db is not None
            for chunk in chunks:
                assert await adapter._native.chunks_vdb.get_by_id(chunk.chunk_id)
        finally:
            fixture.failure_stage = None
            await adapter.close()
        await adapter.close()
        reopened = LightRAGAdapter(settings)
        await reopened.open()
        try:
            assert (await reopened.get_document_status("second")).state == "failed"
            for chunk in chunks:
                vector = await reopened._native.chunks_vdb.get_by_id(chunk.chunk_id)
                assert vector is not None
                assert vector["content"] == chunk.text
        finally:
            await reopened.close()

    asyncio.run(run())


def test_real_ingestion_task_cancellation_does_not_publish_success(
    config: LightRAGConfig,
) -> None:
    """Cancel during native extraction and recover through explicit mutations."""

    async def run() -> None:
        fixture = ExtractionFixture(config)
        started, release = asyncio.Event(), asyncio.Event()

        async def blocked_model(prompt: str, **kwargs: object) -> str:
            """Expose the actual provider wait without a timing-dependent sleep."""
            started.set()
            await release.wait()
            return await fixture.model(prompt, **kwargs)

        settings = replace(fixture.configuration(config), language_model=blocked_model)
        adapter = LightRAGAdapter(settings)
        await adapter.open()
        task = asyncio.create_task(
            adapter.ingest_documents(
                [
                    shared_document("cancelled", "violet"),
                ]
            )
        )
        try:
            await asyncio.wait_for(started.wait(), timeout=config.close_timeout)
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await asyncio.wait_for(task, timeout=config.close_timeout)
            assert (await adapter.get_document_status("cancelled")).state != "ready"
            assert await adapter.get_document_content("cancelled") == (
                shared_document("cancelled", "violet").content
            )
        finally:
            release.set()
            if not task.done():
                task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            await adapter.close()

        reopened = LightRAGAdapter(fixture.configuration(config))
        await reopened.open()
        try:
            assert (await reopened.get_document_status("cancelled")).state != "ready"
            assert (await reopened.delete_document("cancelled")).outcome == "completed"
            result = await reopened.ingest_documents(
                [
                    shared_document("cancelled", "violet"),
                ]
            )
            assert result.items[0].state == "ready"
            assert "violet" in (await reopened.get_entity("Atlas")).description
        finally:
            await reopened.close()

    asyncio.run(run())


def test_pending_document_remains_incomplete_during_real_processing(
    config: LightRAGConfig,
) -> None:
    """Observe enqueue, active processing and durable completion as distinct states."""

    async def run() -> None:
        fixture = ExtractionFixture(config)
        started, release = asyncio.Event(), asyncio.Event()

        async def blocked_model(prompt: str, **kwargs: object) -> str:
            """Pause native extraction until pending state has been inspected."""
            started.set()
            await release.wait()
            return await fixture.model(prompt, **kwargs)

        settings = replace(fixture.configuration(config), language_model=blocked_model)
        adapter = LightRAGAdapter(settings)
        await adapter.open()
        queued = await adapter.enqueue_documents(
            [shared_document("coordinated", "amber")]
        )
        assert queued.handle is not None
        assert queued.items[0].state == "pending"
        processing = asyncio.create_task(adapter.process_pending_documents())
        try:
            await asyncio.wait_for(started.wait(), timeout=config.close_timeout)
            assert (await adapter.get_document_status("coordinated")).state != "ready"
            observed = await adapter.get_processing_status(queued.handle)
            assert observed["coordinated"]["state"] != "ready"
            assert not processing.done()
        finally:
            release.set()
        try:
            completed = await asyncio.wait_for(
                processing, timeout=config.close_timeout
            )
            assert completed.outcome == "completed"
            assert (await adapter.get_document_status("coordinated")).state == "ready"
        finally:
            await adapter.close()

        reopened = LightRAGAdapter(fixture.configuration(config))
        await reopened.open()
        try:
            assert (await reopened.get_document_status("coordinated")).state == "ready"
            assert (await reopened.get_processing_status(queued.handle))["coordinated"][
                "state"
            ] == "ready"
        finally:
            await reopened.close()

    asyncio.run(run())


@pytest.mark.real_llm
def test_query_translation_single_execution_and_provenance(
    config: LightRAGConfig,
) -> None:
    """Retrieve actual stored sources, then reopen the same persisted corpus."""

    async def run() -> None:
        adapter = LightRAGAdapter(config)
        with pytest.raises(RuntimeUnavailable):
            await adapter.query_context(RetrievalRequest(query="Aurora demand"))
        await adapter.open()
        try:
            await publish(adapter)
            result = await adapter.query_context(
                RetrievalRequest(
                    query="What are Aurora monthly demand and capacity?",
                    chunk_limit=3,
                    reference_policy="required",
                )
            )
            assert result.status == "ready"
            assert "120" in result.context and "160" in result.context
            assert any(ref.location == "aurora.txt" for ref in result.references)
            assert result.evidence and all(item.references for item in result.evidence)
        finally:
            await adapter.close()
        reopened = LightRAGAdapter(config)
        await reopened.open()
        try:
            assert await reopened.get_document_content("aurora") == TEXT
            assert (await reopened.get_document_status("aurora")).state == "ready"
        finally:
            await reopened.close()

    asyncio.run(run())


class InterruptedPostgresInitialization(LightRAG):
    """Fail after explicit pool binding to exercise real resource cleanup."""

    async def initialize_storages(self) -> None:
        """Interrupt initialization after the adapter acquired PostgreSQL resources."""
        raise ValueError("Controlled failure after PostgreSQL binding")


def test_postgres_pool_sharing_and_partial_initialization_cleanup(
    config: LightRAGConfig,
) -> None:
    """Release failed owners without closing another adapter's real pool."""

    async def run() -> None:
        assert ClientManager._instances["db"] is None
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            database = ClientManager._instances["db"]
            reference_count = ClientManager._instances["ref_count"]
            failed = LightRAGAdapter(
                config,
                native_factory=InterruptedPostgresInitialization,
            )
            with pytest.raises(BackendFailure) as failure:
                await failed.open()
            assert isinstance(failure.value.__cause__, ValueError)
            await failed.close()
            assert ClientManager._instances["db"] is database
            assert ClientManager._instances["ref_count"] == reference_count
            await adapter.create_entity(
                EntityRecord(
                    entity_id="POOL_OWNER",
                    name="POOL_OWNER",
                    entity_type="SERVICE",
                    description="Graph remains usable after another owner failed.",
                )
            )
            assert (await adapter.get_entity("POOL_OWNER")).name == "POOL_OWNER"
        finally:
            await adapter.close()
        assert ClientManager._instances["db"] is None
        assert ClientManager._instances["ref_count"] == 0
        assert ClientManager._instances["vector_signature"] is None

    asyncio.run(run())


def test_empty_failure_and_unsupported_are_not_interchangeable(
    config: LightRAGConfig,
) -> None:
    """Distinguish an empty real corpus from a controlled provider failure."""

    async def failed_model(*args: object, **kwargs: object) -> str:
        raise OSError("Controlled provider failure, with real PostgreSQL storage.")

    async def run() -> None:
        adapter = LightRAGAdapter(
            replace(
                config,
                profiles={
                    "padrao": {"mode": "naive", "enable_rerank": False},
                },
            )
        )
        await adapter.open()
        try:
            assert (
                await adapter.query_context(
                    RetrievalRequest(query="No matching source")
                )
            ).status == "empty"
            with pytest.raises(UnsupportedCapability):
                await adapter.generate_answer(
                    GenerationRequest(
                        retrieval=RetrievalRequest(query="No matching source"),
                        on_empty="generate",
                    )
                )
        finally:
            await adapter.close()
        failed = LightRAGAdapter(replace(config, language_model=failed_model))
        await failed.open()
        try:
            with pytest.raises(BackendFailure):
                await failed.query_context(RetrievalRequest(query=str(uuid4())))
        finally:
            await failed.close()

    asyncio.run(run())


@pytest.mark.real_llm
def test_ingestion_preserves_text_ids_and_rejects_metadata_before_effects(
    config: LightRAGConfig,
) -> None:
    """Check native normalization, generated identities and metadata rejection."""

    async def run() -> None:
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            await publish(adapter)
            document = await adapter.get_document("aurora")
            assert document.state == "ready"
            assert document.origin == SourceOrigin(location="aurora.txt")
            assert await adapter.get_document_content("aurora") == TEXT
            chunks = await adapter.list_document_chunks("aurora")
            assert chunks.items
            assert adapter._native is not None
            for chunk in chunks.items:
                assert await adapter._native.chunks_vdb.get_by_id(chunk.chunk_id)
            labels = (await adapter.list_graph_labels()).items
            aurora_label = next(
                label for label in labels if "aurora" in label.casefold()
            )
            graph = await adapter.query_graph(
                GraphQuery(start=aurora_label, depth=2, limit=20)
            )
            assert graph.entities
            assert graph.relations
            retrieval = await adapter.query_context(
                RetrievalRequest(
                    query="Aurora January demand and capacity",
                    reference_policy="required",
                )
            )
            assert retrieval.status == "ready"
            assert "120" in retrieval.context and "100" in retrieval.context
            assert {reference.location for reference in retrieval.references} == {
                "aurora.txt"
            }
            with pytest.raises(UnsupportedCapability):
                await adapter.ingest_documents(
                    [DocumentInput(content="other", attributes={"ignored": True})]
                )
            assert (await adapter.list_documents(PageRequest(limit=10))).total == 1
            result = await adapter.enqueue_documents(
                [DocumentInput(content="new text")]
            )
            assert result.items[0].document_id
            assert result.items[0].state == "pending"
        finally:
            await adapter.close()

        reopened = LightRAGAdapter(config)
        await reopened.open()
        try:
            assert (await reopened.get_document_status("aurora")).state == "ready"
            assert (await reopened.list_document_chunks("aurora")).items
            assert await reopened.get_document_content("aurora") == TEXT
        finally:
            await reopened.close()

    asyncio.run(run())


def test_native_mutations_are_delegated_not_reimplemented(
    config: LightRAGConfig,
) -> None:
    """Inspect a real graph without deleting existing or newly created records."""

    async def run() -> None:
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            await adapter.create_entity(
                EntityRecord(
                    entity_id="Aurora",
                    name="Aurora",
                    entity_type="ORGANIZATION",
                    description="Aurora manufacturing organization.",
                )
            )
            graph = await adapter.query_graph(GraphQuery(start="Aurora", limit=2))
            assert {entity.entity_id for entity in graph.entities} == {"Aurora"}
            assert graph.relations == ()
            assert graph.truncated is False
            assert (await adapter.get_entity("Aurora")).name == "Aurora"
        finally:
            await adapter.close()

    asyncio.run(run())


@pytest.mark.real_llm
def test_close_drains_work_and_rejects_new_calls(config: LightRAGConfig) -> None:
    """Gate only the model call; storage and native lifecycle remain real."""

    async def run() -> None:
        entered, release = asyncio.Event(), asyncio.Event()

        async def blocked_model(*args: object, **kwargs: object) -> object:
            entered.set()
            await release.wait()
            return await config.language_model(*args, **kwargs)

        adapter = LightRAGAdapter(
            replace(
                config,
                language_model=blocked_model,
                close_timeout=0.05,
            )
        )
        await adapter.open()
        pool = ClientManager._instances["db"]
        references = ClientManager._instances["ref_count"]
        assert pool is not None and references > 0
        query = asyncio.create_task(
            adapter.query_context(RetrievalRequest(query="Aurora monthly capacity"))
        )
        try:
            await asyncio.wait_for(entered.wait(), timeout=config.close_timeout)
            with pytest.raises(Timeout):
                await adapter.close()
            assert ClientManager._instances["db"] is pool
            assert ClientManager._instances["ref_count"] == references
            with pytest.raises(RuntimeUnavailable):
                await adapter.query_context(RetrievalRequest(query="other"))
        finally:
            release.set()
            await query
            await adapter.close()
        assert ClientManager._instances["db"] is None
        assert ClientManager._instances["ref_count"] == 0

    asyncio.run(run())


def test_real_pinned_core_opens_queries_empty_and_closes_without_deleting(
    config: LightRAGConfig,
) -> None:
    """Repeat lifecycle on a real empty PostgreSQL corpus without clearing it."""

    async def run() -> None:
        adapter = LightRAGAdapter(
            replace(
                config,
                profiles={
                    "padrao": {"mode": "naive", "enable_rerank": False},
                },
            )
        )
        await adapter.open()
        await adapter.open()
        try:
            assert (
                await adapter.query_context(
                    RetrievalRequest(query="no matching source")
                )
            ).status == "empty"
        finally:
            await adapter.close()
        await adapter.close()
        assert config.working_dir.exists()

    asyncio.run(run())


def test_real_pinned_enqueue_preserves_supplied_identity_and_pending_state(
    config: LightRAGConfig,
) -> None:
    """Confirm staged identity, origin, native tracking and retained source text."""

    async def run() -> None:
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            result = await adapter.enqueue_documents(
                [
                    DocumentInput(
                        document_id="supplied-id",
                        content=TEXT,
                        origin=SourceOrigin(location="aurora.txt"),
                    )
                ]
            )
            assert result.items[0].document_id == "supplied-id"
            assert result.items[0].state == "pending"
            assert result.handle is not None
            assert (await adapter.get_document_status("supplied-id")).state == "pending"
            assert await adapter.get_document_content("supplied-id") == TEXT
        finally:
            await adapter.close()

    asyncio.run(run())


@pytest.mark.real_llm
def test_generation_and_prompt_keep_single_execution_evidence(
    config: LightRAGConfig,
) -> None:
    """Use real retrieval, prompt preparation, generation and provider streaming."""

    async def run() -> None:
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            await publish(adapter)
            request = GenerationRequest(
                retrieval=RetrievalRequest(
                    query="Compare Aurora January demand and capacity."
                )
            )
            data = await adapter.query_data(request.retrieval)
            assert data.status == "ready" and data.chunks
            prompt = await adapter.prepare_prompt(request)
            assert "120" in prompt.text and prompt.retrieval.chunks
            answer = await adapter.generate_answer(request)
            assert answer.response and answer.references
            events = [event async for event in adapter.stream_answer(request)]
            assert events[-1].kind == "completed"
            assert events[0].kind == "retrieval"
            assert events[0].retrieval.chunks
            assert events[-1].result.references
        finally:
            await adapter.close()

    asyncio.run(run())


@pytest.mark.real_llm
def test_retrieval_modes_share_corpus_question_and_evidence(
    config: LightRAGConfig,
    record_property: Callable[[str, object], None],
) -> None:
    """Compare all supported modes without turning observed latency into a limit."""

    async def run() -> None:
        modes = ("naive", "local", "global", "hybrid", "mix")
        settings = replace(
            config,
            profiles={
                "padrao": config.profiles["padrao"],
                **{
                    mode: {"mode": mode, "top_k": 10, "enable_rerank": False}
                    for mode in modes
                },
            },
        )
        adapter = LightRAGAdapter(settings)
        await adapter.open()
        measurements: dict[str, dict[str, float]] = {}
        try:
            await publish(adapter)
            questions = (
                (
                    "january-fact",
                    "What are Aurora January demand and capacity?",
                    ("120", "100"),
                ),
                (
                    "aurora-entity",
                    "What are Aurora February demand and capacity?",
                    ("150", "160"),
                ),
                (
                    "monthly-relation",
                    "How do Aurora January and February capacity balances relate?",
                    ("120", "100", "150", "160"),
                ),
            )
            for mode in modes:
                measurements[mode] = {}
                for question_id, question, expected in questions:
                    evidence = ACTIVE_EVIDENCE.get()
                    assert evidence is not None
                    calls_before = len(evidence.native_calls)
                    started = time.perf_counter()
                    result = await adapter.query_context(
                        RetrievalRequest(
                            query=question,
                            profile=mode,
                            reference_policy="required",
                        )
                    )
                    measurements[mode][question_id] = (
                        time.perf_counter() - started
                    )
                    record_property(f"native_callback_calls:{mode}:{question_id}", len(evidence.native_calls) - calls_before)
                    assert result.status == "ready"
                    assert all(value in result.context for value in expected)
                    assert {
                        reference.location for reference in result.references
                    } == {"aurora.txt"}
                    assert result.evidence
        finally:
            await adapter.close()
        record_property("mode_query_count", len(modes) * len(questions))
        record_property("mode_query_seconds", measurements)

    asyncio.run(run())


@pytest.mark.real_llm
def test_partial_stream_failure_has_no_completed_event(config: LightRAGConfig) -> None:
    """Interrupt a real provider stream without replacing PostgreSQL storage."""

    async def interrupted_model(*args: object, **kwargs: object) -> object:
        response = await config.language_model(*args, **kwargs)
        if not kwargs.get("stream"):
            return response

        async def interrupted() -> AsyncIterator[str]:
            """Release the real iterator after a controlled provider failure."""
            try:
                async for delta in response:
                    yield delta
                    raise OSError("Controlled failure after a real provider delta.")
            finally:
                await response.aclose()

        return interrupted()

    async def run() -> None:
        adapter = LightRAGAdapter(replace(config, language_model=interrupted_model))
        await adapter.open()
        events = []
        try:
            await publish(adapter)
            with pytest.raises(BackendFailure) as caught:
                async for event in adapter.stream_answer(
                    GenerationRequest(
                        retrieval=RetrievalRequest(
                            query=(
                                f"Explain Aurora demand and capacity; request {uuid4()}"
                            )
                        ),
                    )
                ):
                    events.append(event)
            assert any(event.kind == "text_delta" for event in events)
            assert not any(event.kind == "completed" for event in events)
            assert not caught.value.partial_result.complete
        finally:
            await adapter.close()

    asyncio.run(run())


@pytest.mark.real_llm
def test_inspection_and_graph_capabilities_delegate_without_production_effects(
    config: LightRAGConfig,
) -> None:
    """Persist and inspect real documents, chunks, entities and relations."""

    async def run() -> None:
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            await publish(adapter)
            assert (await adapter.get_document("aurora")).state == "ready"
            assert (await adapter.list_documents(PageRequest(limit=10))).total == 1
            chunks = await adapter.list_document_chunks("aurora")
            assert chunks.items
            assert (await adapter.get_chunk(chunks.items[0].chunk_id)).text
            assert await adapter.get_processing_status()
            await adapter.create_entity(
                EntityRecord(
                    entity_id="TEST_A",
                    name="TEST_A",
                    entity_type="SERVICE",
                    description="Isolated test service A.",
                )
            )
            await adapter.create_entity(
                EntityRecord(
                    entity_id="TEST_B",
                    name="TEST_B",
                    entity_type="SERVICE",
                    description="Isolated test service B.",
                )
            )
            await adapter.update_entity("TEST_A", {"description": "Persisted change"})
            assert (
                await adapter.get_entity("TEST_A")
            ).description == "Persisted change"
            await adapter.create_relation(
                RelationRecord(
                    source="TEST_A",
                    target="TEST_B",
                    properties={"description": "connected"},
                )
            )
            await adapter.update_relation(
                "TEST_A", "TEST_B", {"description": "updated"}
            )
            assert (await adapter.get_relation("TEST_A", "TEST_B")).properties[
                "description"
            ] == "updated"
            assert "TEST_A" in (await adapter.list_graph_labels()).items
            assert (await adapter.search_graph("TEST_A", 1)).items == ("TEST_A",)
            destination = config.working_dir / "export.csv"
            assert (
                await adapter.export_data(
                    ExportRequest(
                        destination=str(destination),
                        format="csv",
                    )
                )
            ).outcome == "completed"
            assert destination.stat().st_size > 0
        finally:
            await adapter.close()

    asyncio.run(run())


def test_unsupported_filters_and_chunk_properties_fail_before_native_calls(
    config: LightRAGConfig,
) -> None:
    """Reject unsupported input and confirm no new document was persisted."""

    async def run() -> None:
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            with pytest.raises(UnsupportedCapability):
                await adapter.list_documents(PageRequest(limit=10, state="pending"))
            with pytest.raises(InvalidArgument):
                await adapter.ingest_graph(
                    GraphInput(
                        chunks=(
                            ChunkRecord(
                                chunk_id="chunk",
                                text="source",
                                attributes={"unsupported": True},
                            ),
                        )
                    )
                )
            with pytest.raises(NotFound):
                await adapter.get_document("chunk")
            assert (await adapter.list_documents(PageRequest(limit=10))).total == 0
        finally:
            await adapter.close()

    asyncio.run(run())


@pytest.mark.real_llm
def test_real_pending_processing_and_custom_ingestion(config: LightRAGConfig) -> None:
    """Process staged sources and inspect custom graph writes in PostgreSQL."""

    async def run() -> None:
        adapter = LightRAGAdapter(config)
        await adapter.open()
        try:
            queued = await adapter.enqueue_documents(
                [DocumentInput(document_id="queued", content=TEXT)]
            )
            assert queued.handle is not None
            assert (await adapter.process_pending_documents()).outcome == "completed"
            assert (await adapter.get_document_status("queued")).state == "ready"
            assert (await adapter.get_processing_status(queued.handle))["queued"][
                "state"
            ] == "ready"
            assert (
                await adapter.ingest_chunks(
                    DocumentInput(document_id="custom", content=TEXT), [TEXT]
                )
            ).outcome == "completed"
            assert await adapter.get_document_content("custom") == TEXT
            assert (
                await adapter.ingest_graph(
                    GraphInput(
                        entities=(
                            EntityRecord(
                                entity_id="CUSTOM_A",
                                name="CUSTOM_A",
                                entity_type="SERVICE",
                                description=(
                                    "Custom service supplied to the real graph."
                                ),
                            ),
                            EntityRecord(
                                entity_id="CUSTOM_B",
                                name="CUSTOM_B",
                                entity_type="SERVICE",
                                description=(
                                    "Second custom service supplied "
                                    "to the real graph."
                                ),
                            ),
                        ),
                        chunks=(
                            ChunkRecord(
                                chunk_id="custom-evidence",
                                text="CUSTOM_A connects to CUSTOM_B.",
                            ),
                        ),
                        relations=(
                            RelationRecord(
                                source="CUSTOM_A",
                                target="CUSTOM_B",
                                properties={
                                    "description": "A connects to B.",
                                    "keywords": "connection",
                                    "source_id": "custom-evidence",
                                },
                            ),
                        ),
                    )
                )
            ).outcome == "completed"
            assert (await adapter.get_entity("CUSTOM_A")).description == (
                "Custom service supplied to the real graph."
            )
            relation = await adapter.get_relation("CUSTOM_A", "CUSTOM_B")
            assert relation.properties["keywords"] == "connection"
        finally:
            await adapter.close()

    asyncio.run(run())

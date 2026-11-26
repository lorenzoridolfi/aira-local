"""Exercise public RAG boundaries against native storages and controlled replies."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import replace
from pathlib import Path

import pytest
import pytest_asyncio
from fakes import ModelRequestDump, QueuedStep, ResponseQueue, ScriptedChatModel
from langchain_core.messages import AIMessage
from lightrag import LightRAG
from lightrag.kg.shared_storage import get_namespace_data, get_namespace_lock

from domain.rag_and_graph import (
    BackendFailure,
    ChunkRecord,
    Conflict,
    DocumentInput,
    EntityRecord,
    ExportRequest,
    GenerationRequest,
    GenerationResult,
    GraphInput,
    InvalidArgument,
    KnowledgeScope,
    NotFound,
    PageRequest,
    ProcessingHandle,
    RelationRecord,
    RetrievalRequest,
    RuntimeUnavailable,
    SourceOrigin,
    Timeout,
    UnsupportedCapability,
)
from infrastructure.lightrag_adapter import LightRAGAdapter, LightRAGConfig


async def forbidden_provider(*args: object, **kwargs: object) -> object:
    """Fail if a boundary test accidentally invokes an external provider."""
    raise AssertionError("Boundary tests must not call external providers.")


class BoundaryNative(LightRAG):
    """Keep native storage lifecycle while supplying explicit query failures."""

    def __post_init__(self, addon_params: dict[str, object] | None) -> None:
        """Initialize per-test response and call tracking."""
        super().__post_init__(addon_params)
        self.query_response: object = {
            "status": "success",
            "metadata": {},
            "data": {
                "chunks": [{"chunk_id": "source", "content": "Evidence."}],
            },
            "llm_response": {"content": "Cached answer."},
        }
        self.query_failure: Exception | None = None
        self.query_calls = 0
        self.replies: dict[str, object] = {}
        self.query_started = asyncio.Event()
        self.query_release: asyncio.Event | None = None
        self.insert_failure: Exception | None = None
        self.insert_calls = 0

    async def aquery_llm(self, *args: object, **kwargs: object) -> object:
        """Return the chosen wire response without performing a second lookup."""
        self.query_calls += 1
        self.query_started.set()
        if self.query_release is not None:
            await self.query_release.wait()
        if self.query_failure is not None:
            raise self.query_failure
        return self.query_response

    async def aquery_data(self, *args: object, **kwargs: object) -> object:
        """Use the same controlled response for structured retrieval."""
        return await self.aquery_llm(*args, **kwargs)

    async def aget_docs_by_ids(self, doc_ids: str | list[str]) -> object:
        """Allow malformed tracking responses while preserving real default reads."""
        if "status" in self.replies:
            return self.replies["status"]
        return await super().aget_docs_by_ids(doc_ids)

    async def aget_docs_by_track_id(self, track_id: str) -> object:
        """Expose malformed tracking independently from document status reads."""
        if "tracking" in self.replies:
            return self.replies["tracking"]
        return await super().aget_docs_by_track_id(track_id)

    async def ainsert(self, *args: object, **kwargs: object) -> object:
        """Control ingestion outcomes without provider calls or implied writes."""
        self.insert_calls += 1
        if self.insert_failure is not None:
            raise self.insert_failure
        return self.replies.get("insert", "tracking-handle")

    async def adelete_by_doc_id(self, document_id: str) -> object:
        """Supply native deletion status independently from actual storage deletion."""
        return self.replies["delete"]


@pytest_asyncio.fixture
async def boundary_service(
    tmp_path: Path,
) -> AsyncIterator[tuple[LightRAGAdapter, BoundaryNative]]:
    """Open actual local storages and retain their contents after each test."""
    adapter = LightRAGAdapter(
        LightRAGConfig(
            scope=KnowledgeScope(corpus_id=tmp_path.name),
            workspace=tmp_path.name,
            working_dir=tmp_path,
            language_model=forbidden_provider,
            embedding=forbidden_provider,
            embedding_dimension=1024,
            embedding_model="unused",
            embedding_max_tokens=10,
            model_name="unused",
            close_timeout=5.0,
        ),
        native_factory=BoundaryNative,
    )
    await adapter.open()
    try:
        assert isinstance(adapter._native, BoundaryNative)
        yield adapter, adapter._native
    finally:
        await adapter.close()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "operation",
    [
        "query_data",
        "query_context",
        "generate_answer",
        "prepare_prompt",
        "generate_text",
        "stream_answer",
    ],
)
@pytest.mark.parametrize("failure_type", [TimeoutError, ValueError])
async def test_query_failures_preserve_cause_and_do_not_retry(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    operation: str,
    failure_type: type[Exception],
) -> None:
    """Translate provider failures consistently without retry or mutation effects."""
    adapter, native = boundary_service
    failure = failure_type("Controlled provider failure")
    native.query_failure = failure
    retrieval = RetrievalRequest(query="question")
    request = (
        retrieval
        if operation in {"query_data", "query_context"}
        else "question"
        if operation == "generate_text"
        else GenerationRequest(retrieval=retrieval)
    )
    expected = Timeout if failure_type is TimeoutError else BackendFailure
    with pytest.raises(expected) as caught:
        if operation == "stream_answer":
            async for _ in adapter.stream_answer(request):
                pytest.fail("Failed retrieval must not publish stream events.")
        else:
            await getattr(adapter, operation)(request)
    assert caught.value.__cause__ is failure
    assert caught.value.effects == "none"
    assert native.query_calls == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "operation",
    [
        "query_context",
        "generate_answer",
        "prepare_prompt",
    ],
)
@pytest.mark.parametrize("content", [None, 123])
async def test_ready_evidence_requires_text_output(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    operation: str,
    content: object,
) -> None:
    """Reject missing or non-text outputs even when retrieval found evidence."""
    adapter, native = boundary_service
    native.query_response["llm_response"] = {"content": content}
    retrieval = RetrievalRequest(query="question")
    request = (
        retrieval
        if operation == "query_context"
        else GenerationRequest(
            retrieval=retrieval,
        )
    )
    with pytest.raises(BackendFailure) as caught:
        await getattr(adapter, operation)(request)
    if operation == "generate_answer":
        assert caught.value.partial_result.chunks[0].text == "Evidence."
    assert native.query_calls == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "response",
    [
        None,
        {"status": "failure"},
        {
            "status": "success",
            "llm_response": {"content": None},
        },
    ],
)
async def test_direct_generation_rejects_invalid_native_response(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    response: object,
) -> None:
    """Do not present missing bypass output as a successful empty answer."""
    adapter, native = boundary_service
    native.query_response = response
    with pytest.raises(BackendFailure):
        await adapter.generate_text("question")
    assert native.query_calls == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "operation",
    [
        "prepare_prompt",
        "generate_answer",
        "stream_answer",
    ],
)
async def test_no_results_does_not_publish_backend_placeholder(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    operation: str,
) -> None:
    """An explicit native no-results response remains empty in public outputs."""
    adapter, native = boundary_service
    native.query_response = {
        "status": "failure",
        "metadata": {"failure_reason": "no_results"},
        "data": {},
        "llm_response": {"content": "No results placeholder"},
    }
    request = GenerationRequest(retrieval=RetrievalRequest(query="question"))
    if operation == "stream_answer":
        events = [event async for event in adapter.stream_answer(request)]
        assert [event.kind for event in events] == ["retrieval", "completed"]
        result = events[-1].result
    else:
        result = await getattr(adapter, operation)(request)
    assert result.retrieval.status == "empty"
    assert (result.text if operation == "prepare_prompt" else result.response) == ""
    assert result.retrieval.references == ()
    assert native.query_calls == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("content", ["Cached answer.", None])
async def test_stream_without_iterator_distinguishes_cache_from_missing_output(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    content: str | None,
) -> None:
    """Cached text completes without fake deltas; missing output fails with evidence."""
    adapter, native = boundary_service
    native.query_response["llm_response"] = {"content": content}
    request = GenerationRequest(retrieval=RetrievalRequest(query="question"))
    events = []
    if content is None:
        with pytest.raises(BackendFailure, match="stream is unavailable") as caught:
            async for event in adapter.stream_answer(request):
                events.append(event)
        assert [event.kind for event in events] == ["retrieval"]
        assert caught.value.partial_result.complete is False
        assert caught.value.partial_result.retrieval.chunks[0].text == "Evidence."
    else:
        events = [event async for event in adapter.stream_answer(request)]
        assert [event.kind for event in events] == ["retrieval", "completed"]
        assert events[-1].result.response == content


@pytest.mark.asyncio
async def test_invalid_stream_delta_closes_iterator_and_preserves_partial_output(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """Reject non-text deltas without losing prior output or leaking the iterator."""
    adapter, native = boundary_service
    closed = []

    async def deltas() -> AsyncIterator[object]:
        """Expose one valid delta followed by a malformed provider event."""
        try:
            yield "first"
            yield {"invalid": "delta"}
        finally:
            closed.append(True)

    native.query_response["llm_response"] = {"response_iterator": deltas()}
    events = []
    with pytest.raises(BackendFailure, match="non-text delta") as caught:
        async for event in adapter.stream_answer(
            GenerationRequest(
                retrieval=RetrievalRequest(query="question"),
            )
        ):
            events.append(event)
    assert [event.kind for event in events] == ["retrieval", "text_delta"]
    assert caught.value.partial_result.response == "first"
    assert caught.value.partial_result.complete is False
    assert closed == [True]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "controls,error",
    [
        ({"profile": "missing"}, InvalidArgument),
        ({"rerank": True}, UnsupportedCapability),
    ],
)
async def test_unsupported_retrieval_controls_do_not_call_native(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    controls: dict[str, object],
    error: type[Exception],
) -> None:
    """Invalid profiles and unconfigured reranking fail before a provider call."""
    adapter, native = boundary_service
    with pytest.raises(error):
        await adapter.query_context(RetrievalRequest(query="question", **controls))
    assert native.query_calls == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("limit", [0, -1, True, 1.5])
async def test_search_rejects_invalid_limits(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    limit: object,
) -> None:
    """Reject booleans, fractions and nonpositive limits instead of scanning labels."""
    adapter, _ = boundary_service
    with pytest.raises(InvalidArgument, match="limit"):
        await adapter.search_graph("query", limit)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "cursor",
    [
        "not-json",
        "[]",
        "{}",
        '{"limit":10,"order":"id","descending":false,"state":null,"page":0}',
        '{"limit":10,"order":"id","descending":false,"state":null,"page":true}',
    ],
)
async def test_listing_rejects_malformed_cursors(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    cursor: str,
) -> None:
    """Malformed or nonpositive page positions cannot silently restart pagination."""
    adapter, _ = boundary_service
    with pytest.raises(InvalidArgument, match="cursor"):
        await adapter.list_documents(
            PageRequest(
                limit=10,
                order_by="id",
                descending=False,
                cursor=cursor,
            )
        )


@pytest.mark.asyncio
@pytest.mark.parametrize("chunks", [[], [""], ["  "], ["valid", 123]])
async def test_custom_chunks_reject_invalid_batch_before_insertion(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    chunks: list[object],
) -> None:
    """A malformed supplied segmentation never reaches native extraction."""
    adapter, _ = boundary_service
    with pytest.raises(InvalidArgument, match="chunk"):
        await adapter.ingest_chunks(DocumentInput(content="source"), chunks)


@pytest.mark.asyncio
async def test_custom_chunks_reject_unpreservable_origin(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """Source metadata must not be silently discarded by custom insertion."""
    adapter, _ = boundary_service
    with pytest.raises(UnsupportedCapability, match="origin"):
        await adapter.ingest_chunks(
            DocumentInput(
                content="source",
                origin=SourceOrigin(location="source.txt"),
            ),
            ["chunk"],
        )


@pytest.mark.asyncio
@pytest.mark.parametrize("weight", [-1, True, "1", float("inf"), float("nan")])
async def test_relation_weight_is_validated_before_mutation(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    weight: object,
) -> None:
    """Reject invalid graph weights instead of storing misleading numeric values."""
    adapter, _ = boundary_service
    with pytest.raises(InvalidArgument, match="weight"):
        await adapter.create_relation(
            RelationRecord(
                source="A",
                target="B",
                properties={"description": "edge", "weight": weight},
            )
        )


@pytest.mark.asyncio
async def test_closed_adapter_rejects_queries_without_native_execution(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """Closing releases ownership and prevents subsequent reads from a stale native."""
    adapter, native = boundary_service
    await adapter.close()
    with pytest.raises(RuntimeUnavailable):
        await adapter.query_data(RetrievalRequest(query="question"))
    assert native.query_calls == 0


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "operation",
    [
        "get_document",
        "get_document_content",
        "get_chunk",
        "list_document_chunks",
    ],
)
async def test_absent_records_raise_not_found(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    operation: str,
) -> None:
    """Absent persistent records stay distinct from successful empty content."""
    adapter, _ = boundary_service
    with pytest.raises(NotFound):
        await getattr(adapter, operation)("missing")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "response",
    [
        None,
        [],
        {"status": "failure", "metadata": {"failure_reason": "provider"}},
        {"status": "success", "data": {"chunks": [{"chunk_id": "c", "content": 3}]}},
    ],
)
async def test_malformed_retrieval_is_not_reported_as_empty(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    response: object,
) -> None:
    """Invalid backend payloads must not look like a successful search miss."""
    adapter, native = boundary_service
    native.query_response = response
    with pytest.raises(BackendFailure) as caught:
        await adapter.query_data(RetrievalRequest(query="question"))
    assert caught.value.effects == "none"
    assert native.query_calls == 1


@pytest.mark.asyncio
async def test_generation_rejects_unknown_options_before_calling_model(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """Unrecognized generation settings cannot be silently ignored."""
    adapter, native = boundary_service
    with pytest.raises(InvalidArgument, match="option"):
        await adapter.generate_answer(
            GenerationRequest(
                retrieval=RetrievalRequest(query="question"),
                options={"unknown": True},
            )
        )
    assert native.query_calls == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("operation", ["status", "tracking"])
async def test_document_tracking_rejects_non_object_backend_results(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    operation: str,
) -> None:
    """A malformed native tracking response is a backend failure, not absence."""
    adapter, native = boundary_service
    native.replies[operation] = []
    with pytest.raises(BackendFailure, match="Invalid native"):
        if operation == "status":
            await adapter.get_document_status("document")
        else:
            await adapter.get_processing_status(ProcessingHandle(handle_id="track"))


@pytest.mark.asyncio
async def test_full_document_requires_actual_text_in_persisted_record(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """Corrupted KV content cannot be exposed as valid document text."""
    adapter, native = boundary_service
    await native.full_docs.upsert({"corrupt": {"content": 123}})
    with pytest.raises(BackendFailure, match="full document text"):
        await adapter.get_document_content("corrupt")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "controls",
    [
        {"limit": 1},
        {"limit": 201},
        {"limit": 10, "order_by": "unknown"},
    ],
)
async def test_listing_rejects_unsupported_native_controls(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    controls: dict[str, object],
) -> None:
    """Unsupported bounds and ordering cannot be silently clamped or ignored."""
    adapter, _ = boundary_service
    with pytest.raises(UnsupportedCapability):
        await adapter.list_documents(PageRequest(**controls))


@pytest.mark.asyncio
@pytest.mark.parametrize("operation", ["ingest_documents", "enqueue_documents"])
async def test_empty_ingestion_is_rejected_without_effects(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    operation: str,
) -> None:
    """An empty batch is invalid and must not acquire a processing handle."""
    adapter, _ = boundary_service
    with pytest.raises(InvalidArgument, match="At least one document") as caught:
        await getattr(adapter, operation)([])
    assert caught.value.effects == "none"
    assert not any((await adapter.get_processing_status()).values())


@pytest.mark.asyncio
async def test_unknown_export_format_does_not_create_destination(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    tmp_path: Path,
) -> None:
    """Reject unsupported formats before opening the destination."""
    adapter, _ = boundary_service
    destination = tmp_path / "export.unknown"
    with pytest.raises(UnsupportedCapability, match="format"):
        await adapter.export_data(
            ExportRequest(
                destination=str(destination),
                format="unknown",
            )
        )
    assert not destination.exists()


@pytest.mark.asyncio
@pytest.mark.parametrize("busy_flag", ["busy", "scanning"])
async def test_cache_clear_respects_other_pipeline_owner(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    busy_flag: str,
) -> None:
    """Conflicting cache maintenance cannot steal or release another reservation."""
    adapter, _ = boundary_service
    status = await get_namespace_data(
        "pipeline_status",
        workspace=adapter.config.workspace,
    )
    lock = get_namespace_lock("pipeline_status", workspace=adapter.config.workspace)
    async with lock:
        status[busy_flag] = True
        status["busy_owner"] = "other-owner"
    try:
        with pytest.raises(Conflict, match="pipeline work"):
            await adapter.clear_cache()
        assert status[busy_flag] is True
        assert status["busy_owner"] == "other-owner"
    finally:
        async with lock:
            status[busy_flag] = False
            status["busy_owner"] = None


@pytest.mark.asyncio
async def test_shutdown_timeout_preserves_inflight_query_and_allows_close_retry(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """A drain timeout blocks new work without destroying the active operation."""
    adapter, native = boundary_service
    original_config = adapter.config
    adapter.config = replace(original_config, close_timeout=0.01)
    native.query_release = asyncio.Event()
    running = asyncio.create_task(
        adapter.query_data(
            RetrievalRequest(query="question"),
        )
    )
    try:
        async with asyncio.timeout(original_config.close_timeout):
            await native.query_started.wait()
        with pytest.raises(Timeout, match="shutdown"):
            await adapter.close()
        assert not running.done()
        with pytest.raises(RuntimeUnavailable):
            await adapter.query_data(RetrievalRequest(query="new question"))
        native.query_release.set()
        async with asyncio.timeout(original_config.close_timeout):
            assert (await running).chunks[0].text == "Evidence."
        assert native.query_calls == 1
    finally:
        native.query_release.set()
        if not running.done():
            running.cancel()
        await asyncio.gather(running, return_exceptions=True)
        adapter.config = original_config
    await adapter.close()


@pytest.mark.asyncio
async def test_storage_finalize_failure_retries_only_unreleased_resources(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """Partial shutdown retains ownership without finalizing released storages twice."""
    adapter, native = boundary_service
    calls = {"documents": 0, "chunks": 0}
    finalize_documents = native.full_docs.finalize
    finalize_chunks = native.text_chunks.finalize
    failure = ValueError("Controlled chunk storage finalization failure")

    async def documents() -> None:
        """Count the actual document storage releases."""
        calls["documents"] += 1
        await finalize_documents()

    async def chunks() -> None:
        """Fail once before releasing the native chunk storage."""
        calls["chunks"] += 1
        if calls["chunks"] == 1:
            raise failure
        await finalize_chunks()

    native.full_docs.finalize = documents
    native.text_chunks.finalize = chunks
    with pytest.raises(BackendFailure) as caught:
        await adapter.close()
    assert failure in caught.value.__cause__.exceptions
    assert calls == {"documents": 1, "chunks": 1}
    await adapter.close()
    assert calls == {"documents": 1, "chunks": 2}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "changes,error",
    [
        ({"workspace": " "}, InvalidArgument),
        ({"embedding_dimension": 0}, InvalidArgument),
        ({"embedding_max_tokens": 0}, InvalidArgument),
        ({"close_timeout": float("inf")}, InvalidArgument),
        ({"profiles": {"other": {"mode": "naive"}}}, InvalidArgument),
        ({"profiles": {"padrao": {"mode": "bypass"}}}, UnsupportedCapability),
    ],
)
async def test_invalid_service_configuration_never_constructs_native(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    changes: dict[str, object],
    error: type[Exception],
) -> None:
    """Invalid ownership and retrieval configuration must fail before resource I/O."""
    adapter, _ = boundary_service
    constructed = []

    def forbidden_factory(**options: object) -> object:
        """Record an unexpected attempt to allocate native resources."""
        constructed.append(options)
        raise AssertionError("Invalid configuration must not construct LightRAG")

    with pytest.raises(error):
        LightRAGAdapter(
            replace(adapter.config, **changes), native_factory=forbidden_factory
        )
    assert constructed == []


@pytest.mark.asyncio
@pytest.mark.parametrize("reply", [None, "", 3])
async def test_ingestion_requires_native_tracking_identity(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    reply: object,
) -> None:
    """A missing tracking identity is a failure with uncertain mutation effects."""
    adapter, native = boundary_service
    native.replies["insert"] = reply
    with pytest.raises(BackendFailure, match="tracking identity") as caught:
        await adapter.ingest_documents([DocumentInput(content="source")])
    assert caught.value.effects == "possible"
    assert caught.value.partial_result.handle is None
    assert native.insert_calls == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("records", [None, {}, {"one": {}, "two": {}}])
async def test_ingestion_does_not_invent_identity_from_ambiguous_tracking(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    records: object,
) -> None:
    """Retain the handle but report unknown identity when tracking is ambiguous."""
    adapter, native = boundary_service
    native.replies["tracking"] = records
    if records is None:
        with pytest.raises(BackendFailure, match="invalid document tracking") as caught:
            await adapter.ingest_documents([DocumentInput(content="source")])
        result = caught.value.partial_result
        assert result.items == ()
    else:
        result = await adapter.ingest_documents([DocumentInput(content="source")])
        assert result.items[0].document_id is None
        assert result.items[0].state == "unknown"
    assert result.handle.handle_id == "tracking-handle"
    assert native.insert_calls == 1


@pytest.mark.asyncio
async def test_ingestion_preserves_non_ingestion_partial_error_result(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """Do not replace a provider's already classified partial-result contract."""
    adapter, native = boundary_service
    partial = GenerationResult(
        response="known output", retrieval_status="not_requested"
    )
    failure = BackendFailure("provider failed", partial_result=partial)
    native.insert_failure = failure
    with pytest.raises(BackendFailure) as caught:
        await adapter.ingest_documents([DocumentInput(content="source")])
    assert caught.value is failure
    assert caught.value.partial_result is partial
    assert native.insert_calls == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "reply",
    [
        {"status": "success"},
        {"status": "unknown"},
        {"status": "success", "status_code": "200"},
    ],
)
async def test_deletion_rejects_unknown_status_and_non_numeric_codes(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    reply: dict[str, object],
) -> None:
    """Accept an optional absent status code, but never accept malformed outcomes."""
    adapter, native = boundary_service
    native.replies["delete"] = reply
    if reply == {"status": "success"}:
        result = await adapter.delete_document("document")
        assert result.outcome == "completed"
        assert result.details == {"native_status": "success"}
    else:
        with pytest.raises(BackendFailure) as caught:
            await adapter.delete_document("document")
        assert caught.value.effects == "possible"


@pytest.mark.asyncio
async def test_unknown_chunk_association_is_not_reported_as_complete(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A backend omitting chunk association must expose unknown completeness."""
    adapter, native = boundary_service
    await native.doc_status.upsert({"legacy": {"status": "processed"}})
    read_status = native.doc_status.get_by_id

    async def omit_association(document_id: str) -> dict[str, object]:
        """Simulate a storage response without its optional association field."""
        record = await read_status(document_id)
        record.pop("chunks_list", None)
        return record

    monkeypatch.setattr(native.doc_status, "get_by_id", omit_association)
    result = await adapter.list_document_chunks("legacy")
    assert result.items == ()
    assert result.has_more is None
    assert result.total is None


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "graph,error",
    [
        (
            GraphInput(
                entities=(EntityRecord(entity_id="A", name="Alias", description="A"),)
            ),
            UnsupportedCapability,
        ),
        (
            GraphInput(entities=(EntityRecord(entity_id="A", name="A"),)),
            InvalidArgument,
        ),
        (
            GraphInput(
                relations=(RelationRecord(source="A", target="B", relation_id="edge"),)
            ),
            UnsupportedCapability,
        ),
        (
            GraphInput(
                chunks=(ChunkRecord(chunk_id="c", text="source", document_id="doc"),)
            ),
            UnsupportedCapability,
        ),
        (
            GraphInput(
                relations=(
                    RelationRecord(
                        source="A",
                        target="B",
                        properties={"description": "edge", "keywords": "link"},
                    ),
                )
            ),
            InvalidArgument,
        ),
    ],
)
async def test_custom_graph_rejects_unrepresentable_or_unlinked_records(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    graph: GraphInput,
    error: type[Exception],
) -> None:
    """Reject unsupported identity/association contracts before graph storage writes."""
    adapter, native = boundary_service
    before = await native.chunk_entity_relation_graph.get_all_labels()
    with pytest.raises(error):
        await adapter.ingest_graph(graph)
    assert await native.chunk_entity_relation_graph.get_all_labels() == before


@pytest.mark.asyncio
@pytest.mark.parametrize("operation", ["entity", "relation"])
async def test_graph_creation_rejects_independent_native_identifiers(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
    operation: str,
) -> None:
    """Native identities cannot silently discard caller-supplied independent IDs."""
    adapter, _ = boundary_service
    with pytest.raises(UnsupportedCapability):
        if operation == "entity":
            await adapter.create_entity(
                EntityRecord(
                    entity_id="A",
                    name="Alias",
                    description="source",
                )
            )
        else:
            await adapter.create_relation(
                RelationRecord(
                    source="A",
                    target="B",
                    relation_type="independent",
                )
            )


@pytest.mark.asyncio
async def test_stream_closes_resource_when_evidence_translation_fails(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """Reject malformed evidence before publishing events, still closing its stream."""
    adapter, native = boundary_service
    closed = []

    class UnusedStream:
        """Record cleanup of a resource acquired before response validation."""

        async def aclose(self) -> None:
            """Release the acquired response without ever consuming it."""
            closed.append(True)

    native.query_response = {
        "status": "failure",
        "metadata": {"failure_reason": "backend"},
        "llm_response": {"response_iterator": UnusedStream()},
    }
    with pytest.raises(BackendFailure, match="retrieval failed"):
        async for _ in adapter.stream_answer(
            GenerationRequest(
                retrieval=RetrievalRequest(query="question"),
            )
        ):
            pytest.fail("Invalid retrieval must not publish events")
    assert closed == [True]


@pytest.mark.asyncio
async def test_empty_stream_without_text_or_iterator_completes_empty(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """A genuine search miss requires neither response text nor a stream handle."""
    adapter, native = boundary_service
    native.query_response = {"status": "success", "data": {}, "llm_response": {}}
    events = [
        event
        async for event in adapter.stream_answer(
            GenerationRequest(
                retrieval=RetrievalRequest(query="question"),
            )
        )
    ]
    assert [event.kind for event in events] == ["retrieval", "completed"]
    assert events[-1].result.response == ""
    assert events[-1].result.retrieval_status == "empty"


@pytest.mark.asyncio
async def test_stream_preserves_existing_partial_result_without_cleanup_method(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """Honor provider-owned partial diagnostics even for a non-owning iterator."""
    adapter, native = boundary_service
    partial = GenerationResult(
        response="provider partial", retrieval_status="not_requested"
    )
    failure = BackendFailure("stream failed", partial_result=partial)

    class FailingIterator:
        """A non-owning async iterator need not expose an aclose method."""

        def __aiter__(self) -> "FailingIterator":
            """Return the streaming interface."""
            return self

        async def __anext__(self) -> str:
            """Preserve the exact provider error instead of replacing its result."""
            raise failure

    native.query_response["llm_response"] = {"response_iterator": FailingIterator()}
    with pytest.raises(BackendFailure) as caught:
        async for _ in adapter.stream_answer(
            GenerationRequest(
                retrieval=RetrievalRequest(query="question"),
            )
        ):
            pass
    assert caught.value is failure
    assert caught.value.partial_result is partial


@pytest.mark.asyncio
async def test_native_generation_consumes_existing_llm_queue_once_per_request(
    boundary_service: tuple[LightRAGAdapter, BoundaryNative],
) -> None:
    """Exercise real LightRAG generation with the existing queued model."""
    configured, _ = boundary_service
    await configured.close()

    def first(request: ModelRequestDump) -> AIMessage:
        """Check the complete request before consuming the first scripted answer."""
        assert [
            (message["type"], message["content"]) for message in request["messages"]
        ] == [
            ("system", "Instruction"),
            ("human", "First question"),
        ]
        return AIMessage(content="First answer")

    def second(request: ModelRequestDump) -> AIMessage:
        """Require a distinct second question to detect duplicates or stale prompts."""
        assert [
            (message["type"], message["content"]) for message in request["messages"]
        ] == [
            ("system", "Instruction"),
            ("human", "Second question"),
        ]
        return AIMessage(content="Second answer")

    queue = ResponseQueue(
        "rag-generation",
        [
            QueuedStep("first", first),
            QueuedStep("second", second),
        ],
    )
    model = ScriptedChatModel(messages=queue, disable_streaming=True)

    async def queued_model(
        prompt: str,
        system_prompt: str | None = None,
        history_messages: list[dict[str, str]] | None = None,
        **kwargs: object,
    ) -> str:
        """Adapt the native callback signature to the existing inspecting chat fake."""
        messages = []
        if system_prompt is not None:
            messages.append({"role": "system", "content": system_prompt})
        messages.extend(history_messages or [])
        messages.append({"role": "user", "content": prompt})
        response = await model.ainvoke(messages)
        assert isinstance(response.content, str)
        return response.content

    adapter = LightRAGAdapter(replace(configured.config, language_model=queued_model))
    await adapter.open()
    try:
        for question, answer in (
            ("First question", "First answer"),
            ("Second question", "Second answer"),
        ):
            result = await adapter.generate_text(question, instruction="Instruction")
            assert result.response == answer
            assert result.references == ()
            assert result.retrieval_status == "not_requested"
        assert queue.consumed == ["first", "second"]
        assert queue.remaining == ()
        assert len(model.received_requests) == 2
        with pytest.raises(BackendFailure, match="Direct generation failed"):
            await adapter.generate_text("Unexpected extra question")
        assert len(model.received_requests) == 3
        assert queue.consumed == ["first", "second"]
    finally:
        await adapter.close()

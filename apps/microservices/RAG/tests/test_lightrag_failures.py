"""Exercise public failure behavior with real local storages and controlled stubs."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import aclosing
from pathlib import Path

import pytest
import pytest_asyncio
from lightrag import LightRAG
from lightrag.base import DeletionResult

from domain.models import JSONObject
from domain.rag_and_graph import (
    BackendFailure,
    ChunkRecord,
    Conflict,
    DocumentInput,
    EntityRecord,
    GenerationRequest,
    GraphInput,
    IngestionItem,
    IngestionResult,
    InvalidArgument,
    KnowledgeScope,
    ProcessingHandle,
    RelationRecord,
    RetrievalRequest,
    Timeout,
    UnsupportedCapability,
)
from infrastructure.lightrag_adapter import LightRAGAdapter, LightRAGConfig


async def unused_provider(*args: object, **kwargs: object) -> object:
    """Reject accidental provider calls in deterministic tests."""
    raise AssertionError("This test must not call a provider.")


class ControlledStream:
    """Yield one delta, then finish, fail or wait for external cancellation."""

    def __init__(
        self,
        failure: BaseException | None = None,
        cleanup_failure: BaseException | None = None,
        *,
        block: bool = False,
    ) -> None:
        """Configure independent consumption and cleanup outcomes."""
        self.failure = failure
        self.cleanup_failure = cleanup_failure
        self.block = block
        self.started = asyncio.Event()
        self.release = asyncio.Event()
        self.sent = False
        self.close_calls = 0

    def __aiter__(self) -> "ControlledStream":
        """Return this resource-owning asynchronous iterator."""
        return self

    async def __anext__(self) -> str:
        """Expose a known partial response before any failure or cancellation."""
        if not self.sent:
            self.sent = True
            return "partial answer"
        self.started.set()
        if self.block:
            await self.release.wait()
        if self.failure is not None:
            raise self.failure
        raise StopAsyncIteration

    async def aclose(self) -> None:
        """Record release even when reporting a controlled cleanup failure."""
        self.close_calls += 1
        if self.cleanup_failure is not None:
            raise self.cleanup_failure


class ControlledNative(LightRAG):
    """Retain native local storage lifecycle while controlling boundary outcomes."""

    def __post_init__(self, addon_params: dict[str, object] | None) -> None:
        """Initialize real storage resources and per-test controls."""
        super().__post_init__(addon_params)
        self.tracking_failure: BaseException | None = None
        self.insertions: list[str | None] = []
        self.graph_calls: list[JSONObject] = []
        self.stream: ControlledStream | None = None
        self.query_calls = 0
        self.deletion = DeletionResult("success", "test", "Deleted")
        self.deletions = 0
        self.merges: list[JSONObject] = []

    async def amerge_entities(
        self,
        sources: list[str],
        target: str,
        merge_strategy: dict[str, str] | None = None,
        target_entity_data: JSONObject | None = None,
    ) -> JSONObject:
        """Capture valid merge calls without substituting persistence assertions."""
        self.merges.append(
            {
                "sources": sources,
                "target": target,
                "policy": merge_strategy,
                "properties": target_entity_data,
            }
        )
        return {"entity_name": target}

    async def ainsert(
        self,
        text: str,
        ids: str | None = None,
        file_paths: str | None = None,
    ) -> str:
        """Persist pending data without requiring extraction in failure tests."""
        self.insertions.append(ids)
        return await self.apipeline_enqueue_documents(
            text, ids=ids, file_paths=file_paths
        )

    async def aget_docs_by_ids(self, doc_ids: str | list[str]) -> dict[str, object]:
        """Interrupt the second read after the actual enqueue has succeeded."""
        if doc_ids == "second" and self.tracking_failure is not None:
            raise self.tracking_failure
        return await super().aget_docs_by_ids(doc_ids)

    async def ainsert_custom_kg(self, payload: JSONObject) -> None:
        """Capture the validated native payload without mutating a graph."""
        self.graph_calls.append(payload)

    async def aquery_llm(self, *args: object, **kwargs: object) -> dict[str, object]:
        """Return evidence and the controlled stream from a single native call."""
        self.query_calls += 1
        return {
            "status": "success",
            "metadata": {},
            "data": {
                "entities": [],
                "relationships": [],
                "chunks": [
                    {"chunk_id": "chunk", "content": "source text", "reference_id": "1"}
                ],
                "references": [{"reference_id": "1", "file_path": "source.txt"}],
            },
            "llm_response": {"response_iterator": self.stream},
        }

    async def adelete_by_doc_id(self, document_id: str) -> DeletionResult:
        """Return the native outcome without deleting files or stored records."""
        self.deletions += 1
        return self.deletion


@pytest_asyncio.fixture
async def service(
    tmp_path: Path,
) -> AsyncIterator[tuple[LightRAGAdapter, ControlledNative]]:
    """Open and close actual local storages for each controlled scenario."""
    adapter = LightRAGAdapter(
        LightRAGConfig(
            scope=KnowledgeScope(corpus_id=tmp_path.name),
            workspace=tmp_path.name,
            working_dir=tmp_path,
            language_model=unused_provider,
            embedding=unused_provider,
            embedding_dimension=1024,
            embedding_model="unused",
            embedding_max_tokens=10,
            model_name="unused",
            close_timeout=5.0,
        ),
        native_factory=ControlledNative,
    )
    await adapter.open()
    try:
        assert isinstance(adapter._native, ControlledNative)
        yield adapter, adapter._native
    finally:
        await adapter.close()


@pytest.mark.asyncio
@pytest.mark.parametrize("enqueue", [False, True])
@pytest.mark.parametrize("error_type", [TimeoutError, Timeout, Conflict, ValueError])
async def test_ingestion_preserves_type_progress_and_handle(
    service: tuple[LightRAGAdapter, ControlledNative],
    enqueue: bool,
    error_type: type,
) -> None:
    """Keep progress after real enqueue; never retry or reclassify a public error."""
    adapter, native = service
    original = error_type("Controlled tracking failure")
    native.tracking_failure = original
    operation = adapter.enqueue_documents if enqueue else adapter.ingest_documents
    expected = (
        Timeout
        if error_type is TimeoutError
        else (BackendFailure if error_type is ValueError else error_type)
    )
    with pytest.raises(expected) as caught:
        await operation(
            [
                DocumentInput(document_id="first", content="First retained source."),
                DocumentInput(document_id="second", content="Second retained source."),
            ]
        )
    failure = caught.value
    assert failure is original or failure.__cause__ is original
    assert failure.effects == "possible"
    assert failure.partial_result.items[0].document_id == "first"
    assert failure.partial_result.handle is not None
    tracked = await native.aget_docs_by_track_id(
        failure.partial_result.handle.handle_id
    )
    assert "second" in tracked
    assert await adapter.get_document_content("second") == "Second retained source."
    if not enqueue:
        assert native.insertions == ["first", "second"]


@pytest.mark.asyncio
async def test_public_ingestion_partial_result_keeps_confirmed_effects(
    service: tuple[LightRAGAdapter, ControlledNative],
) -> None:
    """Merge a per-input partial result into the batch without losing its handle."""
    adapter, native = service
    failure = Timeout(
        "Partial native result",
        effects="confirmed",
        partial_result=IngestionResult(
            items=(IngestionItem(position=0, document_id="second", state="pending"),),
            handle=ProcessingHandle(handle_id="known-handle"),
            effects="confirmed",
        ),
    )
    native.tracking_failure = failure
    with pytest.raises(Timeout) as caught:
        await adapter.ingest_documents(
            [
                DocumentInput(document_id="first", content="first"),
                DocumentInput(document_id="second", content="second"),
            ]
        )
    assert caught.value is failure
    assert failure.effects == failure.partial_result.effects == "confirmed"
    assert [item.position for item in failure.partial_result.items] == [0, 1]
    assert failure.partial_result.handle.handle_id == "known-handle"


@pytest.mark.asyncio
async def test_ingestion_preserves_python_cancellation(
    service: tuple[LightRAGAdapter, ControlledNative],
) -> None:
    """Do not turn cancellation after an enqueue into a generic backend failure."""
    adapter, native = service
    original = asyncio.CancelledError()
    native.tracking_failure = original
    with pytest.raises(asyncio.CancelledError) as caught:
        await adapter.ingest_documents(
            [DocumentInput(document_id="second", content="retained")]
        )
    assert caught.value is original
    assert native.insertions == ["second"]


def custom_graph(properties: JSONObject) -> GraphInput:
    """Build a graph with valid endpoints and a traceable supplied chunk."""
    return GraphInput(
        entities=tuple(
            EntityRecord(entity_id=name, name=name, description=name)
            for name in ("A", "B")
        ),
        relations=(RelationRecord(source="A", target="B", properties=properties),),
        chunks=(ChunkRecord(chunk_id="source", text="A relates to B"),),
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "properties",
    [
        {"description": "connected"},
        {"description": "connected", "keywords": None},
        {"description": "connected", "keywords": []},
        {"description": "connected", "keywords": 1},
        {"description": "", "keywords": "connected"},
        {"description": "connected", "keywords": "connected", "source_id": "absent"},
    ],
)
async def test_invalid_custom_graph_never_reaches_native_mutation(
    service: tuple[LightRAGAdapter, ControlledNative],
    properties: JSONObject,
) -> None:
    """Reject the complete invalid graph before any chunk or graph write."""
    adapter, native = service
    with pytest.raises(InvalidArgument):
        await adapter.ingest_graph(custom_graph(properties))
    assert native.graph_calls == []


@pytest.mark.asyncio
@pytest.mark.parametrize("keywords", ["connected", ""])
async def test_custom_graph_forwards_native_required_fields(
    service: tuple[LightRAGAdapter, ControlledNative],
    keywords: str,
) -> None:
    """Accept the native string contract, including an empty keyword string."""
    adapter, native = service
    result = await adapter.ingest_graph(
        custom_graph(
            {
                "description": "connected",
                "keywords": keywords,
                "source_id": "source",
            }
        )
    )
    assert result.outcome == "completed"
    assert len(native.graph_calls) == 1
    assert native.graph_calls[0]["relationships"][0]["keywords"] == keywords


@pytest.mark.asyncio
async def test_stream_completes_only_after_cleanup(
    service: tuple[LightRAGAdapter, ControlledNative],
) -> None:
    """Completion proves the iterator is already closed, without a second query."""
    adapter, native = service
    native.stream = ControlledStream()
    kinds = []
    async for event in adapter.stream_answer(
        GenerationRequest(retrieval=RetrievalRequest(query="q"))
    ):
        kinds.append(event.kind)
        if event.kind == "completed":
            assert native.stream.close_calls == 1
            assert event.result.response == "partial answer"
            assert event.result.complete
    assert kinds == ["retrieval", "text_delta", "completed"]
    assert native.query_calls == 1


@pytest.mark.asyncio
async def test_stream_delivers_delta_before_producer_finishes(
    service: tuple[LightRAGAdapter, ControlledNative],
) -> None:
    """Reject buffering by requiring delivery while native completion is blocked."""
    adapter, native = service
    native.stream = ControlledStream(block=True)
    received_delta = asyncio.Event()
    events = []

    async def consume() -> None:
        """Signal consumer delivery independently of native producer progress."""
        async for event in adapter.stream_answer(
            GenerationRequest(retrieval=RetrievalRequest(query="q"))
        ):
            events.append(event)
            if event.kind == "text_delta":
                received_delta.set()

    task = asyncio.create_task(consume())
    try:
        async with asyncio.timeout(adapter.config.close_timeout):
            await native.stream.started.wait()
            await received_delta.wait()
        assert not native.stream.release.is_set()
        assert not task.done()
        assert [event.kind for event in events] == ["retrieval", "text_delta"]
        assert events[1].text == "partial answer"
        assert native.stream.close_calls == 0
        native.stream.release.set()
        await asyncio.wait_for(task, timeout=adapter.config.close_timeout)
        assert events[-1].kind == "completed"
        assert native.stream.close_calls == 1
    finally:
        native.stream.release.set()
        if not task.done():
            task.cancel()
        await asyncio.gather(task, return_exceptions=True)


@pytest.mark.asyncio
@pytest.mark.parametrize("failure_type", [OSError, TimeoutError, Conflict, type(None)])
@pytest.mark.parametrize("cleanup_fails", [False, True])
async def test_stream_failures_preserve_partial_output_and_primary_cause(
    service: tuple[LightRAGAdapter, ControlledNative],
    failure_type: type,
    cleanup_fails: bool,
) -> None:
    """Cover consumption, timeout, public errors and simultaneous cleanup failures."""
    adapter, native = service
    failure = None if failure_type is type(None) else failure_type("Consume failed")
    cleanup = OSError("Close failed") if cleanup_fails else None
    native.stream = ControlledStream(failure, cleanup)
    events = []
    expected = (
        Timeout
        if failure_type is TimeoutError
        else (Conflict if failure_type is Conflict else BackendFailure)
    )
    if failure is None and cleanup is None:
        async for event in adapter.stream_answer(
            GenerationRequest(retrieval=RetrievalRequest(query="q"))
        ):
            events.append(event)
        assert events[-1].kind == "completed"
        return
    with pytest.raises(expected) as caught:
        async for event in adapter.stream_answer(
            GenerationRequest(retrieval=RetrievalRequest(query="q"))
        ):
            events.append(event)
    assert all(event.kind != "completed" for event in events)
    assert caught.value.partial_result.response == "partial answer"
    assert not caught.value.partial_result.complete
    assert caught.value.partial_result.references[0].location == "source.txt"
    original = failure if failure is not None else cleanup
    assert caught.value is original or caught.value.__cause__ is original
    if failure is not None and cleanup is not None:
        assert any("cleanup" in note for note in failure.__notes__)
    assert native.stream.close_calls == 1
    assert native.query_calls == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("cleanup_fails", [False, True])
async def test_early_stream_close_releases_native_iterator(
    service: tuple[LightRAGAdapter, ControlledNative],
    cleanup_fails: bool,
) -> None:
    """Consumer closure must not become success or be replaced by a cleanup error."""
    adapter, native = service
    native.stream = ControlledStream(
        cleanup_failure=OSError() if cleanup_fails else None
    )
    async with aclosing(
        adapter.stream_answer(GenerationRequest(retrieval=RetrievalRequest(query="q")))
    ) as stream:
        assert (await anext(stream)).kind == "retrieval"
        assert (await anext(stream)).kind == "text_delta"
    assert native.stream.close_calls == 1
    assert adapter._active == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("cleanup_fails", [False, True])
async def test_stream_task_cancellation_survives_cleanup_failure(
    service: tuple[LightRAGAdapter, ControlledNative],
    cleanup_fails: bool,
) -> None:
    """Cancel a blocked real task after a delta; release resources without success."""
    adapter, native = service
    native.stream = ControlledStream(
        cleanup_failure=OSError() if cleanup_fails else None, block=True
    )
    events = []

    async def consume() -> None:
        """Consume until the task is cancelled while awaiting the next delta."""
        async for event in adapter.stream_answer(
            GenerationRequest(retrieval=RetrievalRequest(query="q"))
        ):
            events.append(event)

    task = asyncio.create_task(consume())
    try:
        await asyncio.wait_for(
            native.stream.started.wait(),
            timeout=adapter.config.close_timeout,
        )
        assert [event.kind for event in events] == ["retrieval", "text_delta"]
        task.cancel()
        with pytest.raises(asyncio.CancelledError) as caught:
            await asyncio.wait_for(task, timeout=adapter.config.close_timeout)
    finally:
        native.stream.release.set()
        if not task.done():
            task.cancel()
        await asyncio.gather(task, return_exceptions=True)
    if cleanup_fails:
        assert any("cleanup" in note for note in caught.value.__notes__)
    assert native.stream.close_calls == 1
    assert all(event.kind != "completed" for event in events)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "status,code,error_type",
    [
        ("success", 200, None),
        ("not_found", 404, None),
        ("not_allowed", 403, Conflict),
        ("fail", 409, Conflict),
        ("fail", 500, BackendFailure),
    ],
)
async def test_deletion_does_not_invent_partial_success(
    service: tuple[LightRAGAdapter, ControlledNative],
    status: str,
    code: int,
    error_type: type | None,
) -> None:
    """Retain safe status diagnostics and internal detail without deleting data."""
    adapter, native = service
    native.deletion = DeletionResult(status, "test", "private backend detail", code)
    if error_type is None:
        result = await adapter.delete_document("test")
        assert result.outcome == ("completed" if status == "success" else "not_found")
        assert result.effects == ("confirmed" if status == "success" else "none")
    else:
        with pytest.raises(error_type) as caught:
            await adapter.delete_document("test")
        result = caught.value.partial_result
        assert result.outcome == "unknown"
        assert caught.value.effects == (
            "none" if status == "not_allowed" else "possible"
        )
        assert "private backend detail" not in str(caught.value)
        assert str(caught.value.__cause__) == "private backend detail"
    assert result.details == {"native_status": status, "native_status_code": code}
    assert "private backend detail" not in result.model_dump_json()
    assert native.deletions == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "properties",
    [
        {"unknown": "value"},
        {"entity_name": "other"},
        {"description": 123},
        {"source_id": ["source"]},
    ],
)
async def test_merge_rejects_invalid_properties_before_mutation(
    service: tuple[LightRAGAdapter, ControlledNative],
    properties: JSONObject,
) -> None:
    """Reject unsupported target fields and values before native effects."""
    adapter, native = service
    with pytest.raises(InvalidArgument):
        await adapter.merge_entities(["source"], "target", target_properties=properties)
    assert native.merges == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "sources,target,policy,error_type",
    [
        ([], "target", None, InvalidArgument),
        ([""], "target", None, InvalidArgument),
        (["source"], "", None, InvalidArgument),
        (["source"], "target", {"description": "unsupported"}, UnsupportedCapability),
    ],
)
async def test_merge_rejects_invalid_request_before_mutation(
    service: tuple[LightRAGAdapter, ControlledNative],
    sources: list[str],
    target: str,
    policy: dict[str, str] | None,
    error_type: type[Exception],
) -> None:
    """Fail before invoking merge for invalid identities or unknown strategies."""
    adapter, native = service
    with pytest.raises(error_type):
        await adapter.merge_entities(sources, target, policy)
    assert native.merges == []

"""Verify query contracts with distinct executions and no external providers."""

from collections.abc import AsyncIterator
from pathlib import Path

import pytest
import pytest_asyncio
from lightrag import LightRAG, QueryParam

from domain.rag_and_graph import (
    GenerationRequest,
    HistoryMessage,
    KnowledgeScope,
    RetrievalRequest,
)
from infrastructure.lightrag_adapter import LightRAGAdapter, LightRAGConfig


async def forbidden_provider(*args: object, **kwargs: object) -> object:
    """Reject model or embedding calls in adapter-boundary contract tests."""
    raise AssertionError("Query contract tests must not call external providers.")


class DistinctExecutionNative(LightRAG):
    """Return distinguishable evidence for every retrieval or generation call."""

    def __post_init__(self, addon_params: dict[str, object] | None) -> None:
        """Retain native resource lifecycle and record public query invocations."""
        super().__post_init__(addon_params)
        self.calls: list[tuple[str, str, QueryParam, str | None]] = []

    def response(
        self,
        method: str,
        query: str,
        param: QueryParam,
        instruction: str | None,
    ) -> dict[str, object]:
        """Tie text, evidence IDs and references to this invocation's identity."""
        self.calls.append((method, query, param, instruction))
        marker = f"execution-{len(self.calls)}"
        mode = (
            "context"
            if param.only_need_context
            else "prompt"
            if param.only_need_prompt
            else "answer"
        )
        return {
            "status": "success",
            "metadata": {"execution": marker},
            "data": {
                "entities": [],
                "relationships": [],
                "chunks": [
                    {
                        "chunk_id": marker,
                        "content": f"evidence:{marker}",
                        "reference_id": marker,
                    }
                ],
                "references": [
                    {
                        "reference_id": marker,
                        "file_path": f"{marker}.txt",
                    }
                ],
            },
            "llm_response": {"content": f"{mode}:{marker}"},
        }

    async def aquery_data(
        self,
        query: str,
        param: QueryParam,
    ) -> dict[str, object]:
        """Expose a distinct retrieval result, detecting secondary lookups."""
        return self.response("aquery_data", query, param, None)

    async def aquery_llm(
        self,
        query: str,
        param: QueryParam,
        system_prompt: str | None = None,
    ) -> dict[str, object]:
        """Return text or streaming output carrying this call's evidence identity."""
        result = self.response("aquery_llm", query, param, system_prompt)
        if param.stream:
            marker = f"execution-{len(self.calls)}"

            async def stream() -> AsyncIterator[str]:
                """Emit two deltas whose final text identifies the execution."""
                yield "answer:"
                yield marker

            result["llm_response"] = {"response_iterator": stream(), "content": None}
        return result


@pytest_asyncio.fixture
async def query_service(
    tmp_path: Path,
) -> AsyncIterator[tuple[LightRAGAdapter, DistinctExecutionNative]]:
    """Use real local native lifecycle with controlled public query boundaries."""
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
            options={"rerank_model_func": forbidden_provider},
            profiles={
                "padrao": {"mode": "hybrid", "top_k": 10, "enable_rerank": False},
                "wide": {
                    "mode": "global",
                    "top_k": 7,
                    "chunk_top_k": 9,
                    "max_total_tokens": 1700,
                    "enable_rerank": True,
                    "hl_keywords": ["profile-keyword"],
                },
            },
        ),
        native_factory=DistinctExecutionNative,
    )
    await adapter.open()
    try:
        assert isinstance(adapter._native, DistinctExecutionNative)
        yield adapter, adapter._native
    finally:
        await adapter.close()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "operation",
    [
        "query_context",
        "query_data",
        "prepare_prompt",
        "generate_answer",
        "stream_answer",
    ],
)
@pytest.mark.parametrize("override_controls", [False, True])
async def test_query_uses_one_execution_and_translates_controls(
    query_service: tuple[LightRAGAdapter, DistinctExecutionNative],
    operation: str,
    override_controls: bool,
) -> None:
    """Reject second retrievals, swapped references and ignored profile/overrides."""
    adapter, native = query_service
    retrieval = RetrievalRequest(
        query="Keep this exact question.",
        profile="wide",
        chunk_limit=3 if override_controls else None,
        context_token_budget=900 if override_controls else None,
        rerank=False if override_controls else None,
        reference_policy="required",
        history=(HistoryMessage(role="user", content="Previous question."),),
    )
    generation = GenerationRequest(
        retrieval=retrieval,
        instruction="Keep this exact instruction.",
        options={"response_type": "Single paragraph", "user_prompt": "Explain."},
    )
    if operation == "stream_answer":
        events = [event async for event in adapter.stream_answer(generation)]
        assert [event.kind for event in events] == [
            "retrieval",
            "text_delta",
            "text_delta",
            "completed",
        ]
        result = events[-1].result
        assert result.response == "answer:execution-1"
        assert events[0].retrieval == result.retrieval
        evidence = result.retrieval
    elif operation in {"query_context", "query_data"}:
        result = await getattr(adapter, operation)(retrieval)
        evidence = result
        if operation == "query_context":
            assert result.context == "context:execution-1"
            assert [item.evidence_id for item in result.evidence] == ["execution-1"]
    else:
        result = await getattr(adapter, operation)(generation)
        evidence = result.retrieval
        if operation == "prepare_prompt":
            assert result.text == "prompt:execution-1"
        else:
            assert result.response == "answer:execution-1"
    assert [ref.reference_id for ref in evidence.references] == ["execution-1"]
    assert [ref.location for ref in evidence.references] == ["execution-1.txt"]
    if operation != "query_context":
        assert [chunk.text for chunk in evidence.chunks] == ["evidence:execution-1"]
    if operation in {"generate_answer", "stream_answer"}:
        assert result.references == evidence.references
    assert len(native.calls) == 1
    method, query, param, instruction = native.calls[0]
    assert method == ("aquery_data" if operation == "query_data" else "aquery_llm")
    assert query == retrieval.query
    assert param.mode == "global" and param.top_k == 7
    assert param.chunk_top_k == (3 if override_controls else 9)
    assert param.max_total_tokens == (900 if override_controls else 1700)
    assert param.enable_rerank is (not override_controls)
    assert param.hl_keywords == ["profile-keyword"]
    assert param.conversation_history == [
        {"role": "user", "content": "Previous question."},
    ]
    assert param.only_need_context is (operation == "query_context")
    assert param.only_need_prompt is (operation == "prepare_prompt")
    if operation != "query_data":
        assert param.stream is (operation == "stream_answer")
    if operation in {"prepare_prompt", "generate_answer", "stream_answer"}:
        assert instruction == generation.instruction
        assert param.response_type == "Single paragraph"
        assert param.user_prompt == "Explain."
    else:
        assert instruction is None

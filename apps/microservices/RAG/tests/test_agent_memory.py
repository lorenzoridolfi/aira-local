"""Behavioral checks of real LangMem summarization using the existing queued fake."""

import asyncio
from dataclasses import replace

import pytest
from fakes import QueuedStep, ResponseQueue, ScriptedChatModel
from langchain.agents.middleware import ModelRequest, ModelResponse
from langchain_core.language_models import LanguageModelInput
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_core.runnables import RunnableConfig
from pydantic import ValidationError

from domain.agent_memory import (
    AgentMemoryService,
    BackendFailure,
    ContextBudgetExceeded,
    ContextMaterial,
    ContextRequest,
    ConversationIdentity,
    InvalidArgument,
    InvalidSummaryState,
    MemoryMessage,
    MemoryToolCall,
    RuntimeUnavailable,
    SummaryRequest,
)
from infrastructure.configuration import load_configuration
from infrastructure.langmem_adapter import LangMemAdapter
from services.agent_memory import (
    MemoryContextMiddleware,
    MemoryRuntimeLoop,
    memory_message,
    text_content,
)

IDENTITY = ConversationIdentity(
    session_id="session", participant_id="agent", branch_id="invocation"
)
OVERRIDES = (
    "memory.summary.model=summary",
    "memory.summary.trigger_tokens=100",
    "memory.summary.input_tokens=600",
    "memory.summary.max_summary_tokens=40",
    "memory.context.window_tokens=400",
    "memory.context.response_tokens=60",
    "memory.context.material_tokens=100",
)


def configuration(*overrides: str):
    """Compose the application's memory-only profile without any provider."""
    return load_configuration("crew_memory", overrides=(*OVERRIDES, *overrides)).memory


def message(identity: str, role: str, content: str) -> MemoryMessage:
    """Create a stable text history fixture."""
    return MemoryMessage(message_id=identity, role=role, content=content)


def history() -> tuple[MemoryMessage, ...]:
    """Retain markers so model requests can prove complete source coverage."""
    return (
        message("old-user", "user", "OLD_A " + "evidence " * 60),
        message("old-assistant", "assistant", "OLD_B " + "analysis " * 60),
        message("current", "user", "Answer the current question."),
    )


def model(*responses: str | BaseException) -> tuple[ScriptedChatModel, ResponseQueue]:
    """Use participant-local queued responses, rejecting unexpected model calls."""

    def step(response: str | BaseException):
        """Capture one response without sharing mutable closure state."""

        def respond(request: dict[str, object]) -> AIMessage:
            """Verify the provider receives an explicit generation cap."""
            assert request["model_kwargs"]["max_completion_tokens"] == 40
            if isinstance(response, BaseException):
                raise response
            return AIMessage(content=response)

        return respond

    queue = ResponseQueue(
        "summary",
        [
            QueuedStep(name=f"summary-{index}", respond=step(response))
            for index, response in enumerate(responses)
        ],
    )
    return ScriptedChatModel(messages=queue), queue


def test_runtime_loop_rejects_invalid_ownership_and_lifecycle_transitions() -> None:
    """Keep loop ownership explicit until every registered consumer releases it."""
    runtime = MemoryRuntimeLoop(close_timeout_seconds=1.0)

    async def completed() -> bool:
        """Return a value only when scheduled on the owned loop."""
        return True

    with pytest.raises(RuntimeError, match="Open the memory runtime loop"):
        runtime.run(completed())
    with pytest.raises(RuntimeError, match="identity must be unique"):
        runtime.register_consumer("")
    runtime.register_consumer("knowledge")
    with pytest.raises(RuntimeError, match="identity must be unique"):
        runtime.register_consumer("knowledge")
    with pytest.raises(RuntimeError, match="not registered"):
        runtime.release_consumer("missing")
    runtime.open()
    try:
        assert runtime.run(completed()) is True
        with pytest.raises(RuntimeError, match="already open"):
            runtime.open()
        with pytest.raises(RuntimeError, match="active consumers"):
            runtime.close()
    finally:
        runtime.release_consumer("knowledge")
        runtime.close()


def test_memory_configuration_is_independent_and_repeatable() -> None:
    """A summary profile neither requires nor constructs PostgreSQL or RAG."""
    for _ in range(2):
        configured = load_configuration("crew_memory", overrides=OVERRIDES)
        assert configured.rag is None
        assert configured.postgres is None
        assert configured.embedding is None
        assert configured.credentials is None
        assert configured.memory.summary.model == "summary"


@pytest.mark.parametrize(
    "override",
    [
        "memory.summary.trigger_tokens=0",
        "memory.summary.max_summary_tokens=600",
        "memory.context.response_tokens=400",
        "memory.context.material_tokens=500",
        "memory.summary.trigger_tokens=500",
        "memory.profile=experiential",
        "memory.counter=unknown",
        "memory.summary.model=${oc.env:HOME}",
    ],
)
def test_invalid_memory_configuration_fails_without_resources(override: str) -> None:
    """Do not accept impossible budgets, environment or unimplemented profiles."""
    with pytest.raises(ValueError):
        configuration(override)


@pytest.mark.asyncio
async def test_runtime_requires_open_and_does_not_invoke_models_below_trigger() -> None:
    """Lifecycle is explicit and a short conversation requires no summary call."""
    fake, queue = model()
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    assert isinstance(adapter, AgentMemoryService)
    assert adapter.get_capabilities().persists_summary is False
    request = SummaryRequest(identity=IDENTITY, messages=(message("u", "user", "Hi"),))
    with pytest.raises(RuntimeUnavailable):
        await adapter.summarize_history(request)
    await adapter.open()
    await adapter.open()
    result = await adapter.summarize_history(request)
    assert result.messages == request.messages
    assert result.summary is None
    assert not queue.consumed
    await adapter.close()
    await adapter.close()
    with pytest.raises(RuntimeUnavailable):
        await adapter.summarize_history(request)


@pytest.mark.asyncio
async def test_summary_covers_complete_prefix_and_reuses_without_model_call() -> None:
    """Native LangMem sees every covered source and leaves the current turn intact."""
    fake, queue = model("OLD_A and OLD_B summarized.")
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    messages = history()
    result = await adapter.summarize_history(
        SummaryRequest(identity=IDENTITY, messages=messages)
    )
    assert result.summary.covered_message_ids == ("old-user", "old-assistant")
    assert result.messages[-1] == messages[-1]
    assert not result.reused
    sent = " ".join(item.content for item in fake.received_messages[0])
    assert isinstance(fake.received_messages[0][0], SystemMessage)
    assert "OLD_A" in sent and "OLD_B" in sent
    assert "current question" not in sent
    repeated = await adapter.summarize_history(
        SummaryRequest(
            identity=IDENTITY,
            messages=messages,
            previous_summary=result.summary,
        )
    )
    assert repeated.summary == result.summary
    assert repeated.reused
    assert not queue.remaining
    assert len(queue.consumed) == 1
    assert messages == history()
    await adapter.close()


@pytest.mark.asyncio
async def test_changed_or_reordered_history_rebuilds_summary() -> None:
    """A digest mismatch rebuilds from supplied originals rather than stale text."""
    fake, queue = model("Original summary.", "Corrected summary.", "Reordered summary.")
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    original = await adapter.summarize_history(
        SummaryRequest(identity=IDENTITY, messages=history())
    )
    changed = (
        history()[0].model_copy(update={"content": "CORRECTED " + "fact " * 120}),
        *history()[1:],
    )
    updated = await adapter.summarize_history(
        SummaryRequest(
            identity=IDENTITY,
            messages=changed,
            previous_summary=original.summary,
        )
    )
    assert updated.summary.text == "Corrected summary."
    assert not updated.reused
    assert "Original summary" not in " ".join(
        item.content for item in fake.received_messages[1]
    )
    reordered = (changed[1], changed[0], changed[2])
    result = await adapter.summarize_history(
        SummaryRequest(
            identity=IDENTITY,
            messages=reordered,
            previous_summary=updated.summary,
        )
    )
    assert result.summary.covered_message_ids == ("old-assistant", "old-user")
    assert not queue.remaining
    await adapter.close()


@pytest.mark.asyncio
async def test_missing_covered_history_and_foreign_identity_fail() -> None:
    """Never reuse a summary from another branch or unverifiable history."""
    fake, queue = model("Summary.")
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    result = await adapter.summarize_history(
        SummaryRequest(identity=IDENTITY, messages=history())
    )
    for identity, messages in (
        (IDENTITY.model_copy(update={"branch_id": "other"}), history()),
        (IDENTITY, history()[1:]),
    ):
        with pytest.raises(InvalidSummaryState):
            await adapter.summarize_history(
                SummaryRequest(
                    identity=identity,
                    messages=messages,
                    previous_summary=result.summary,
                )
            )
    assert len(queue.consumed) == 1
    await adapter.close()


@pytest.mark.asyncio
async def test_large_history_is_chunked_without_losing_sources() -> None:
    """Preserve every old source and keep the current request unsummarized."""
    fake, queue = model("First chunk.", "Second chunk.")
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    result = await adapter.summarize_history(
        SummaryRequest(identity=IDENTITY, messages=history())
    )
    assert queue.consumed
    sent = " ".join(
        item.content for request in fake.received_messages for item in request
    )
    assert "OLD_A" in sent and "OLD_B" in sent
    assert result.summary.covered_message_ids == ("old-user", "old-assistant")
    assert result.messages[-1].message_id == "current"
    await adapter.close()


@pytest.mark.asyncio
async def test_tool_blocks_and_pending_calls_remain_intact() -> None:
    """Completed calls summarize together; current pending calls remain operational."""
    fake, queue = model("Completed tool evidence.")
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    calls = tuple(
        MemoryToolCall(call_id=key, name="lookup", arguments={"key": key})
        for key in ("a", "b")
    )
    messages = (
        history()[0],
        MemoryMessage(
            message_id="calls", role="assistant", content="", tool_calls=calls
        ),
        MemoryMessage(
            message_id="result-b", role="tool", content="B result", tool_call_id="b"
        ),
        MemoryMessage(
            message_id="result-a", role="tool", content="A result", tool_call_id="a"
        ),
        history()[-1],
        MemoryMessage(
            message_id="pending",
            role="assistant",
            content="",
            tool_calls=(
                MemoryToolCall(call_id="pending-call", name="lookup", arguments={}),
            ),
        ),
    )
    result = await adapter.summarize_history(
        SummaryRequest(identity=IDENTITY, messages=messages)
    )
    assert result.messages[-2:] == messages[-2:]
    assert result.summary.covered_message_ids == tuple(
        item.message_id for item in messages[:-2]
    )
    tool_messages = [item for item in fake.received_messages[0] if item.type == "tool"]
    assert {item.tool_call_id for item in tool_messages} == {"a", "b"}
    assert not queue.remaining
    await adapter.close()


@pytest.mark.asyncio
async def test_invalid_history_is_rejected_before_model() -> None:
    """Reject duplicate IDs and tool results without their original calls."""
    fake, queue = model()
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    for messages in (
        (message("same", "user", "Hi"), message("same", "assistant", "Hello")),
        (
            MemoryMessage(
                message_id="orphan",
                role="tool",
                content="result",
                tool_call_id="absent",
            ),
        ),
    ):
        with pytest.raises(InvalidArgument):
            await adapter.summarize_history(
                SummaryRequest(identity=IDENTITY, messages=messages)
            )
    assert not queue.consumed
    await adapter.close()


def context_budget_request(*, include_optional: bool = False) -> ContextRequest:
    """Build the shared request used by focused context-budget checks."""
    calls = (
        MemoryToolCall(call_id="lookup-call", name="lookup", arguments={"id": "47"}),
    )
    materials = [
        ContextMaterial(
            material_id="required",
            content="Current request constraints.",
            priority=2,
            required=True,
        )
    ]
    if include_optional:
        materials.append(
            ContextMaterial(
                material_id="optional",
                content="reference " * 300,
                priority=1,
            )
        )
    return ContextRequest(
        identity=IDENTITY,
        messages=(
            message("question", "user", "Look up the Atlas limit."),
            MemoryMessage(
                message_id="lookup-request",
                role="assistant",
                content="",
                tool_calls=calls,
            ),
            MemoryMessage(
                message_id="lookup-result",
                role="tool",
                content="Atlas limit is 47 units per day.",
                tool_call_id="lookup-call",
            ),
            message("current", "user", "Answer now."),
        ),
        instructions="Follow current instructions.",
        mandatory_state={"phase": "evaluation"},
        tool_schemas=(
            {
                "name": "lookup",
                "description": "Retrieve one institutional capacity observation.",
                "parameters": {
                    "type": "object",
                    "properties": {"id": {"type": "string"}},
                    "required": ["id"],
                },
            },
        ),
        response_schema={
            "type": "object",
            "properties": {"recommendation": {"type": "string"}},
            "required": ["recommendation"],
        },
        materials=tuple(materials),
    )


@pytest.mark.asyncio
async def test_context_budget_counts_every_required_component() -> None:
    """Count instructions, state, schemas, tools, materials and response reserve."""
    fake, queue = model()
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    request = context_budget_request()
    result = await adapter.prepare_context(request)
    without_schemas = await adapter.prepare_context(
        request.model_copy(update={"tool_schemas": (), "response_schema": None})
    )
    assert result.used_material_ids == ("required",)
    assert result.omitted_material_ids == ()
    assert result.input_tokens + result.response_tokens <= 400
    assert result.response_tokens == 60
    assert result.input_tokens > without_schemas.input_tokens
    prepared = " ".join(item.content for item in result.messages)
    assert "Follow current instructions." in prepared
    assert '"phase": "evaluation"' in prepared
    assert "Atlas limit is 47 units per day." in prepared
    assert "Current request constraints." in prepared
    tool_request = next(item for item in result.messages if item.tool_calls)
    assert tool_request.tool_calls[0].name == "lookup"
    tool_result = next(item for item in result.messages if item.role == "tool")
    assert tool_result.tool_call_id == "lookup-call"
    assert result.counting == "approximate"
    assert not queue.consumed
    await adapter.close()


@pytest.mark.asyncio
async def test_context_budget_drops_optional_material_before_summarizing() -> None:
    """Remove an oversized optional reference without invoking the summary model."""
    fake, queue = model()
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    result = await adapter.prepare_context(
        context_budget_request(include_optional=True)
    )
    assert result.omitted_material_ids == ("optional",)
    assert result.used_material_ids == ("required",)
    assert result.input_tokens + result.response_tokens <= 400
    assert not queue.consumed
    await adapter.close()


@pytest.mark.asyncio
async def test_context_budget_rejects_oversized_required_schema() -> None:
    """Fail before a model call when the required response schema cannot fit."""
    fake, queue = model()
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    expensive = context_budget_request().model_copy(
        update={"response_schema": {"description": "schema " * 500}}
    )
    with pytest.raises(ContextBudgetExceeded):
        await adapter.prepare_context(expensive)
    assert not queue.consumed
    await adapter.close()


@pytest.mark.asyncio
async def test_prepared_context_uses_summary_but_preserves_authoritative_state() -> (
    None
):
    """The returned call contains current instructions and reduced historical input."""
    fake, queue = model("Historical evidence summarized.")
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    request = ContextRequest(
        identity=IDENTITY,
        messages=history(),
        instructions="Current instruction.",
        mandatory_state={"phase": "review"},
        materials=(
            ContextMaterial(
                material_id="memory",
                content="Authorized memory",
                priority=2,
                required=True,
            ),
        ),
    )
    result = await adapter.prepare_context(request)
    assert result.summary is not None
    assert result.messages[0].content == request.instructions
    assert '"phase": "review"' in result.messages[1].content
    assert result.used_material_ids == ("memory",)
    assert "Historical evidence summarized." in " ".join(
        item.content for item in result.messages
    )
    summary_message = next(
        item for item in result.messages if item.message_id.startswith("summary:")
    )
    assert summary_message.role == "user"
    assert "memory:memory" not in result.summary.covered_message_ids
    assert request.messages == history()
    assert not queue.remaining
    await adapter.close()


@pytest.mark.asyncio
async def test_provider_failure_never_becomes_success() -> None:
    """Retain the original cause rather than returning an empty context."""
    error = ValueError("provider broke")
    fake, _ = model(error)
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    with pytest.raises(BackendFailure) as caught:
        await adapter.summarize_history(
            SummaryRequest(identity=IDENTITY, messages=history())
        )
    assert caught.value.__cause__ is error
    await adapter.close()


class PausedScriptedChatModel(ScriptedChatModel):
    """Pause the existing queued model at its asynchronous invocation boundary."""

    started: asyncio.Event
    release: asyncio.Event

    async def ainvoke(
        self,
        input: LanguageModelInput,
        config: RunnableConfig | None = None,
        *,
        stop: list[str] | None = None,
        **kwargs: object,
    ) -> AIMessage:
        """Expose genuine task cancellation, rather than injecting it in a worker."""
        self.started.set()
        await self.release.wait()
        return await super().ainvoke(input, config, stop=stop, **kwargs)


@pytest.mark.asyncio
async def test_actual_cancellation_and_close_drain_active_model_call() -> None:
    """A cancelled caller stays cancelled; close rejects new work and drains."""
    _, queue = model("Summary.")
    fake = PausedScriptedChatModel(
        messages=queue,
        started=asyncio.Event(),
        release=asyncio.Event(),
    )
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    request = SummaryRequest(identity=IDENTITY, messages=history())
    call = asyncio.create_task(adapter.summarize_history(request))
    await asyncio.wait_for(fake.started.wait(), timeout=5)
    closing = asyncio.create_task(adapter.close())
    await asyncio.sleep(0)
    assert not closing.done()
    with pytest.raises(RuntimeUnavailable):
        await adapter.summarize_history(request)
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    await asyncio.wait_for(closing, timeout=5)
    assert not queue.consumed


@pytest.mark.asyncio
async def test_indivisible_history_and_oversize_generated_summary_fail() -> None:
    """Neither input overflow nor ignored provider generation caps loses history."""
    fake, queue = model("huge " * 100)
    adapter = LangMemAdapter(configuration(), models={"summary": fake})
    await adapter.open()
    with pytest.raises(ContextBudgetExceeded):
        await adapter.summarize_history(
            SummaryRequest(identity=IDENTITY, messages=history())
        )
    assert len(queue.consumed) == 1
    adapter.configuration = replace(
        adapter.configuration,
        summary=replace(
            adapter.configuration.summary,
            input_tokens=80,
        ),
    )
    with pytest.raises(ContextBudgetExceeded):
        await adapter.summarize_history(
            SummaryRequest(identity=IDENTITY, messages=history())
        )
    assert len(queue.consumed) == 1
    await adapter.close()


def test_public_contract_rejects_unrepresented_content_and_unknown_fields() -> None:
    """Text-only capability rejects multimodal input instead of discarding it."""
    for content in ([{"type": "image", "url": "private"}], 7):
        with pytest.raises(ValidationError):
            MemoryMessage(message_id="m", role="user", content=content)
    with pytest.raises(ValidationError):
        ConversationIdentity(
            session_id="s", participant_id="p", branch_id="b", namespace="private"
        )


def test_native_text_blocks_preserve_all_text_and_reject_other_blocks() -> None:
    """Accept Deep Agents skill instruction blocks without dropping unknown data."""
    assert (
        text_content(
            [
                {"type": "text", "text": "First."},
                {"type": "text", "text": "\n\nSecond."},
            ]
        )
        == "First.\n\nSecond."
    )
    with pytest.raises(InvalidArgument):
        text_content([{"type": "image", "url": "private"}])


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "settings,expected",
    [({}, 60), ({"max_completion_tokens": 23}, 23), ({"max_tokens": 17}, 17)],
)
async def test_context_response_reserve_reaches_model_request(
    settings: dict[str, object], expected: int,
) -> None:
    """Apply the configured reserve while preserving a smaller explicit cap."""
    summary_model, queue = model()
    adapter = LangMemAdapter(configuration(), models={"summary": summary_model})
    await adapter.open()
    middleware = MemoryContextMiddleware(adapter, participant_id="agent")
    request = ModelRequest(
        model=ScriptedChatModel(messages=iter(())),
        messages=[HumanMessage(id="current", content="Answer the question.")],
        state={"messages": [], "memory_identity": IDENTITY.model_dump(mode="json")},
        model_settings=settings,
    )

    async def respond(prepared: ModelRequest) -> ModelResponse:
        assert prepared.model_settings["max_completion_tokens"] == expected
        assert "max_tokens" not in prepared.model_settings
        return ModelResponse(result=[AIMessage(content="done")])

    try:
        await middleware.awrap_model_call(request, respond)
        assert not queue.consumed
    finally:
        await adapter.close()


@pytest.mark.asyncio
async def test_context_rejects_conflicting_output_token_aliases() -> None:
    """Fail clearly when two explicit provider aliases disagree."""
    summary_model, _ = model()
    adapter = LangMemAdapter(configuration(), models={"summary": summary_model})
    await adapter.open()
    middleware = MemoryContextMiddleware(adapter, participant_id="agent")
    request = ModelRequest(
        model=ScriptedChatModel(messages=iter(())),
        messages=[HumanMessage(id="current", content="Answer the question.")],
        state={"messages": [], "memory_identity": IDENTITY.model_dump(mode="json")},
        model_settings={"max_tokens": 20, "max_completion_tokens": 21},
    )

    async def forbidden(_: ModelRequest) -> ModelResponse:
        raise AssertionError("Conflicting settings reached the model.")

    try:
        with pytest.raises(InvalidArgument, match="Conflicting model output-token"):
            await middleware.awrap_model_call(request, forbidden)
    finally:
        await adapter.close()


def test_tool_error_metadata_survives_model_context_conversion() -> None:
    """Do not turn a failed tool result into apparent success during reduction."""
    from langchain_core.messages import ToolMessage

    from infrastructure.langmem_adapter import native_message

    original = ToolMessage(
        id="result",
        content="failed",
        tool_call_id="call",
        name="lookup",
        status="error",
    )
    restored = native_message(memory_message(original))
    assert restored.name == original.name
    assert restored.status == original.status
    assert restored.tool_call_id == original.tool_call_id

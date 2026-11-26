"""AzureOpenAiLlmGateway against a mocked HTTP transport (no network)."""

import json
import logging
from collections.abc import Callable
from decimal import Decimal
from typing import Any

import httpx2
import pytest

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmMessage,
    LlmRequest,
    LlmResponseFormat,
    LlmTimeoutError,
    LlmTool,
    MessageRole,
    ToolCall,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.infrastructure.llm.azure_openai import (
    AzureOpenAiConfig,
    AzureOpenAiLlmGateway,
    normalize_endpoint,
)
from app.modules.orchestration.infrastructure.llm.pricing import PriceTable, TokenPrice

SECRET_PROMPT = "conteudo-sigiloso-do-dossie"
SCHEMA: JsonObject = {
    "type": "object",
    "properties": {"answer": {"type": "string"}},
    "required": ["answer"],
    "additionalProperties": False,
}
TOOL = LlmTool(
    name="search_dossier",
    description="busca",
    parameters={
        "type": "object",
        "properties": {"query": {"type": "string"}},
        "required": ["query"],
        "additionalProperties": False,
    },
)

type Handler = Callable[[httpx2.Request], httpx2.Response]


class Recorder:
    def __init__(self, *responses: httpx2.Response | Exception) -> None:
        self._responses = list(responses)
        self.requests: list[httpx2.Request] = []

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        item = self._responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item

    def body(self, index: int = -1) -> dict[str, Any]:
        loaded: dict[str, Any] = json.loads(self.requests[index].content)
        return loaded


def responses_payload(
    *, text: str | None = None, calls: list[dict[str, Any]] | None = None
) -> dict[str, Any]:
    output: list[dict[str, Any]] = []
    if text is not None:
        output.append(
            {
                "id": "msg_1",
                "type": "message",
                "role": "assistant",
                "status": "completed",
                "content": [{"type": "output_text", "text": text, "annotations": []}],
            }
        )
    for call in calls or []:
        output.append({"type": "function_call", "status": "completed", **call})
    return {
        "id": "resp_1",
        "object": "response",
        "created_at": 0,
        "model": "gpt-54-orq",
        "status": "completed",
        "output": output,
        "parallel_tool_calls": True,
        "tool_choice": "auto",
        "tools": [],
        "usage": {
            "input_tokens": 1000,
            "input_tokens_details": {"cached_tokens": 400},
            "output_tokens": 200,
            "output_tokens_details": {"reasoning_tokens": 0},
            "total_tokens": 1200,
        },
    }


def chat_payload(
    *, content: str | None = None, calls: list[dict[str, Any]] | None = None
) -> dict[str, Any]:
    message: dict[str, Any] = {"role": "assistant", "content": content}
    if calls:
        message["tool_calls"] = calls
    return {
        "id": "chat_1",
        "object": "chat.completion",
        "created": 0,
        "model": "gpt-54-orq",
        "choices": [
            {
                "index": 0,
                "finish_reason": "tool_calls" if calls else "stop",
                "message": message,
            }
        ],
        "usage": {
            "prompt_tokens": 1000,
            "completion_tokens": 200,
            "total_tokens": 1200,
            "prompt_tokens_details": {"cached_tokens": 400},
        },
    }


def ok(payload: dict[str, Any]) -> httpx2.Response:
    return httpx2.Response(200, json=payload)


def throttled(headers: dict[str, str] | None = None) -> httpx2.Response:
    return httpx2.Response(
        429, json={"error": {"message": "slow down", "code": "429"}}, headers=headers or {}
    )


async def _key() -> str:
    return "test-key"


def make_gateway(
    recorder: Recorder,
    *,
    use_responses: bool = True,
    sleeps: list[float] | None = None,
    log_payloads: bool = False,
    max_retries: int = 3,
    named_model_deployment: str | None = None,
) -> AzureOpenAiLlmGateway:
    async def fake_sleep(seconds: float) -> None:
        if sleeps is not None:
            sleeps.append(seconds)

    config = AzureOpenAiConfig(
        endpoint="https://example.openai.azure.com",
        api_version="2026-04-01-preview",
        orchestrator_deployment="gpt-54-orq",
        participant_deployment="gpt-54-part",
        use_responses=use_responses,
        orchestrator_reasoning_effort="medium",
        participant_reasoning_effort=None,
        timeout_seconds=5,
        max_retries=max_retries,
        named_model_deployment=named_model_deployment,
        log_payloads=log_payloads,
    )
    pricing = PriceTable(
        {
            "gpt-54-orq": TokenPrice(
                input_per_million=Decimal("2"),
                cached_input_per_million=Decimal("0.5"),
                output_per_million=Decimal("10"),
            )
        }
    )
    return AzureOpenAiLlmGateway(
        config,
        api_key=_key,
        pricing=pricing,
        http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(recorder)),
        sleep=fake_sleep,
        jitter=lambda: 0.5,
    )


def orchestrator_request(**overrides: Any) -> LlmRequest:
    values: dict[str, Any] = {
        "call_role": LlmCallRole.ORCHESTRATOR,
        "messages": (
            LlmMessage(role=MessageRole.SYSTEM, content="sistema"),
            LlmMessage(role=MessageRole.USER, content=SECRET_PROMPT),
        ),
        "response_format": LlmResponseFormat(name="orchestrator_decision", schema=SCHEMA),
    }
    values.update(overrides)
    return LlmRequest(**values)


# --- Responses API --------------------------------------------------------------------------


async def test_responses_request_is_strict_and_routed_to_the_orchestrator_deployment() -> None:
    recorder = Recorder(ok(responses_payload(text='{"answer": "ok"}')))
    gateway = make_gateway(recorder)

    result = await gateway.complete(orchestrator_request(tools=(TOOL,)))

    request = recorder.requests[0]
    assert request.url.path == "/openai/responses"
    assert request.url.params["api-version"] == "2026-04-01-preview"
    assert request.headers["api-key"] == "test-key"
    body = recorder.body()
    assert body["model"] == "gpt-54-orq"
    assert body["store"] is False
    assert body["text"]["format"] == {
        "type": "json_schema",
        "name": "orchestrator_decision",
        "schema": SCHEMA,
        "strict": True,
    }
    assert body["tools"] == [
        {
            "type": "function",
            "name": "search_dossier",
            "description": "busca",
            "parameters": TOOL.parameters,
            "strict": True,
        }
    ]
    assert body["reasoning"] == {"effort": "medium"}
    assert body["input"] == [
        {"role": "system", "content": "sistema"},
        {"role": "user", "content": SECRET_PROMPT},
    ]
    assert result.output == {"answer": "ok"}
    assert result.tool_calls == ()
    assert result.deployment == "gpt-54-orq"


async def test_responses_usage_and_cost_include_cached_tokens() -> None:
    recorder = Recorder(ok(responses_payload(text='{"answer": "ok"}')))
    result = await make_gateway(recorder).complete(orchestrator_request())

    assert result.usage.input_tokens == 1000
    assert result.usage.output_tokens == 200
    assert result.usage.cached_tokens == 400
    assert result.usage.llm_calls == 1
    # 600 uncached x 2 + 400 cached x 0.5 + 200 output x 10, per million.
    assert result.usage.cost_usd == Decimal("0.0034")
    assert result.latency_ms >= 0
    # The cost ledger's dedup key and reasoning tokens (LU-03, LU-04).
    assert result.provider_response_id == "resp_1"
    assert result.reasoning_tokens == 0


async def test_responses_tool_calls_are_returned_without_output() -> None:
    recorder = Recorder(
        ok(
            responses_payload(
                calls=[
                    {
                        "id": "fc_1",
                        "call_id": "call_1",
                        "name": "search_dossier",
                        "arguments": '{"query": "mercado"}',
                    }
                ]
            )
        )
    )
    result = await make_gateway(recorder).complete(orchestrator_request(tools=(TOOL,)))

    assert result.output is None
    assert result.tool_calls == (
        ToolCall(id="call_1", name="search_dossier", arguments={"query": "mercado"}),
    )


async def test_responses_tool_round_trip_is_mapped_to_function_call_items() -> None:
    recorder = Recorder(ok(responses_payload(text='{"answer": "ok"}')))
    call = ToolCall(id="call_1", name="search_dossier", arguments={"query": "x"})
    messages = (
        LlmMessage(role=MessageRole.SYSTEM, content="sistema"),
        LlmMessage(role=MessageRole.USER, content="tarefa"),
        LlmMessage(role=MessageRole.ASSISTANT, content="", tool_calls=(call,)),
        LlmMessage(role=MessageRole.TOOL, content="<trecho>", tool_call_id="call_1"),
    )
    await make_gateway(recorder).complete(orchestrator_request(messages=messages))

    assert recorder.body()["input"][2:] == [
        {
            "type": "function_call",
            "call_id": "call_1",
            "name": "search_dossier",
            "arguments": '{"query": "x"}',
        },
        {"type": "function_call_output", "call_id": "call_1", "output": "<trecho>"},
    ]


async def test_non_json_output_is_an_llm_error() -> None:
    recorder = Recorder(ok(responses_payload(text="texto livre")))
    with pytest.raises(LlmError):
        await make_gateway(recorder).complete(orchestrator_request())


async def test_incomplete_response_is_an_llm_error() -> None:
    payload = responses_payload(text='{"answer": "ok"}')
    payload["status"] = "incomplete"
    with pytest.raises(LlmError):
        await make_gateway(Recorder(ok(payload))).complete(orchestrator_request())


# --- deployments ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("model_id", "expected"),
    [(None, "gpt-54-part"), ("gpt-54-custom", "gpt-54-part")],
)
async def test_participant_deployment_resolution(model_id: str | None, expected: str) -> None:
    recorder = Recorder(ok(responses_payload(text='{"answer": "ok"}')))
    result = await make_gateway(recorder).complete(
        orchestrator_request(call_role=LlmCallRole.PARTICIPANT, model_id=model_id)
    )

    assert recorder.body()["model"] == expected
    assert "reasoning" not in recorder.body()
    assert result.deployment == expected


@pytest.mark.parametrize(
    ("model_id", "expected"), [(None, "gpt-54-orq"), ("gpt-54-juiz", "gpt-5.4")]
)
async def test_named_judge_model_runs_on_llm_model(model_id: str | None, expected: str) -> None:
    recorder = Recorder(ok(responses_payload(text='{"answer": "ok"}')))
    gateway = make_gateway(recorder, named_model_deployment="gpt-5.4")

    await gateway.complete(orchestrator_request(call_role=LlmCallRole.JUDGE, model_id=model_id))

    assert recorder.body()["model"] == expected


async def test_authoring_runs_on_the_orchestrator_deployment_and_effort() -> None:
    """AD-22: the Studio's cast suggestion decides, like the orchestrator."""
    recorder = Recorder(ok(responses_payload(text='{"escolhas": []}')))
    result = await make_gateway(recorder).complete(
        orchestrator_request(call_role=LlmCallRole.AUTHORING, model_id="gpt-54-custom")
    )

    assert recorder.body()["model"] == "gpt-54-orq"
    assert recorder.body()["reasoning"] == {"effort": "medium"}
    assert result.deployment == "gpt-54-orq"


async def test_triage_runs_on_the_orchestrator_deployment_and_effort() -> None:
    """TSG-01: the triage's squad suggestion decides, like the orchestrator."""
    recorder = Recorder(ok(responses_payload(text='{"choices": []}')))
    result = await make_gateway(recorder).complete(
        orchestrator_request(call_role=LlmCallRole.TRIAGE)
    )

    assert recorder.body()["model"] == "gpt-54-orq"
    assert recorder.body()["reasoning"] == {"effort": "medium"}
    assert result.deployment == "gpt-54-orq"


async def test_unpriced_deployment_costs_zero() -> None:
    recorder = Recorder(ok(responses_payload(text='{"answer": "ok"}')))
    result = await make_gateway(recorder).complete(
        orchestrator_request(call_role=LlmCallRole.PARTICIPANT)
    )
    assert result.usage.cost_usd == Decimal(0)


# --- Chat Completions fallback --------------------------------------------------------------


async def test_chat_completions_request_is_strict() -> None:
    recorder = Recorder(ok(chat_payload(content='{"answer": "ok"}')))
    result = await make_gateway(recorder, use_responses=False).complete(
        orchestrator_request(tools=(TOOL,))
    )

    request = recorder.requests[0]
    assert request.url.path == "/openai/deployments/gpt-54-orq/chat/completions"
    body = recorder.body()
    assert body["response_format"] == {
        "type": "json_schema",
        "json_schema": {"name": "orchestrator_decision", "schema": SCHEMA, "strict": True},
    }
    assert body["tools"] == [
        {
            "type": "function",
            "function": {
                "name": "search_dossier",
                "description": "busca",
                "parameters": TOOL.parameters,
                "strict": True,
            },
        }
    ]
    assert body["reasoning_effort"] == "medium"
    assert result.output == {"answer": "ok"}
    assert result.usage.cached_tokens == 400
    assert result.usage.cost_usd == Decimal("0.0034")
    assert result.provider_response_id == "chat_1"
    assert result.reasoning_tokens is None


async def test_chat_completions_tool_calls_and_round_trip() -> None:
    recorder = Recorder(
        ok(
            chat_payload(
                calls=[
                    {
                        "id": "call_9",
                        "type": "function",
                        "function": {"name": "search_dossier", "arguments": '{"query": "q"}'},
                    }
                ]
            )
        )
    )
    call = ToolCall(id="call_1", name="search_dossier", arguments={"query": "x"})
    messages = (
        LlmMessage(role=MessageRole.USER, content="tarefa"),
        LlmMessage(role=MessageRole.ASSISTANT, content="", tool_calls=(call,)),
        LlmMessage(role=MessageRole.TOOL, content="saida", tool_call_id="call_1"),
    )
    result = await make_gateway(recorder, use_responses=False).complete(
        orchestrator_request(messages=messages)
    )

    assert result.tool_calls == (
        ToolCall(id="call_9", name="search_dossier", arguments={"query": "q"}),
    )
    sent = recorder.body()["messages"]
    assert sent[1] == {
        "role": "assistant",
        "content": None,
        "tool_calls": [
            {
                "id": "call_1",
                "type": "function",
                "function": {"name": "search_dossier", "arguments": '{"query": "x"}'},
            }
        ],
    }
    assert sent[2] == {"role": "tool", "tool_call_id": "call_1", "content": "saida"}


async def test_chat_truncated_completion_is_an_llm_error() -> None:
    payload = chat_payload(content='{"answer": "o')
    payload["choices"][0]["finish_reason"] = "length"
    with pytest.raises(LlmError):
        await make_gateway(Recorder(ok(payload)), use_responses=False).complete(
            orchestrator_request()
        )


# --- throttling, timeout, errors ------------------------------------------------------------


async def test_429_is_retried_honouring_retry_after_ms_and_retry_after() -> None:
    sleeps: list[float] = []
    recorder = Recorder(
        throttled({"retry-after-ms": "1500"}),
        throttled({"retry-after": "7"}),
        ok(responses_payload(text='{"answer": "ok"}')),
    )
    result = await make_gateway(recorder, sleeps=sleeps).complete(orchestrator_request())

    assert result.output == {"answer": "ok"}
    assert sleeps == [1.5, 7.0]
    assert len(recorder.requests) == 3


async def test_429_without_hint_uses_exponential_backoff_with_jitter() -> None:
    sleeps: list[float] = []
    recorder = Recorder(throttled(), throttled(), ok(responses_payload(text='{"answer": "ok"}')))
    await make_gateway(recorder, sleeps=sleeps).complete(orchestrator_request())

    # ceiling 1s then 2s; jitter fixed at 0.5 → half + half of the other half.
    assert sleeps == [0.75, 1.5]


async def test_429_beyond_max_retries_is_an_llm_error() -> None:
    sleeps: list[float] = []
    recorder = Recorder(throttled(), throttled(), throttled(), throttled())
    with pytest.raises(LlmError, match="429"):
        await make_gateway(recorder, sleeps=sleeps).complete(orchestrator_request())
    assert len(recorder.requests) == 4
    assert len(sleeps) == 3


async def test_timeout_is_an_llm_timeout_error_and_not_retried() -> None:
    recorder = Recorder(httpx2.ReadTimeout("slow"))
    with pytest.raises(LlmTimeoutError):
        await make_gateway(recorder).complete(orchestrator_request())
    assert len(recorder.requests) == 1


async def test_bad_request_reason_goes_to_the_log_not_to_the_error(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.WARNING)
    reason = "Responses API is enabled only for api-version 2025-03-01-preview and later"
    recorder = Recorder(httpx2.Response(400, json={"error": {"message": reason}}))

    with pytest.raises(LlmError) as raised:
        await make_gateway(recorder, use_responses=False).complete(orchestrator_request())

    assert str(raised.value) == "provider returned HTTP 400"
    text = _log_text(caplog)
    assert "llm_provider_rejected" in text
    assert reason in text


async def test_azure_body_carries_no_api_version() -> None:
    recorder = Recorder(ok(chat_payload(content='{"answer": "ok"}')))

    await make_gateway(recorder, use_responses=False).complete(orchestrator_request())

    assert "api_version" not in recorder.body()


async def test_server_error_is_an_llm_error_without_retry() -> None:
    recorder = Recorder(httpx2.Response(500, json={"error": {"message": "boom"}}))
    with pytest.raises(LlmError, match="500"):
        await make_gateway(recorder).complete(orchestrator_request())
    assert len(recorder.requests) == 1


# --- logging --------------------------------------------------------------------------------


def _log_text(caplog: pytest.LogCaptureFixture) -> str:
    return "\n".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)


async def test_payloads_are_not_logged_by_default(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    recorder = Recorder(ok(responses_payload(text='{"answer": "resposta-sigilosa"}')))
    await make_gateway(recorder).complete(orchestrator_request())

    text = _log_text(caplog)
    assert "llm_call_completed" in text
    assert SECRET_PROMPT not in text
    assert "resposta-sigilosa" not in text


async def test_payloads_are_logged_only_when_enabled(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    recorder = Recorder(ok(responses_payload(text='{"answer": "ok"}')))
    await make_gateway(recorder, log_payloads=True).complete(orchestrator_request())

    assert SECRET_PROMPT in _log_text(caplog)


@pytest.mark.parametrize(
    "endpoint",
    [
        "https://aira.openai.azure.com",
        "https://aira.openai.azure.com/",
        "https://aira.openai.azure.com/openai/deployments/gpt-5.4/chat/completions?api-version=x",
    ],
)
def test_endpoint_is_normalized_like_api_ai_squad(endpoint: str) -> None:
    assert normalize_endpoint(endpoint) == "https://aira.openai.azure.com/"

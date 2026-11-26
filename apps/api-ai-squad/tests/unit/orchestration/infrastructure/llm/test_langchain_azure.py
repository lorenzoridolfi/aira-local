"""LangChainAzureLlmGateway against a mocked HTTP transport (no network), LG-40/LG-41.

Mirrors ``test_azure_openai.py``: same payloads, same contract. The transport is mocked with
``httpx2.MockTransport`` because the ``openai`` 3.x client under LangChain speaks ``httpx2``
(``respx`` patches ``httpx`` only), exactly as the SDK adapter's tests do.
"""

import logging
from decimal import Decimal
from typing import Any

import httpx2
import pytest

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmMessage,
    LlmTimeoutError,
    MessageRole,
    ToolCall,
)
from app.modules.orchestration.infrastructure.llm.azure_openai import AzureOpenAiConfig
from app.modules.orchestration.infrastructure.llm.langchain_azure import (
    LangChainAzureLlmGateway,
)
from app.modules.orchestration.infrastructure.llm.pricing import PriceTable, TokenPrice
from tests.unit.orchestration.infrastructure.llm.test_azure_openai import (
    SCHEMA,
    SECRET_PROMPT,
    TOOL,
    Recorder,
    ok,
    orchestrator_request,
    responses_payload,
    throttled,
)


async def _key() -> str:
    return "test-key"


def make_gateway(
    recorder: Recorder,
    *,
    sleeps: list[float] | None = None,
    log_payloads: bool = False,
    max_retries: int = 3,
) -> LangChainAzureLlmGateway:
    async def fake_sleep(seconds: float) -> None:
        if sleeps is not None:
            sleeps.append(seconds)

    config = AzureOpenAiConfig(
        endpoint="https://example.openai.azure.com/openai/deployments/x",
        api_version="2026-04-01-preview",
        orchestrator_deployment="gpt-54-orq",
        participant_deployment="gpt-54-part",
        orchestrator_reasoning_effort="medium",
        participant_reasoning_effort=None,
        timeout_seconds=5,
        max_retries=max_retries,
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
    return LangChainAzureLlmGateway(
        config,
        api_key=_key,
        pricing=pricing,
        http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(recorder)),
        sleep=fake_sleep,
        jitter=lambda: 0.5,
    )


def _without_type(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """LangChain tags plain messages with ``"type": "message"``; the SDK adapter does not."""
    return [
        {k: v for k, v in item.items() if not (k == "type" and v == "message")} for item in items
    ]


# --- request shape ----------------------------------------------------------------------------


async def test_request_is_strict_and_routed_to_the_orchestrator_deployment() -> None:
    recorder = Recorder(ok(responses_payload(text='{"answer": "ok"}')))
    gateway = make_gateway(recorder)

    result = await gateway.complete(orchestrator_request(tools=(TOOL,)))

    request = recorder.requests[0]
    assert request.url.host == "example.openai.azure.com"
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
    assert _without_type(body["input"]) == [
        {"role": "system", "content": "sistema"},
        {"role": "user", "content": SECRET_PROMPT},
    ]
    assert result.output == {"answer": "ok"}
    assert result.tool_calls == ()
    assert result.deployment == "gpt-54-orq"


async def test_request_without_tools_sends_no_tools() -> None:
    recorder = Recorder(ok(responses_payload(text='{"answer": "ok"}')))
    await make_gateway(recorder).complete(orchestrator_request())

    assert "tools" not in recorder.body()


async def test_usage_and_cost_include_cached_tokens() -> None:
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


async def test_tool_calls_are_returned_without_output() -> None:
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


async def test_invalid_tool_call_arguments_are_an_llm_error() -> None:
    recorder = Recorder(
        ok(
            responses_payload(
                calls=[{"id": "fc_1", "call_id": "c", "name": "search_dossier", "arguments": "{"}]
            )
        )
    )
    with pytest.raises(LlmError):
        await make_gateway(recorder).complete(orchestrator_request(tools=(TOOL,)))


async def test_tool_round_trip_is_mapped_to_function_call_items() -> None:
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


# --- deployments ------------------------------------------------------------------------------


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


@pytest.mark.parametrize("role", [LlmCallRole.AUTHORING, LlmCallRole.TRIAGE])
async def test_deciding_roles_run_on_the_orchestrator_deployment_and_effort(
    role: LlmCallRole,
) -> None:
    recorder = Recorder(ok(responses_payload(text='{"choices": []}')))
    result = await make_gateway(recorder).complete(
        orchestrator_request(call_role=role, model_id="gpt-54-custom")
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


def test_chat_completions_is_refused() -> None:
    config = AzureOpenAiConfig(
        endpoint="https://e.openai.azure.com",
        api_version="v",
        orchestrator_deployment="o",
        participant_deployment="p",
        use_responses=False,
    )
    with pytest.raises(ValueError, match="AZURE_OPENAI_USE_RESPONSES"):
        LangChainAzureLlmGateway(config, api_key=_key, pricing=PriceTable({}))


# --- throttling, timeout, errors --------------------------------------------------------------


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


async def test_connection_error_is_an_llm_error_without_retry() -> None:
    recorder = Recorder(httpx2.ConnectError("down"))
    with pytest.raises(LlmError, match="reach"):
        await make_gateway(recorder).complete(orchestrator_request())
    assert len(recorder.requests) == 1


@pytest.mark.parametrize("status", [400, 401, 404, 500])
async def test_http_errors_are_llm_errors_without_retry(status: int) -> None:
    recorder = Recorder(httpx2.Response(status, json={"error": {"message": "boom"}}))
    with pytest.raises(LlmError, match=str(status)) as caught:
        await make_gateway(recorder).complete(orchestrator_request())
    assert not isinstance(caught.value, LlmTimeoutError)
    assert len(recorder.requests) == 1


async def test_response_error_object_is_an_llm_error() -> None:
    payload = responses_payload(text='{"answer": "ok"}')
    payload["error"] = {"code": "server_error", "message": "boom"}
    with pytest.raises(LlmError):
        await make_gateway(Recorder(ok(payload))).complete(orchestrator_request())


# --- logging ----------------------------------------------------------------------------------


def _log_text(caplog: pytest.LogCaptureFixture) -> str:
    return "\n".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)


async def test_completion_is_logged_without_payloads(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    recorder = Recorder(ok(responses_payload(text='{"answer": "resposta-sigilosa"}')))
    await make_gateway(recorder).complete(orchestrator_request())

    completed = [r for r in caplog.records if r.getMessage() == "llm_call_completed"]
    assert len(completed) == 1
    assert completed[0].__dict__["cached_tokens"] == 400
    text = _log_text(caplog)
    assert SECRET_PROMPT not in text
    assert "resposta-sigilosa" not in text


async def test_payloads_are_logged_only_when_enabled(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    recorder = Recorder(ok(responses_payload(text='{"answer": "ok"}')))
    await make_gateway(recorder, log_payloads=True).complete(orchestrator_request())

    assert SECRET_PROMPT in _log_text(caplog)

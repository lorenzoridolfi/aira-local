"""LiteLlmGateway against a mocked HTTP transport (no network)."""

from decimal import Decimal

import httpx2

from app.modules.orchestration.application.ports.outbound.llm import LlmCallRole
from app.modules.orchestration.infrastructure.llm.litellm import LiteLlmConfig, LiteLlmGateway
from app.modules.orchestration.infrastructure.llm.pricing import PriceTable, TokenPrice
from tests.unit.orchestration.infrastructure.llm.test_azure_openai import (
    SCHEMA,
    TOOL,
    Recorder,
    chat_payload,
    ok,
    orchestrator_request,
    responses_payload,
)


async def _key() -> str:
    return "sk-gateway-key"


def make_gateway(
    recorder: Recorder, *, api_version: str | None = None, use_responses: bool = False
) -> LiteLlmGateway:
    config = LiteLlmConfig(
        base_url="https://gateway.example/v1",
        orchestrator_model="aira-gpt-5.4",
        participant_model="aira-gpt-4o-mini",
        use_responses=use_responses,
        api_version=api_version,
        orchestrator_reasoning_effort="medium",
        timeout_seconds=5,
    )
    pricing = PriceTable(
        {
            "aira-gpt-5.4": TokenPrice(
                input_per_million=Decimal("2"),
                cached_input_per_million=Decimal("0.5"),
                output_per_million=Decimal("10"),
            )
        }
    )
    return LiteLlmGateway(
        config.as_gateway_config(),
        api_key=_key,
        pricing=pricing,
        http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(recorder)),
    )


async def test_chat_completions_go_to_the_gateway_with_its_key() -> None:
    recorder = Recorder(ok(chat_payload(content='{"answer": "ok"}')))

    result = await make_gateway(recorder).complete(orchestrator_request())

    request = recorder.requests[0]
    assert str(request.url) == "https://gateway.example/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer sk-gateway-key"
    assert "api-version" not in request.url.params
    body = recorder.body()
    assert body["model"] == "aira-gpt-5.4"
    assert body["response_format"]["json_schema"] == {
        "name": "orchestrator_decision",
        "schema": SCHEMA,
        "strict": True,
    }
    assert body["reasoning_effort"] == "medium"
    assert result.deployment == "aira-gpt-5.4"
    assert result.output == {"answer": "ok"}
    assert result.usage.cost_usd == Decimal("0.0034")


async def test_reasoning_alias_never_gets_a_temperature() -> None:
    recorder = Recorder(ok(chat_payload(content='{"answer": "ok"}')))

    await make_gateway(recorder).complete(orchestrator_request(temperature=0.2))

    assert "temperature" not in recorder.body()


async def test_participants_run_on_the_participant_model() -> None:
    recorder = Recorder(
        ok(chat_payload(content='{"answer": "a"}')), ok(chat_payload(content='{"answer": "b"}'))
    )
    gateway = make_gateway(recorder)

    await gateway.complete(orchestrator_request(call_role=LlmCallRole.PARTICIPANT, temperature=0.4))
    await gateway.complete(
        orchestrator_request(call_role=LlmCallRole.PARTICIPANT, model_id="aira-sonnet")
    )

    first, second = recorder.body(0), recorder.body(1)
    assert first["model"] == "aira-gpt-4o-mini"
    assert first["temperature"] == 0.4
    assert second["model"] == "aira-gpt-4o-mini"


async def test_api_version_goes_in_the_body_of_a_tool_call() -> None:
    # With tools the proxy calls Azure's Responses API; without a recent api_version in the
    # body, the model group's own one makes Azure answer 400 (every lens failed so in hml).
    recorder = Recorder(ok(chat_payload(content="leitura")))

    await make_gateway(recorder, api_version="2025-03-01-preview").complete(
        orchestrator_request(call_role=LlmCallRole.PARTICIPANT, tools=(TOOL,), response_format=None)
    )

    request = recorder.requests[0]
    assert "api-version" not in request.url.params
    body = recorder.body()
    assert body["api_version"] == "2025-03-01-preview"
    assert body["tools"][0]["function"]["name"] == TOOL.name


async def test_api_version_goes_in_the_body_of_a_responses_call() -> None:
    recorder = Recorder(ok(responses_payload(text='{"answer": "ok"}')))

    await make_gateway(recorder, api_version="2025-03-01-preview", use_responses=True).complete(
        orchestrator_request()
    )

    assert recorder.body()["api_version"] == "2025-03-01-preview"


async def test_without_api_version_the_body_has_none() -> None:
    recorder = Recorder(ok(chat_payload(content='{"answer": "ok"}')))

    await make_gateway(recorder).complete(orchestrator_request())

    assert "api_version" not in recorder.body()

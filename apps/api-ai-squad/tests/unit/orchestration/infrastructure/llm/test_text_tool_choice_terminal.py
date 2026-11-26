"""T9a: free-text calls, output token ceiling, forced tool choice and terminal errors.

Runs the same contract against the SDK adapter (Responses and Chat Completions) and the
LangChain adapter, over a mocked HTTP transport (no network).
"""

from collections.abc import Callable
from decimal import Decimal
from typing import Any

import httpx2
import pytest

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmGateway,
    LlmMessage,
    LlmRequest,
    LlmTerminalError,
    MessageRole,
    ToolCall,
)
from app.modules.orchestration.infrastructure.llm.fake_gateway import DeterministicFakeLlmGateway
from app.modules.orchestration.infrastructure.llm.retry import is_terminal_provider_error
from tests.fakes.llm import FakeLlmGateway, text, tool_calls
from tests.unit.orchestration.infrastructure.llm import test_azure_openai as sdk
from tests.unit.orchestration.infrastructure.llm import test_langchain_azure as lc
from tests.unit.orchestration.infrastructure.llm.test_azure_openai import (
    TOOL,
    Recorder,
    chat_payload,
    ok,
    responses_payload,
)

MARKDOWN = "## Resumo\n\nTexto livre da lente."

type MakeGateway = Callable[[Recorder], LlmGateway]


def _sdk_responses(recorder: Recorder) -> LlmGateway:
    return sdk.make_gateway(recorder, max_retries=2)


def _sdk_chat(recorder: Recorder) -> LlmGateway:
    return sdk.make_gateway(recorder, use_responses=False, max_retries=2)


def _langchain(recorder: Recorder) -> LlmGateway:
    return lc.make_gateway(recorder, max_retries=2)


RESPONSES_GATEWAYS = pytest.mark.parametrize(
    "make", [_sdk_responses, _langchain], ids=["sdk", "langchain"]
)
ALL_GATEWAYS = pytest.mark.parametrize(
    "make", [_sdk_responses, _sdk_chat, _langchain], ids=["sdk", "sdk-chat", "langchain"]
)


def text_request(**overrides: Any) -> LlmRequest:
    values: dict[str, Any] = {
        "call_role": LlmCallRole.ORCHESTRATOR,
        "messages": (
            LlmMessage(role=MessageRole.SYSTEM, content="sistema"),
            LlmMessage(role=MessageRole.USER, content="escreva"),
        ),
    }
    values.update(overrides)
    return LlmRequest(**values)


def text_reply(make: MakeGateway, content: str = MARKDOWN) -> httpx2.Response:
    if make is _sdk_chat:
        return ok(chat_payload(content=content))
    return ok(responses_payload(text=content))


def call_reply(make: MakeGateway) -> httpx2.Response:
    if make is _sdk_chat:
        return ok(
            chat_payload(
                calls=[
                    {
                        "id": "call_1",
                        "type": "function",
                        "function": {"name": "search_dossier", "arguments": '{"query": "x"}'},
                    }
                ]
            )
        )
    return ok(
        responses_payload(
            calls=[
                {
                    "id": "fc_1",
                    "call_id": "call_1",
                    "name": "search_dossier",
                    "arguments": '{"query": "x"}',
                }
            ]
        )
    )


def error(status: int, message: str, code: str | None = None) -> httpx2.Response:
    return httpx2.Response(
        status, json={"error": {"message": message, "type": "error", "code": code}}
    )


# --- free text ------------------------------------------------------------------------------


@ALL_GATEWAYS
async def test_text_call_sends_no_format_and_returns_the_text(make: MakeGateway) -> None:
    recorder = Recorder(text_reply(make))
    result = await make(recorder).complete(text_request())

    body = recorder.body()
    assert "response_format" not in body
    assert "format" not in body.get("text", {})
    assert "tool_choice" not in body
    assert result.text == MARKDOWN
    assert result.output is None
    assert result.tool_calls == ()


@ALL_GATEWAYS
async def test_text_call_usage_and_cost_are_accounted_like_structured(make: MakeGateway) -> None:
    result = await make(Recorder(text_reply(make))).complete(text_request())

    assert result.usage.input_tokens == 1000
    assert result.usage.output_tokens == 200
    assert result.usage.cached_tokens == 400
    assert result.usage.llm_calls == 1
    assert result.usage.cost_usd == Decimal("0.0034")


@ALL_GATEWAYS
async def test_text_call_with_tools_returns_the_tool_calls(make: MakeGateway) -> None:
    result = await make(Recorder(call_reply(make))).complete(text_request(tools=(TOOL,)))

    assert result.tool_calls == (
        ToolCall(id="call_1", name="search_dossier", arguments={"query": "x"}),
    )
    assert result.text is None
    assert result.output is None


@RESPONSES_GATEWAYS
async def test_text_cut_by_the_ceiling_is_kept(make: MakeGateway) -> None:
    payload = responses_payload(text="## Resumo\n\nparcial")
    payload["status"] = "incomplete"
    payload["incomplete_details"] = {"reason": "max_output_tokens"}
    result = await make(Recorder(ok(payload))).complete(text_request(max_output_tokens=10))

    assert result.text == "## Resumo\n\nparcial"


@RESPONSES_GATEWAYS
async def test_text_cut_before_any_text_is_an_llm_error(make: MakeGateway) -> None:
    payload = responses_payload()
    payload["status"] = "incomplete"
    payload["incomplete_details"] = {"reason": "max_output_tokens"}
    with pytest.raises(LlmError):
        await make(Recorder(ok(payload))).complete(text_request(max_output_tokens=10))


async def test_chat_text_cut_by_the_ceiling_is_kept() -> None:
    payload = chat_payload(content="parcial")
    payload["choices"][0]["finish_reason"] = "length"
    result = await _sdk_chat(Recorder(ok(payload))).complete(text_request())

    assert result.text == "parcial"


# --- output token ceiling -------------------------------------------------------------------


@RESPONSES_GATEWAYS
async def test_ceiling_is_sent_as_max_output_tokens(make: MakeGateway) -> None:
    recorder = Recorder(text_reply(make))
    await make(recorder).complete(text_request(max_output_tokens=1234))

    assert recorder.body()["max_output_tokens"] == 1234
    assert "max_tokens" not in recorder.body()


async def test_chat_ceiling_is_sent_as_max_completion_tokens() -> None:
    recorder = Recorder(text_reply(_sdk_chat))
    await _sdk_chat(recorder).complete(text_request(max_output_tokens=1234))

    assert recorder.body()["max_completion_tokens"] == 1234
    assert "max_tokens" not in recorder.body()


@ALL_GATEWAYS
async def test_no_ceiling_sends_no_token_parameter(make: MakeGateway) -> None:
    recorder = Recorder(text_reply(make))
    await make(recorder).complete(text_request())

    body = recorder.body()
    assert not {"max_output_tokens", "max_completion_tokens", "max_tokens"} & body.keys()


# --- tool choice ----------------------------------------------------------------------------


@ALL_GATEWAYS
async def test_required_tool_choice_is_sent(make: MakeGateway) -> None:
    recorder = Recorder(call_reply(make))
    await make(recorder).complete(text_request(tools=(TOOL,), tool_choice="required"))

    assert recorder.body()["tool_choice"] == "required"


@ALL_GATEWAYS
async def test_required_without_tools_sends_no_tool_choice(make: MakeGateway) -> None:
    recorder = Recorder(text_reply(make))
    await make(recorder).complete(text_request(tool_choice="required"))

    assert "tool_choice" not in recorder.body()


@ALL_GATEWAYS
async def test_rejected_tool_choice_falls_back_to_auto(make: MakeGateway) -> None:
    recorder = Recorder(
        error(400, "Unsupported value: 'tool_choice' does not support 'required'."),
        text_reply(make),
    )
    result = await make(recorder).complete(text_request(tools=(TOOL,), tool_choice="required"))

    assert len(recorder.requests) == 2
    assert recorder.body(0)["tool_choice"] == "required"
    assert "tool_choice" not in recorder.body(1)
    assert result.text == MARKDOWN


@ALL_GATEWAYS
async def test_other_bad_request_is_not_retried_without_tool_choice(make: MakeGateway) -> None:
    recorder = Recorder(error(400, "context length exceeded"))
    with pytest.raises(LlmError):
        await make(recorder).complete(text_request(tools=(TOOL,), tool_choice="required"))
    assert len(recorder.requests) == 1


# --- terminal errors ------------------------------------------------------------------------


@ALL_GATEWAYS
@pytest.mark.parametrize(
    ("status", "message", "code"),
    [
        (401, "Access denied due to invalid subscription key.", "401"),
        (403, "Forbidden", None),
        (429, "You exceeded your current quota.", "insufficient_quota"),
        (400, "Incorrect API key provided.", "invalid_api_key"),
        (400, "Billing hard limit has been reached.", "billing_hard_limit_reached"),
        (400, "This account has been deactivated.", "account_deactivated"),
    ],
)
async def test_terminal_errors_are_classified_and_not_retried(
    make: MakeGateway, status: int, message: str, code: str | None
) -> None:
    recorder = Recorder(error(status, message, code))
    with pytest.raises(LlmTerminalError):
        await make(recorder).complete(text_request())
    assert len(recorder.requests) == 1


@ALL_GATEWAYS
@pytest.mark.parametrize("status", [400, 404, 500])
async def test_ordinary_http_errors_are_not_terminal(make: MakeGateway, status: int) -> None:
    recorder = Recorder(error(status, "boom"))
    with pytest.raises(LlmError) as raised:
        await make(recorder).complete(text_request())
    assert not isinstance(raised.value, LlmTerminalError)


@ALL_GATEWAYS
async def test_plain_throttling_is_still_retried_not_terminal(make: MakeGateway) -> None:
    recorder = Recorder(error(429, "Rate limit reached", "429"), text_reply(make))
    result = await make(recorder).complete(text_request())

    assert result.text == MARKDOWN
    assert len(recorder.requests) == 2


def test_terminal_classification_matches_the_v2_markers() -> None:
    assert is_terminal_provider_error(LlmTerminalError("x"))
    assert is_terminal_provider_error(RuntimeError("Error: insufficient_quota"))
    assert not is_terminal_provider_error(RuntimeError("Rate limit reached"))


# --- fakes ----------------------------------------------------------------------------------


# Synthesis, judge and chat answer their own shapes (``test_deliverable_roles.py``).
_MARKDOWN_ROLES = [
    role
    for role in LlmCallRole
    if role not in {LlmCallRole.SYNTHESIS, LlmCallRole.JUDGE, LlmCallRole.CHAT}
]


@pytest.mark.parametrize("role", _MARKDOWN_ROLES)
async def test_deterministic_fake_answers_text_calls_with_markdown(role: LlmCallRole) -> None:
    result = await DeterministicFakeLlmGateway().complete(
        text_request(call_role=role, tools=(TOOL,), tool_choice="required")
    )

    assert result.text is not None
    assert result.text.startswith("## Resumo")
    assert role.value in result.text
    assert result.output is None
    assert result.tool_calls == ()
    assert result.usage.llm_calls == 1


async def test_scripted_fake_replays_text_tool_calls_and_errors() -> None:
    fake = FakeLlmGateway()
    fake.script(
        LlmCallRole.PARTICIPANT,
        tool_calls(("abrir_dossie", {"slice": "a"})),
        text(MARKDOWN),
        LlmTerminalError("quota"),
    )
    request = text_request(call_role=LlmCallRole.PARTICIPANT)

    assert (await fake.complete(request)).tool_calls[0].name == "abrir_dossie"
    assert (await fake.complete(request)).text == MARKDOWN
    with pytest.raises(LlmTerminalError):
        await fake.complete(request)

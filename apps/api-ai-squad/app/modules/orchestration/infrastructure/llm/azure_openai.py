"""``LlmGateway`` over Azure OpenAI (GPT-5.4) with the official ``openai`` SDK (FONTE §12).

Uses the Responses API by default and Chat Completions when ``use_responses`` is off
(``AZURE_OPENAI_USE_RESPONSES=false``, TD-7). Structured output and function tools are always
``strict``; a request without ``response_format`` is a free-text call (``LlmResult.text``).
The SDK's own retries are disabled: throttling (429) is retried here, honouring
``retry-after``, so the attempts and their waits are visible and testable. Nothing from the
SDK leaves this module (:mod:`litellm` reuses it with a plain ``AsyncOpenAI`` client).
"""

import asyncio
import json
import logging
import random
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

import httpx2
from openai import AsyncAzureOpenAI, AsyncOpenAI
from opentelemetry import trace
from opentelemetry.trace import SpanKind, Status, StatusCode

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmMessage,
    LlmRequest,
    LlmResult,
    LlmTool,
    MessageRole,
    ToolCall,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Usage
from app.modules.orchestration.infrastructure.llm.pricing import PriceTable
from app.modules.orchestration.infrastructure.llm.retry import (
    RetryPolicy,
    Sleep,
    call_forcing_tool,
)
from app.modules.orchestration.infrastructure.llm.routing import (
    reasoning_effort,
    resolve_deployment,
    temperature_for,
)

logger = logging.getLogger(__name__)
_tracer = trace.get_tracer(__name__)

# OpenTelemetry GenAI semantic conventions: the provider name for Azure OpenAI.
GEN_AI_SYSTEM = "az.ai.openai"

type ApiKeyProvider = Callable[[], Awaitable[str]]


@dataclass(frozen=True, slots=True)
class AzureOpenAiConfig:
    endpoint: str
    api_version: str
    orchestrator_deployment: str
    participant_deployment: str
    use_responses: bool = True
    orchestrator_reasoning_effort: str | None = None
    participant_reasoning_effort: str | None = None
    timeout_seconds: float = 120.0
    max_retries: int = 3
    named_model_deployment: str | None = None
    """Deployment of a model named by the squad (the judge's ``quality_gate_judge_model``):
    ``LLM_MODEL``. ``None`` sends the named value as the deployment name."""
    log_payloads: bool = False


@dataclass(frozen=True, slots=True)
class _Reply:
    output: JsonObject | None
    tool_calls: tuple[ToolCall, ...]
    input_tokens: int
    output_tokens: int
    cached_tokens: int
    text: str | None = None
    response_id: str | None = None
    reasoning_tokens: int | None = None


class AzureOpenAiLlmGateway:
    gen_ai_system = GEN_AI_SYSTEM

    def __init__(
        self,
        config: AzureOpenAiConfig,
        *,
        api_key: ApiKeyProvider,
        pricing: PriceTable,
        http_client: httpx2.AsyncClient | None = None,
        sleep: Sleep = asyncio.sleep,
        jitter: Callable[[], float] = random.random,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        self._config = config
        self._pricing = pricing
        self._retry = RetryPolicy(max_retries=config.max_retries, sleep=sleep, jitter=jitter)
        self._monotonic = monotonic
        self._client = self._build_client(config, api_key, http_client)

    def _build_client(
        self,
        config: AzureOpenAiConfig,
        api_key: ApiKeyProvider,
        http_client: httpx2.AsyncClient | None,
    ) -> AsyncOpenAI:
        return AsyncAzureOpenAI(
            azure_endpoint=normalize_endpoint(config.endpoint),
            api_version=config.api_version,
            api_key=api_key,
            max_retries=0,
            timeout=config.timeout_seconds,
            http_client=http_client,
        )

    async def aclose(self) -> None:
        await self._client.close()

    def resolve_deployment(self, request: LlmRequest) -> str:
        """Orchestrator, authoring and triage → the orchestrator's deployment; synthesis, judge
        and chat → ``model_id`` or the orchestrator's; participant → the participant's
        (:mod:`routing`)."""
        return resolve_deployment(self._config, request)

    def _reasoning_effort(self, role: LlmCallRole) -> str | None:
        return reasoning_effort(self._config, role)

    def _extra_body(self) -> dict[str, Any] | None:
        """Extra body fields of every call; Azure has none (LiteLLM sends its api-version)."""
        return None

    async def complete(self, request: LlmRequest) -> LlmResult:
        deployment = self.resolve_deployment(request)
        with _tracer.start_as_current_span(f"chat {deployment}", kind=SpanKind.CLIENT) as span:
            span.set_attribute("gen_ai.operation.name", "chat")
            span.set_attribute("gen_ai.system", self.gen_ai_system)
            span.set_attribute("gen_ai.request.model", deployment)
            started = self._monotonic()
            try:
                reply = await self._call_with_retries(request, deployment)
            except LlmError as error:
                span.set_status(Status(StatusCode.ERROR, type(error).__name__))
                logger.warning(
                    "llm_call_failed",
                    extra={"deployment": deployment, "error_type": type(error).__name__},
                )
                raise
            latency_ms = int((self._monotonic() - started) * 1000)
            cost = self._pricing.cost(
                deployment,
                input_tokens=reply.input_tokens,
                cached_tokens=reply.cached_tokens,
                output_tokens=reply.output_tokens,
            )
            usage = Usage(
                input_tokens=reply.input_tokens,
                output_tokens=reply.output_tokens,
                cached_tokens=reply.cached_tokens,
                cost_usd=cost,
                llm_calls=1,
            )
            span.set_attribute("gen_ai.usage.input_tokens", reply.input_tokens)
            span.set_attribute("gen_ai.usage.output_tokens", reply.output_tokens)
            span.set_attribute("gen_ai.usage.cached_tokens", reply.cached_tokens)
            span.set_attribute("aira.llm.cost_usd", float(cost))
        logger.info(
            "llm_call_completed",
            extra={
                "deployment": deployment,
                "call_role": request.call_role.value,
                "input_tokens": reply.input_tokens,
                "output_tokens": reply.output_tokens,
                "cached_tokens": reply.cached_tokens,
                "cost_usd": str(cost),
                "latency_ms": latency_ms,
                "tool_calls": len(reply.tool_calls),
            },
        )
        if self._config.log_payloads:
            logger.debug(
                "llm_payload",
                extra={
                    "deployment": deployment,
                    "messages": [m.content for m in request.messages],
                    "output": reply.output,
                    "text": reply.text,
                    "tool_calls": [(c.name, c.arguments) for c in reply.tool_calls],
                },
            )
        return LlmResult(
            deployment=deployment,
            usage=usage,
            latency_ms=latency_ms,
            output=reply.output,
            tool_calls=reply.tool_calls,
            text=reply.text,
            provider_response_id=reply.response_id,
            reasoning_tokens=reply.reasoning_tokens,
        )

    async def _call_with_retries(self, request: LlmRequest, deployment: str) -> _Reply:
        async def call(force_tool: bool) -> _Reply:
            if self._config.use_responses:
                return await self._call_responses(request, deployment, force_tool=force_tool)
            return await self._call_chat(request, deployment, force_tool=force_tool)

        return await call_forcing_tool(
            call,
            force=bool(request.tools) and request.tool_choice == "required",
            policy=self._retry,
            deployment=deployment,
        )

    # --- Responses API ----------------------------------------------------------------------

    async def _call_responses(
        self, request: LlmRequest, deployment: str, *, force_tool: bool
    ) -> _Reply:
        kwargs: dict[str, Any] = {
            "model": deployment,
            "input": _responses_input(request.messages),
            "store": False,
        }
        if request.response_format is not None:
            kwargs["text"] = {
                "format": {
                    "type": "json_schema",
                    "name": request.response_format.name,
                    "schema": request.response_format.schema,
                    "strict": True,
                }
            }
        if request.tools:
            kwargs["tools"] = [_responses_tool(tool) for tool in request.tools]
            if force_tool:
                kwargs["tool_choice"] = "required"
        if request.max_output_tokens is not None:
            kwargs["max_output_tokens"] = request.max_output_tokens
        effort = self._reasoning_effort(request.call_role)
        if effort:
            kwargs["reasoning"] = {"effort": effort}
        temperature = temperature_for(request, deployment)
        if temperature is not None:
            kwargs["temperature"] = temperature
        extra_body = self._extra_body()
        if extra_body:
            kwargs["extra_body"] = extra_body
        response = await self._client.responses.create(**kwargs)
        truncated = (
            response.status == "incomplete"
            and response.incomplete_details is not None
            and response.incomplete_details.reason == "max_output_tokens"
        )
        if response.status not in (None, "completed") and not (
            truncated and request.response_format is None
        ):
            raise LlmError(f"response finished with status {response.status!r}")
        calls = tuple(
            ToolCall(id=item.call_id, name=item.name, arguments=_parse_object(item.arguments))
            for item in response.output
            if item.type == "function_call"
        )
        output, text = _final_answer(request, calls, response.output_text, truncated=truncated)
        usage = response.usage
        return _Reply(
            output=output,
            text=text,
            tool_calls=calls,
            input_tokens=usage.input_tokens if usage else 0,
            output_tokens=usage.output_tokens if usage else 0,
            cached_tokens=usage.input_tokens_details.cached_tokens if usage else 0,
            response_id=response.id or None,
            reasoning_tokens=_reasoning(usage.output_tokens_details if usage else None),
        )

    # --- Chat Completions (fallback) --------------------------------------------------------

    async def _call_chat(self, request: LlmRequest, deployment: str, *, force_tool: bool) -> _Reply:
        kwargs: dict[str, Any] = {
            "model": deployment,
            "messages": [_chat_message(message) for message in request.messages],
        }
        if request.response_format is not None:
            kwargs["response_format"] = {
                "type": "json_schema",
                "json_schema": {
                    "name": request.response_format.name,
                    "schema": request.response_format.schema,
                    "strict": True,
                },
            }
        if request.tools:
            kwargs["tools"] = [_chat_tool(tool) for tool in request.tools]
            if force_tool:
                kwargs["tool_choice"] = "required"
        if request.max_output_tokens is not None:
            # GPT-5/o-series (reasoning) models reject ``max_tokens``; the v4 runs only on
            # GPT-5.x deployments, so the ceiling always goes as ``max_completion_tokens``.
            kwargs["max_completion_tokens"] = request.max_output_tokens
        effort = self._reasoning_effort(request.call_role)
        if effort:
            kwargs["reasoning_effort"] = effort
        temperature = temperature_for(request, deployment)
        if temperature is not None:
            kwargs["temperature"] = temperature
        extra_body = self._extra_body()
        if extra_body:
            kwargs["extra_body"] = extra_body
        completion = await self._client.chat.completions.create(**kwargs)
        if not completion.choices:
            raise LlmError("provider returned no choices")
        choice = completion.choices[0]
        truncated = choice.finish_reason == "length"
        if choice.finish_reason == "content_filter" or (
            truncated and request.response_format is not None
        ):
            raise LlmError(f"completion finished with reason {choice.finish_reason!r}")
        message = choice.message
        if message.refusal:
            raise LlmError("model refused to answer")
        calls = tuple(
            ToolCall(
                id=call.id,
                name=call.function.name,
                arguments=_parse_object(call.function.arguments),
            )
            for call in message.tool_calls or ()
            if call.type == "function"
        )
        output, text = _final_answer(request, calls, message.content or "", truncated=truncated)
        usage = completion.usage
        cached = 0
        if usage and usage.prompt_tokens_details and usage.prompt_tokens_details.cached_tokens:
            cached = usage.prompt_tokens_details.cached_tokens
        return _Reply(
            output=output,
            text=text,
            tool_calls=calls,
            input_tokens=usage.prompt_tokens if usage else 0,
            output_tokens=usage.completion_tokens if usage else 0,
            cached_tokens=cached,
            response_id=completion.id or None,
            reasoning_tokens=_reasoning(usage.completion_tokens_details if usage else None),
        )


# --- mapping helpers ------------------------------------------------------------------------


def _reasoning(details: Any) -> int | None:
    """``reasoning_tokens`` of the usage details (Responses or Chat), ``None`` when absent."""
    value = getattr(details, "reasoning_tokens", None) if details is not None else None
    return value if isinstance(value, int) else None


def normalize_endpoint(endpoint: str) -> str:
    """Azure resource base URL with a trailing slash, as ``api-ai-squad`` builds it: a URL
    copied from the portal with ``/openai/deployments/...`` is cut back to the resource."""
    return endpoint.split("/openai/", maxsplit=1)[0].rstrip("/") + "/"


def _final_answer(
    request: LlmRequest, calls: tuple[ToolCall, ...], raw: str, *, truncated: bool
) -> tuple[JsonObject | None, str | None]:
    """``(output, text)`` of a reply: nothing when it asks for tools, the decoded JSON for a
    structured call, the raw text for a free-text one.

    A free-text answer cut by the token ceiling is kept, as the v2 keeps it; an empty one is
    an error (a reasoning model spent the whole ceiling thinking)."""
    if calls:
        return None, None
    if request.response_format is not None:
        return _parse_object(raw), None
    if truncated and not raw.strip():
        raise LlmError("response hit the output token ceiling before any text")
    return None, raw


def _parse_object(raw: str) -> JsonObject:
    try:
        value = json.loads(raw)
    except json.JSONDecodeError as error:
        raise LlmError("model output is not valid JSON") from error
    if not isinstance(value, dict):
        raise LlmError("model output is not a JSON object")
    return value


def _responses_input(messages: tuple[LlmMessage, ...]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for message in messages:
        if message.role is MessageRole.TOOL:
            items.append(
                {
                    "type": "function_call_output",
                    "call_id": message.tool_call_id,
                    "output": message.content,
                }
            )
            continue
        if message.content or not message.tool_calls:
            items.append({"role": message.role.value, "content": message.content})
        for call in message.tool_calls:
            items.append(
                {
                    "type": "function_call",
                    "call_id": call.id,
                    "name": call.name,
                    "arguments": json.dumps(call.arguments, ensure_ascii=False),
                }
            )
    return items


def _responses_tool(tool: LlmTool) -> dict[str, Any]:
    return {
        "type": "function",
        "name": tool.name,
        "description": tool.description,
        "parameters": tool.parameters,
        "strict": True,
    }


def _chat_message(message: LlmMessage) -> dict[str, Any]:
    if message.role is MessageRole.TOOL:
        return {"role": "tool", "tool_call_id": message.tool_call_id, "content": message.content}
    payload: dict[str, Any] = {"role": message.role.value, "content": message.content}
    if message.tool_calls:
        payload["content"] = message.content or None
        payload["tool_calls"] = [
            {
                "id": call.id,
                "type": "function",
                "function": {
                    "name": call.name,
                    "arguments": json.dumps(call.arguments, ensure_ascii=False),
                },
            }
            for call in message.tool_calls
        ]
    return payload


def _chat_tool(tool: LlmTool) -> dict[str, Any]:
    return {
        "type": "function",
        "function": {
            "name": tool.name,
            "description": tool.description,
            "parameters": tool.parameters,
            "strict": True,
        },
    }

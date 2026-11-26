"""``LlmGateway`` over Azure OpenAI through LangChain's ``AzureChatOpenAI`` (LG-40, LG-41).

Same contract as :class:`AzureOpenAiLlmGateway`: Responses API, strict structured output and
strict function tools, the same deployment and reasoning effort per call role, usage with
cached tokens priced by the same :class:`PriceTable`, the same OTel span and
``llm_call_completed`` log, and only 429 retried (by the shared :mod:`retry`, with the
client's own retries disabled). Nothing from LangChain leaves this module.

Checked against the installed ``langchain-openai`` 1.7.0 source:

- ``bind_tools(tools, strict=True, response_format=...)`` sends tools and the JSON Schema
  text format in one Responses call; ``with_structured_output`` cannot be combined with tools,
  so it is not used here (design §7 allows either).
- A ``response_format`` dict with ``name``/``schema``/``strict`` becomes
  ``text.format = {"type": "json_schema", ...}``; ``model`` and ``reasoning`` bound per call
  override the instance defaults in the payload.
- ``AIMessage.usage_metadata`` carries ``input_tokens``, ``output_tokens`` and
  ``input_token_details.cache_read`` (from ``input_tokens_details.cached_tokens``).
- LangChain re-raises provider errors as subclasses of the ``openai`` ones, so the shared
  error mapping applies unchanged.
- Without ``response_format`` (a free-text call) nothing sets ``text.format`` and the reply's
  ``AIMessage.text`` is the answer. A bound ``max_tokens`` is renamed to the Responses
  ``max_output_tokens`` by ``_construct_responses_api_payload``; ``bind_tools(tool_choice=
  "required")`` sends ``tool_choice: "required"`` as is.
"""

import asyncio
import json
import logging
import random
import time
from collections.abc import Callable
from typing import Any, NoReturn

import httpx2
from langchain_core.messages import (
    AIMessage,
    BaseMessage,
    HumanMessage,
    SystemMessage,
    ToolMessage,
)
from langchain_openai import AzureChatOpenAI
from openai import AsyncAzureOpenAI
from opentelemetry import trace
from opentelemetry.trace import SpanKind, Status, StatusCode

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmMessage,
    LlmRequest,
    LlmResult,
    LlmTerminalError,
    LlmTool,
    MessageRole,
    ToolCall,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Usage
from app.modules.orchestration.infrastructure.llm.azure_openai import (
    GEN_AI_SYSTEM,
    ApiKeyProvider,
    AzureOpenAiConfig,
    normalize_endpoint,
)
from app.modules.orchestration.infrastructure.llm.pricing import PriceTable
from app.modules.orchestration.infrastructure.llm.retry import (
    RetryPolicy,
    Sleep,
    call_forcing_tool,
    is_terminal_provider_error,
)
from app.modules.orchestration.infrastructure.llm.routing import (
    reasoning_effort,
    resolve_deployment,
    temperature_for,
)

logger = logging.getLogger(__name__)
_tracer = trace.get_tracer(__name__)


class _NoSyncClient:
    """Stands in for the sync OpenAI client, which this async-only adapter never uses.

    ``AzureChatOpenAI`` builds a sync client unless one is given, and that client cannot take
    the async API-key provider. Any sync use is a bug, so it fails loudly.
    """

    def __getattr__(self, name: str) -> NoReturn:
        raise LlmError("the LangChain gateway is async-only")


class LangChainAzureLlmGateway:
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
        if not config.use_responses:
            # LG-40: this adapter is Responses-only; Chat Completions stays on the SDK client.
            raise ValueError("LLM_CLIENT=langchain requires AZURE_OPENAI_USE_RESPONSES=true")
        self._config = config
        self._pricing = pricing
        self._retry = RetryPolicy(max_retries=config.max_retries, sleep=sleep, jitter=jitter)
        self._monotonic = monotonic
        endpoint = normalize_endpoint(config.endpoint)
        self._client = AsyncAzureOpenAI(
            azure_endpoint=endpoint,
            api_version=config.api_version,
            api_key=api_key,
            max_retries=0,
            timeout=config.timeout_seconds,
            http_client=http_client,
        )
        sync_placeholder = _NoSyncClient()
        self._model = AzureChatOpenAI(
            azure_endpoint=endpoint,
            api_version=config.api_version,
            root_async_client=self._client,
            async_client=self._client.chat.completions,
            root_client=sync_placeholder,
            client=sync_placeholder,
            use_responses_api=True,
            store=False,
            max_retries=0,
            timeout=config.timeout_seconds,
        )

    async def aclose(self) -> None:
        await self._client.close()

    def resolve_deployment(self, request: LlmRequest) -> str:
        """Same routing as the SDK adapter (:mod:`routing`)."""
        return resolve_deployment(self._config, request)

    def _reasoning_effort(self, role: LlmCallRole) -> str | None:
        return reasoning_effort(self._config, role)

    async def complete(self, request: LlmRequest) -> LlmResult:
        deployment = self.resolve_deployment(request)
        with _tracer.start_as_current_span(f"chat {deployment}", kind=SpanKind.CLIENT) as span:
            span.set_attribute("gen_ai.operation.name", "chat")
            span.set_attribute("gen_ai.system", GEN_AI_SYSTEM)
            span.set_attribute("gen_ai.request.model", deployment)
            started = self._monotonic()
            try:
                message = await call_forcing_tool(
                    lambda force_tool: self._invoke(request, deployment, force_tool=force_tool),
                    force=bool(request.tools) and request.tool_choice == "required",
                    policy=self._retry,
                    deployment=deployment,
                )
                output, text, tool_calls = _decode(
                    message, structured=request.response_format is not None
                )
            except LlmError as error:
                span.set_status(Status(StatusCode.ERROR, type(error).__name__))
                logger.warning(
                    "llm_call_failed",
                    extra={"deployment": deployment, "error_type": type(error).__name__},
                )
                raise
            latency_ms = int((self._monotonic() - started) * 1000)
            input_tokens, output_tokens, cached_tokens = _usage(message)
            cost = self._pricing.cost(
                deployment,
                input_tokens=input_tokens,
                cached_tokens=cached_tokens,
                output_tokens=output_tokens,
            )
            usage = Usage(
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                cached_tokens=cached_tokens,
                cost_usd=cost,
                llm_calls=1,
            )
            span.set_attribute("gen_ai.usage.input_tokens", input_tokens)
            span.set_attribute("gen_ai.usage.output_tokens", output_tokens)
            span.set_attribute("gen_ai.usage.cached_tokens", cached_tokens)
            span.set_attribute("aira.llm.cost_usd", float(cost))
        logger.info(
            "llm_call_completed",
            extra={
                "deployment": deployment,
                "call_role": request.call_role.value,
                "input_tokens": input_tokens,
                "output_tokens": output_tokens,
                "cached_tokens": cached_tokens,
                "cost_usd": str(cost),
                "latency_ms": latency_ms,
                "tool_calls": len(tool_calls),
            },
        )
        if self._config.log_payloads:
            logger.debug(
                "llm_payload",
                extra={
                    "deployment": deployment,
                    "messages": [m.content for m in request.messages],
                    "output": output,
                    "text": text,
                    "tool_calls": [(c.name, c.arguments) for c in tool_calls],
                },
            )
        return LlmResult(
            deployment=deployment,
            usage=usage,
            latency_ms=latency_ms,
            output=output,
            tool_calls=tool_calls,
            text=text,
            provider_response_id=_response_id(message),
            reasoning_tokens=_reasoning_tokens(message),
        )

    async def _invoke(self, request: LlmRequest, deployment: str, *, force_tool: bool) -> AIMessage:
        bound: dict[str, Any] = {"model": deployment}
        if request.response_format is not None:
            bound["response_format"] = {
                "name": request.response_format.name,
                "schema": request.response_format.schema,
                "strict": True,
            }
        if request.max_output_tokens is not None:
            bound["max_tokens"] = request.max_output_tokens
        effort = self._reasoning_effort(request.call_role)
        if effort:
            bound["reasoning"] = {"effort": effort}
        temperature = temperature_for(request, deployment)
        if temperature is not None:
            bound["temperature"] = temperature
        runnable = (
            self._model.bind_tools(
                [_tool(tool) for tool in request.tools],
                strict=True,
                tool_choice="required" if force_tool else None,
                **bound,
            )
            if request.tools
            else self._model.bind(**bound)
        )
        try:
            reply = await runnable.ainvoke(_messages(request.messages))
        except ValueError as error:
            # LangChain raises ValueError for a response carrying an ``error`` object.
            if is_terminal_provider_error(error):
                raise LlmTerminalError(
                    f"provider will not serve this account: {type(error).__name__}"
                ) from error
            raise LlmError(f"provider response error: {type(error).__name__}") from error
        if not isinstance(reply, AIMessage):
            raise LlmError("LangChain returned an unexpected message type")
        return reply


# --- mapping helpers ------------------------------------------------------------------------


def _messages(messages: tuple[LlmMessage, ...]) -> list[BaseMessage]:
    mapped: list[BaseMessage] = []
    for message in messages:
        match message.role:
            case MessageRole.SYSTEM:
                mapped.append(SystemMessage(content=message.content))
            case MessageRole.USER:
                mapped.append(HumanMessage(content=message.content))
            case MessageRole.ASSISTANT:
                mapped.append(
                    AIMessage(
                        content=message.content,
                        tool_calls=[
                            {
                                "type": "tool_call",
                                "id": call.id,
                                "name": call.name,
                                "args": dict(call.arguments),
                            }
                            for call in message.tool_calls
                        ],
                    )
                )
            case MessageRole.TOOL:
                mapped.append(
                    ToolMessage(content=message.content, tool_call_id=message.tool_call_id or "")
                )
    return mapped


def _tool(tool: LlmTool) -> dict[str, Any]:
    """OpenAI function format; ``bind_tools(strict=True)`` adds ``strict`` to it."""
    return {"name": tool.name, "description": tool.description, "parameters": tool.parameters}


def _decode(
    message: AIMessage, *, structured: bool
) -> tuple[JsonObject | None, str | None, tuple[ToolCall, ...]]:
    """``(output, text, tool_calls)``, with the same rules as the SDK adapter: a free-text
    answer cut by the token ceiling is kept, an empty one is an error."""
    status = message.response_metadata.get("status")
    details = message.response_metadata.get("incomplete_details") or {}
    truncated = status == "incomplete" and details.get("reason") == "max_output_tokens"
    if status not in (None, "completed") and not (truncated and not structured):
        raise LlmError(f"response finished with status {status!r}")
    if message.invalid_tool_calls:
        raise LlmError("model returned tool call arguments that are not valid JSON")
    calls: list[ToolCall] = []
    for call in message.tool_calls:
        if not isinstance(call["args"], dict) or call["id"] is None:
            raise LlmError("model returned a malformed tool call")
        calls.append(ToolCall(id=call["id"], name=call["name"], arguments=call["args"]))
    if calls:
        return None, None, tuple(calls)
    if structured:
        return _parse_object(message.text), None, ()
    if truncated and not message.text.strip():
        raise LlmError("response hit the output token ceiling before any text")
    return None, message.text, ()


def _parse_object(raw: str) -> JsonObject:
    try:
        value = json.loads(raw)
    except json.JSONDecodeError as error:
        raise LlmError("model output is not valid JSON") from error
    if not isinstance(value, dict):
        raise LlmError("model output is not a JSON object")
    return value


def _response_id(message: AIMessage) -> str | None:
    """The provider's response id, ``response_metadata["id"]`` (Responses and Chat). Not
    ``message.id``: without a provider id LangChain fills it with its own ``run-…`` id."""
    value = (message.response_metadata or {}).get("id")
    return value if isinstance(value, str) and value else None


def _reasoning_tokens(message: AIMessage) -> int | None:
    metadata = message.usage_metadata
    if metadata is None:
        return None
    value = (metadata.get("output_token_details") or {}).get("reasoning")
    return value if isinstance(value, int) else None


def _usage(message: AIMessage) -> tuple[int, int, int]:
    metadata = message.usage_metadata
    if metadata is None:
        return 0, 0, 0
    details = metadata.get("input_token_details") or {}
    return (
        metadata["input_tokens"],
        metadata["output_tokens"],
        details.get("cache_read") or 0,
    )

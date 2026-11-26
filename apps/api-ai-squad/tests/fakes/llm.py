"""Scripted LLM gateway and a local rate limiter for tests."""

import asyncio
from collections import deque
from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from decimal import Decimal

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmRequest,
    LlmResult,
    ToolCall,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Usage
from app.shared.application.llm_call_context import CallContext, current_call_context

type ScriptedResponse = LlmResult | BaseException | Callable[[LlmRequest], LlmResult]


def fake_usage(input_tokens: int = 100, output_tokens: int = 50, cost_usd: str = "0.001") -> Usage:
    return Usage(
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        cost_usd=Decimal(cost_usd),
        llm_calls=1,
    )


def structured(output: JsonObject, *, usage: Usage | None = None) -> LlmResult:
    """A final answer with structured ``output``."""
    return LlmResult(deployment="fake", usage=usage or fake_usage(), latency_ms=1, output=output)


def text(content: str, *, usage: Usage | None = None) -> LlmResult:
    """A final free-text answer (a request without ``response_format``)."""
    return LlmResult(deployment="fake", usage=usage or fake_usage(), latency_ms=1, text=content)


def tool_calls(*calls: tuple[str, JsonObject], usage: Usage | None = None) -> LlmResult:
    """A response asking to run tools: ``(name, arguments)`` pairs."""
    return LlmResult(
        deployment="fake",
        usage=usage or fake_usage(),
        latency_ms=1,
        tool_calls=tuple(
            ToolCall(id=f"call_{index}", name=name, arguments=arguments)
            for index, (name, arguments) in enumerate(calls)
        ),
    )


class FakeLlmGateway:
    """Returns scripted responses per call role, in order, and records every request.

    A response may be an ``LlmResult`` (see :func:`structured`, :func:`text` and
    :func:`tool_calls`), an exception (raised — e.g. ``LlmTerminalError``) or a callable that
    builds the result from the request. Running out of script fails the test loudly.
    """

    def __init__(self) -> None:
        self._scripts: dict[LlmCallRole, deque[ScriptedResponse]] = {
            role: deque() for role in LlmCallRole
        }
        self.requests: list[LlmRequest] = []
        # The call-log context each request was made under (``call_context``/``call_detail``).
        self.contexts: list[CallContext | None] = []

    def script(self, role: LlmCallRole, *responses: ScriptedResponse) -> None:
        self._scripts[role].extend(responses)

    def remaining(self, role: LlmCallRole) -> int:
        return len(self._scripts[role])

    def requests_for(self, role: LlmCallRole) -> list[LlmRequest]:
        return [r for r in self.requests if r.call_role is role]

    async def complete(self, request: LlmRequest) -> LlmResult:
        self.requests.append(request)
        self.contexts.append(current_call_context())
        queue = self._scripts[request.call_role]
        if not queue:
            raise AssertionError(
                f"FakeLlmGateway: no scripted response left for {request.call_role}"
            )
        response = queue.popleft()
        if isinstance(response, BaseException):
            raise response
        if isinstance(response, LlmResult):
            return response
        return response(request)


class LocalLlmRateLimiter:
    """Semaphore with peak tracking (the Redis limiter's degraded mode does the same)."""

    def __init__(self, max_concurrency: int = 10) -> None:
        self._semaphore = asyncio.Semaphore(max_concurrency)
        self.in_flight = 0
        self.peak = 0

    def slot(self) -> AbstractAsyncContextManager[None]:
        return self._slot()

    @asynccontextmanager
    async def _slot(self) -> AsyncIterator[None]:
        async with self._semaphore:
            self.in_flight += 1
            self.peak = max(self.peak, self.in_flight)
            try:
                yield
            finally:
                self.in_flight -= 1

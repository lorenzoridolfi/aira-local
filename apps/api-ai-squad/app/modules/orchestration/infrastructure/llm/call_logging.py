"""``CallLoggingLlmGateway``: one call-log row per LLM call, ok or error (RL-01..06, CLS-01..03).

A decorator over the gateway the engine uses (design D-3), so every call of the service is
covered in one place. It records what was sent (messages and request metadata), what came
back (JSON, text or tool calls), why (``purpose_for``), when (the injected clock, at the
response or the error) and for whom (the ``UsageScope`` + the ``CallContext``).

The record is SCHEDULED, not awaited, by the :class:`ScheduledCallRecorder` the gateway
shares with the tool runs and the search providers (CLT-05): ``call_llm`` holds the
rate-limiter slot around the whole gateway, and an INSERT must not keep it (RL-06). The
pending tasks are kept (strong references) and drained by :meth:`ScheduledCallRecorder.drain`.
Logging never fails the call (RL-03) and never changes an error of the inner gateway (RL-02).

Every call is recorded (CLS-02): one without a ``UsageScope`` goes in as ``unscoped``, and a
failed INSERT is retried (CLS-03) before it is given up.
"""

import asyncio
import logging
from collections.abc import Callable
from datetime import UTC, datetime
from time import monotonic

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmGateway,
    LlmMessage,
    LlmRequest,
    LlmResult,
    ToolCall,
)
from app.modules.orchestration.application.ports.outbound.llm_call_log import (
    LlmCallEntry,
    LlmCallLog,
    call_entry,
)
from app.modules.orchestration.domain.json_types import JsonObject, JsonValue

from .usage_reporting import OPERATION_BY_ROLE

logger = logging.getLogger(__name__)

ERROR_MAX_CHARS = 500
RECORD_RETRY_DELAYS: tuple[float, ...] = (0.2, 1.0)
"""Waits between the INSERT attempts (3 attempts in all)."""


def utc_now() -> datetime:
    return datetime.now(UTC)


def error_text(exc: BaseException) -> str:
    return f"{type(exc).__name__}: {exc}"[:ERROR_MAX_CHARS]


class ScheduledCallRecorder:
    """The ``CallRecorder`` of the process: one background INSERT per entry, retried, drained
    at shutdown. Shared by the LLM gateway, the tool runs and the search providers (CLT-05)."""

    def __init__(
        self, log: LlmCallLog, *, retry_delays: tuple[float, ...] = RECORD_RETRY_DELAYS
    ) -> None:
        self._log = log
        self._retry_delays = retry_delays
        self._pending: set[asyncio.Task[None]] = set()

    def submit(self, entry: LlmCallEntry) -> None:
        try:
            task = asyncio.create_task(self._record(entry))
        except Exception as failure:
            logger.warning("llm_call_log_failed", extra={"error_type": type(failure).__name__})
            return
        self._pending.add(task)
        task.add_done_callback(self._pending.discard)

    async def drain(self) -> None:
        """Wait for every scheduled record (tests; shutdown)."""
        while self._pending:
            await asyncio.gather(*self._pending, return_exceptions=True)

    async def _record(self, entry: LlmCallEntry) -> None:
        for delay in (*self._retry_delays, None):
            try:
                await self._log.record(entry)
                return
            except Exception as failure:
                if delay is None:
                    logger.warning(
                        "llm_call_log_failed", extra={"error_type": type(failure).__name__}
                    )
                    return
                logger.info("llm_call_log_retry", extra={"error_type": type(failure).__name__})
                await asyncio.sleep(delay)


def _tool_call(call: ToolCall) -> JsonObject:
    return {"id": call.id, "name": call.name, "arguments": call.arguments}


def _message(message: LlmMessage) -> JsonObject:
    item: JsonObject = {"role": message.role.value, "content": message.content}
    if message.tool_calls:
        item["tool_calls"] = [_tool_call(call) for call in message.tool_calls]
    if message.tool_call_id is not None:
        item["tool_call_id"] = message.tool_call_id
    return item


def _request_meta(request: LlmRequest) -> JsonObject:
    meta: dict[str, JsonValue | None] = {
        "response_format": request.response_format.name if request.response_format else None,
        "tools": [tool.name for tool in request.tools] if request.tools else None,
        "tool_choice": request.tool_choice if request.tools else None,
        "max_output_tokens": request.max_output_tokens,
        "model_id": request.model_id,
        "temperature": request.temperature,
    }
    return {key: value for key, value in meta.items() if value is not None}


def _output(result: LlmResult) -> JsonObject:
    output: JsonObject = {}
    if result.output is not None:
        output["json"] = result.output
    if result.tool_calls:
        output["tool_calls"] = [_tool_call(call) for call in result.tool_calls]
    if result.text is not None:
        output["text"] = result.text
    return output


class CallLoggingLlmGateway:
    def __init__(
        self,
        inner: LlmGateway,
        recorder: ScheduledCallRecorder,
        *,
        clock: Callable[[], datetime] = utc_now,
    ) -> None:
        self._inner = inner
        self._recorder = recorder
        self._clock = clock

    async def complete(self, request: LlmRequest) -> LlmResult:
        started = monotonic()
        try:
            result = await self._inner.complete(request)
        except Exception as exc:
            self._submit(request, None, exc, started)
            raise
        self._submit(request, result, None, started)
        return result

    async def drain(self) -> None:
        await self._recorder.drain()

    async def aclose(self) -> None:
        await self.drain()
        close = getattr(self._inner, "aclose", None)
        if close is not None:
            await close()

    def _submit(
        self,
        request: LlmRequest,
        result: LlmResult | None,
        exc: Exception | None,
        started: float,
    ) -> None:
        # Built here, synchronously: the scope and the context are those of the call.
        try:
            entry = self._entry(request, result, exc, started)
        except Exception as failure:
            logger.warning("llm_call_log_failed", extra={"error_type": type(failure).__name__})
            return
        self._recorder.submit(entry)

    def _entry(
        self,
        request: LlmRequest,
        result: LlmResult | None,
        exc: Exception | None,
        started: float,
    ) -> LlmCallEntry:
        return call_entry(
            operation=None,
            default_operation=OPERATION_BY_ROLE[request.call_role],
            call_role=request.call_role.value,
            input=list[JsonValue](_message(message) for message in request.messages),
            request_meta=_request_meta(request),
            created_at=self._clock(),
            model=result.deployment if result else None,
            output=_output(result) if result else None,
            error=error_text(exc) if exc is not None else None,
            input_tokens=result.usage.input_tokens if result else None,
            output_tokens=result.usage.output_tokens if result else None,
            latency_ms=result.latency_ms if result else int((monotonic() - started) * 1000),
        )

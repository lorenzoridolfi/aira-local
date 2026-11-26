"""``SystemLoggingLlmGateway``: the system log (CloudWatch) of every LLM call (spec SL-01..07).

The outermost decorator over the gateway the engine uses, always on. While the call runs it
binds who and why (the ``UsageScope`` + the ``CallContext``) in the log context, so every line
emitted inside it — the adapters' ``llm_call_completed``, ``llm_throttled``... — carries them;
around it, it logs ``llm_call_started`` and, on failure, ``llm_call_error``.

Only sizes and metadata are logged, never the messages or the answer (SL-04): the content
stays behind ``LOG_LLM_PAYLOADS``. Logging never fails the call (SL-06).
"""

import logging
from collections.abc import Callable
from time import monotonic
from typing import Any

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmGateway,
    LlmRequest,
    LlmResult,
    LlmTerminalError,
)
from app.shared.application.llm_call_context import current_call_context, purpose_for
from app.shared.application.llm_usage import current_usage_scope
from app.shared.application.log_context import current_log_context, log_context

from .usage_reporting import OPERATION_BY_ROLE

logger = logging.getLogger(__name__)

ERROR_MAX_CHARS = 500


def _call_fields(request: LlmRequest) -> dict[str, Any]:
    """Who and why: bound in the log context for the whole call (SL-02, SL-07)."""
    scope = current_usage_scope()
    context = current_call_context()
    operation = (scope.operation if scope else None) or OPERATION_BY_ROLE[request.call_role]
    fields: dict[str, Any] = {
        "call_role": request.call_role.value,
        "llm_operation": operation,
        "llm_purpose": purpose_for(operation, context.detail if context else None),
    }
    if scope is not None:
        fields["tenant_id"] = scope.tenant_id
        fields["correlation_id"] = scope.correlation_id
        if scope.user_id is not None:
            fields["user_id"] = scope.user_id
    # The engine already binds ``run_id``; the call context covers the chat.
    if context is not None and context.run_id and "run_id" not in current_log_context():
        fields["run_id"] = context.run_id
    return fields


def _request_fields(request: LlmRequest) -> dict[str, Any]:
    """What was asked, without the content (SL-01, SL-04)."""
    fields: dict[str, Any] = {
        "messages": len(request.messages),
        "prompt_chars": sum(len(message.content) for message in request.messages),
        "response_format": request.response_format.name if request.response_format else None,
        "model_id": request.model_id,
        "max_output_tokens": request.max_output_tokens,
    }
    if request.tools:
        fields["tools"] = [tool.name for tool in request.tools]
        fields["tool_choice"] = request.tool_choice
    return {key: value for key, value in fields.items() if value is not None}


def _error(exc: BaseException) -> str:
    return f"{type(exc).__name__}: {exc}"[:ERROR_MAX_CHARS]


class SystemLoggingLlmGateway:
    def __init__(self, inner: LlmGateway, *, monotonic: Callable[[], float] = monotonic) -> None:
        self._inner = inner
        self._monotonic = monotonic

    async def complete(self, request: LlmRequest) -> LlmResult:
        try:
            call_fields = _call_fields(request)
            logger.info("llm_call_started", extra={**call_fields, **_request_fields(request)})
        except Exception as failure:
            logger.warning("llm_system_log_failed", extra={"error_type": type(failure).__name__})
            call_fields = {}
        started = self._monotonic()
        with log_context(**call_fields):
            try:
                return await self._inner.complete(request)
            except Exception as exc:
                logger.error(
                    "llm_call_error",
                    extra={
                        "error_type": type(exc).__name__,
                        "error": _error(exc),
                        "terminal": isinstance(exc, LlmTerminalError),
                        "latency_ms": int((self._monotonic() - started) * 1000),
                    },
                )
                raise

"""``SystemLoggingLlmGateway``: the CloudWatch system log of every LLM call (spec SL-01..07)."""

import json
import logging
from decimal import Decimal
from io import StringIO
from typing import Any

import pytest

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmMessage,
    LlmRequest,
    LlmResponseFormat,
    LlmResult,
    LlmTerminalError,
    LlmTool,
    MessageRole,
)
from app.modules.orchestration.domain.run import Usage
from app.modules.orchestration.infrastructure.llm import system_logging
from app.modules.orchestration.infrastructure.llm.system_logging import SystemLoggingLlmGateway
from app.shared.application.llm_call_context import call_context, call_detail
from app.shared.application.llm_usage import OP_GROUNDING, usage_operation, usage_scope
from app.shared.application.log_context import log_context
from app.shared.infrastructure.observability.logging import configure_logging

TENANT = "11111111-1111-1111-1111-111111111111"
USER = "22222222-2222-2222-2222-222222222222"
RUN = "0199f0aa-0000-7000-8000-000000000001"
SECRET_PROMPT = "dados confidenciais do cliente"

RESULT = LlmResult(
    deployment="gpt-5.4",
    usage=Usage(
        input_tokens=10, output_tokens=2, cached_tokens=0, cost_usd=Decimal("0"), llm_calls=1
    ),
    latency_ms=42,
    output={"ok": True},
)


class _Inner:
    """Logs from inside the call, as the adapters' ``llm_call_completed`` does."""

    def __init__(self, error: Exception | None = None) -> None:
        self.error = error

    async def complete(self, request: LlmRequest) -> LlmResult:
        logging.getLogger("adapter").info("llm_call_completed", extra={"latency_ms": 42})
        if self.error is not None:
            raise self.error
        return RESULT


def _clock() -> Any:
    ticks = iter([1.0, 1.25])
    return lambda: next(ticks)


def _request(role: LlmCallRole = LlmCallRole.PARTICIPANT, *, tools: bool = False) -> LlmRequest:
    return LlmRequest(
        call_role=role,
        messages=(
            LlmMessage(MessageRole.SYSTEM, "sys"),
            LlmMessage(MessageRole.USER, SECRET_PROMPT),
        ),
        response_format=LlmResponseFormat(name="lens", schema={"type": "object"}),
        tools=(LlmTool(name="abrir_dossie", description="d", parameters={}),) if tools else (),
        model_id="haiku",
        max_output_tokens=900,
    )


@pytest.fixture
def stream() -> Any:
    out = StringIO()
    configure_logging("INFO", stream=out)
    yield out
    configure_logging("INFO")


def _lines(stream: StringIO) -> dict[str, dict[str, Any]]:
    records = [json.loads(line) for line in stream.getvalue().splitlines() if line]
    return {record["event"]: record for record in records}


async def test_a_call_logs_start_and_enriches_the_lines_inside_it(stream: StringIO) -> None:
    gateway = SystemLoggingLlmGateway(_Inner(), monotonic=_clock())
    with (
        usage_scope(tenant_id=TENANT, correlation_id="corr-1", user_id=USER),
        call_context(run_id=RUN, user_name="Diogo"),
        call_detail("fase diagnóstico · lente CFO"),
    ):
        result = await gateway.complete(_request(tools=True))

    assert result is RESULT
    lines = _lines(stream)
    started = lines["llm_call_started"]
    assert started["level"] == "info"
    assert started["call_role"] == "participant"
    assert started["llm_operation"] == "squad_spawn"
    assert started["llm_purpose"] == (
        "Contribuição de um especialista (lente) — fase diagnóstico · lente CFO"
    )
    assert (started["tenant_id"], started["user_id"]) == (TENANT, USER)
    assert started["correlation_id"] == "corr-1"
    assert started["run_id"] == RUN
    assert started["messages"] == 2
    assert started["prompt_chars"] == len("sys") + len(SECRET_PROMPT)
    assert started["response_format"] == "lens"
    assert started["model_id"] == "haiku"
    assert started["max_output_tokens"] == 900
    assert started["tools"] == ["abrir_dossie"]
    assert started["tool_choice"] == "auto"
    # SL-02: the adapter's own line carries who and why.
    completed = lines["llm_call_completed"]
    assert completed["llm_operation"] == "squad_spawn"
    assert completed["tenant_id"] == TENANT
    assert completed["run_id"] == RUN
    # SL-04: never the content.
    assert SECRET_PROMPT not in stream.getvalue()


async def test_the_engine_run_id_wins_over_the_call_context(stream: StringIO) -> None:
    gateway = SystemLoggingLlmGateway(_Inner(), monotonic=_clock())
    with (
        log_context(run_id="engine-run"),
        usage_scope(tenant_id=TENANT, correlation_id="c"),
        call_context(run_id=RUN),
    ):
        await gateway.complete(_request())

    assert _lines(stream)["llm_call_started"]["run_id"] == "engine-run"


async def test_the_scope_operation_wins_over_the_role(stream: StringIO) -> None:
    gateway = SystemLoggingLlmGateway(_Inner(), monotonic=_clock())
    with usage_scope(tenant_id=TENANT, correlation_id="c"), usage_operation(OP_GROUNDING):
        await gateway.complete(_request(LlmCallRole.JUDGE))

    assert _lines(stream)["llm_call_started"]["llm_operation"] == OP_GROUNDING


async def test_a_call_without_scope_is_still_logged(stream: StringIO) -> None:
    """SL-07."""
    gateway = SystemLoggingLlmGateway(_Inner(), monotonic=_clock())
    await gateway.complete(_request(LlmCallRole.TRIAGE))

    started = _lines(stream)["llm_call_started"]
    assert started["llm_operation"] == "squad_triage"
    assert "tenant_id" not in started
    assert "tools" not in started


@pytest.mark.parametrize(
    ("error", "terminal"),
    [(LlmError("boom " + "x" * 600), False), (LlmTerminalError("no quota"), True)],
)
async def test_a_failure_is_logged_and_reraised_untouched(
    stream: StringIO, error: LlmError, terminal: bool
) -> None:
    """SL-03."""
    gateway = SystemLoggingLlmGateway(_Inner(error=error), monotonic=_clock())
    with usage_scope(tenant_id=TENANT, correlation_id="c"), pytest.raises(LlmError) as raised:
        await gateway.complete(_request())

    assert raised.value is error
    failed = _lines(stream)["llm_call_error"]
    assert failed["level"] == "error"
    assert failed["error_type"] == type(error).__name__
    assert failed["error"].startswith(f"{type(error).__name__}: ")
    assert len(failed["error"]) <= system_logging.ERROR_MAX_CHARS
    assert failed["terminal"] is terminal
    assert failed["latency_ms"] == 250
    assert failed["tenant_id"] == TENANT


async def test_a_logging_failure_never_fails_the_call(
    stream: StringIO, monkeypatch: pytest.MonkeyPatch
) -> None:
    """SL-06."""

    def broken(_request: LlmRequest) -> dict[str, Any]:
        raise RuntimeError("bug")

    monkeypatch.setattr(system_logging, "_call_fields", broken)
    gateway = SystemLoggingLlmGateway(_Inner(), monotonic=_clock())

    assert await gateway.complete(_request()) is RESULT
    assert _lines(stream)["llm_system_log_failed"]["error_type"] == "RuntimeError"

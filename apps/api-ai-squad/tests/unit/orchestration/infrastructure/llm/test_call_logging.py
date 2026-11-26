"""``CallLoggingLlmGateway``: one call-log entry per call, ok or error (spec RL-01..08)."""

import asyncio
import logging
from datetime import UTC, datetime
from decimal import Decimal

import pytest

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmMessage,
    LlmRequest,
    LlmResponseFormat,
    LlmResult,
    LlmTool,
    MessageRole,
    ToolCall,
)
from app.modules.orchestration.application.ports.outbound.llm_call_log import LlmCallEntry
from app.modules.orchestration.domain.run import Usage
from app.modules.orchestration.infrastructure.llm.call_logging import (
    CallLoggingLlmGateway,
    ScheduledCallRecorder,
)
from app.shared.application.llm_call_context import call_context, call_detail
from app.shared.application.llm_usage import OP_GROUNDING, usage_operation, usage_scope

TENANT = "11111111-1111-1111-1111-111111111111"
USER = "22222222-2222-2222-2222-222222222222"
RUN = "0199f0aa-0000-7000-8000-000000000001"
NOW = datetime(2026, 10, 16, 12, 0, tzinfo=UTC)

RESULT = LlmResult(
    deployment="gpt-5.4",
    usage=Usage(
        input_tokens=1000,
        output_tokens=200,
        cached_tokens=0,
        cost_usd=Decimal("0.0034"),
        llm_calls=1,
    ),
    latency_ms=42,
    output={"squads": ["a"]},
)


class _Inner:
    def __init__(self, result: LlmResult = RESULT, error: Exception | None = None) -> None:
        self.result = result
        self.error = error
        self.closed = False

    async def complete(self, request: LlmRequest) -> LlmResult:
        if self.error is not None:
            raise self.error
        return self.result

    async def aclose(self) -> None:
        self.closed = True


class _Log:
    def __init__(self, error: Exception | None = None, delay: float = 0) -> None:
        self.entries: list[LlmCallEntry] = []
        self.error = error
        self.delay = delay

    async def record(self, entry: LlmCallEntry) -> None:
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.error is not None:
            raise self.error
        self.entries.append(entry)


def _request(role: LlmCallRole = LlmCallRole.TRIAGE) -> LlmRequest:
    return LlmRequest(
        call_role=role,
        messages=(
            LlmMessage(MessageRole.SYSTEM, "sys"),
            LlmMessage(
                MessageRole.ASSISTANT,
                "",
                tool_calls=(ToolCall(id="c1", name="abrir_dossie", arguments={"id": 1}),),
            ),
            LlmMessage(MessageRole.TOOL, "dossie", tool_call_id="c1"),
        ),
        response_format=LlmResponseFormat(name="triage", schema={"type": "object"}),
        tools=(LlmTool(name="abrir_dossie", description="d", parameters={}),),
        max_output_tokens=900,
    )


def _gateway(inner: _Inner, log: _Log) -> CallLoggingLlmGateway:
    recorder = ScheduledCallRecorder(log, retry_delays=(0, 0))
    return CallLoggingLlmGateway(inner, recorder, clock=lambda: NOW)


async def test_successful_call_records_the_full_entry() -> None:
    log = _Log()
    gateway = _gateway(_Inner(), log)
    with (
        usage_scope(tenant_id=TENANT, correlation_id="corr-1", user_id=USER),
        call_context(run_id=RUN, user_name="Diogo", challenge="  Vale o\n crédito? "),
    ):
        result = await gateway.complete(_request())
    await gateway.drain()

    assert result is RESULT
    (entry,) = log.entries
    assert entry.tenant_id == TENANT
    assert entry.correlation_id == "corr-1"
    assert entry.user_id == USER
    assert entry.user_name == "Diogo"
    assert entry.run_id == RUN
    assert entry.challenge_digest is not None and len(entry.challenge_digest) == 64
    assert entry.operation == "squad_triage"
    assert entry.call_role == "triage"
    assert entry.purpose == "Sugerir squads para o desafio"
    assert entry.status == "ok"
    assert entry.error is None
    assert entry.model == "gpt-5.4"
    assert (entry.input_tokens, entry.output_tokens, entry.latency_ms) == (1000, 200, 42)
    assert entry.created_at == NOW
    assert entry.input == [
        {"role": "system", "content": "sys"},
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [{"id": "c1", "name": "abrir_dossie", "arguments": {"id": 1}}],
        },
        {"role": "tool", "content": "dossie", "tool_call_id": "c1"},
    ]
    assert entry.prompt == (
        '### system\nsys\n\n### assistant\n→ abrir_dossie({"id": 1})\n\n'
        "### tool abrir_dossie (c1)\ndossie"
    )
    assert entry.request_meta == {
        "response_format": "triage",
        "tools": ["abrir_dossie"],
        "tool_choice": "auto",
        "max_output_tokens": 900,
    }
    assert entry.output == {"json": {"squads": ["a"]}}


async def test_text_and_tool_calls_both_go_to_the_output() -> None:
    log = _Log()
    result = LlmResult(
        deployment="gpt-5.4",
        usage=RESULT.usage,
        latency_ms=5,
        text="pensando",
        tool_calls=(ToolCall(id="c2", name="abrir_dossie", arguments={}),),
    )
    gateway = _gateway(_Inner(result), log)
    with usage_scope(tenant_id=TENANT, correlation_id="c"):
        await gateway.complete(
            LlmRequest(
                call_role=LlmCallRole.PARTICIPANT, messages=(LlmMessage(MessageRole.USER, "oi"),)
            )
        )
    await gateway.drain()

    (entry,) = log.entries
    assert entry.output == {
        "tool_calls": [{"id": "c2", "name": "abrir_dossie", "arguments": {}}],
        "text": "pensando",
    }
    assert entry.request_meta == {}
    assert entry.run_id is None and entry.user_name is None and entry.challenge_digest is None


async def test_provider_error_is_recorded_and_reraised_untouched() -> None:
    log = _Log()
    error = LlmError("x" * 600)
    gateway = _gateway(_Inner(error=error), log)
    with usage_scope(tenant_id=TENANT, correlation_id="c"), pytest.raises(LlmError) as raised:
        await gateway.complete(_request())
    await gateway.drain()

    assert raised.value is error
    (entry,) = log.entries
    assert entry.status == "error"
    assert entry.error is not None
    assert entry.error.startswith("LlmError: xxx")
    assert len(entry.error) == 500
    assert entry.output is None and entry.model is None
    assert entry.input_tokens is None and entry.output_tokens is None
    assert entry.latency_ms is not None and entry.latency_ms >= 0


async def test_a_failing_log_never_breaks_the_call(caplog: pytest.LogCaptureFixture) -> None:
    gateway = _gateway(_Inner(), _Log(error=RuntimeError("db down: secret prompt")))
    with (
        caplog.at_level(logging.WARNING),
        usage_scope(tenant_id=TENANT, correlation_id="c"),
    ):
        result = await gateway.complete(_request())
        await gateway.drain()

    assert result is RESULT
    (record,) = [r for r in caplog.records if r.getMessage() == "llm_call_log_failed"]
    assert record.__dict__["error_type"] == "RuntimeError"
    assert "secret prompt" not in caplog.text


async def test_without_a_scope_the_call_is_recorded_unscoped(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """CLS-02: no ``UsageScope`` still gives a row, tied to the run of the call context."""
    log = _Log()
    gateway = _gateway(_Inner(), log)
    with caplog.at_level(logging.WARNING), call_context(run_id=RUN):
        result = await gateway.complete(_request(LlmCallRole.ORCHESTRATOR))
    await gateway.drain()

    assert result is RESULT
    (entry,) = log.entries
    assert entry.tenant_id == "unscoped"
    assert entry.correlation_id == RUN
    assert entry.run_id == RUN
    assert entry.user_id is None
    assert entry.operation == "squad_orchestration"
    assert "llm_call_log_scope_missing" in caplog.messages


async def test_without_scope_nor_run_the_correlation_is_unscoped() -> None:
    log = _Log()
    gateway = _gateway(_Inner(), log)
    await gateway.complete(_request())
    await gateway.drain()

    (entry,) = log.entries
    assert (entry.tenant_id, entry.correlation_id, entry.run_id) == ("unscoped", "unscoped", None)


class _FlakyLog(_Log):
    def __init__(self, failures: int) -> None:
        super().__init__()
        self.failures = failures

    async def record(self, entry: LlmCallEntry) -> None:
        if self.failures:
            self.failures -= 1
            raise RuntimeError("db blip")
        self.entries.append(entry)


async def test_a_failed_insert_is_retried(caplog: pytest.LogCaptureFixture) -> None:
    """CLS-03: two failures, then the third attempt lands; no ``llm_call_log_failed``."""
    log = _FlakyLog(failures=2)
    gateway = _gateway(_Inner(), log)
    with caplog.at_level(logging.WARNING), usage_scope(tenant_id=TENANT, correlation_id="c"):
        await gateway.complete(_request())
        await gateway.drain()

    assert len(log.entries) == 1
    assert "llm_call_log_failed" not in caplog.messages


async def test_purpose_carries_the_call_site_detail() -> None:
    log = _Log()
    gateway = _gateway(_Inner(), log)
    with (
        usage_scope(tenant_id=TENANT, correlation_id="c"),
        call_context(run_id=RUN),
        call_detail("fase Diagnóstico · tentativa 2"),
    ):
        await gateway.complete(_request(LlmCallRole.ORCHESTRATOR))
    await gateway.drain()

    (entry,) = log.entries
    assert entry.operation == "squad_orchestration"
    assert entry.purpose.endswith(" — fase Diagnóstico · tentativa 2")


async def test_the_scope_operation_overrides_the_role() -> None:
    log = _Log()
    gateway = _gateway(_Inner(), log)
    with usage_scope(tenant_id=TENANT, correlation_id="c"), usage_operation(OP_GROUNDING):
        await gateway.complete(_request(LlmCallRole.JUDGE))
    await gateway.drain()

    (entry,) = log.entries
    assert entry.operation == OP_GROUNDING
    assert entry.call_role == "judge"
    assert entry.purpose == "Checar se as afirmações do entregável têm base nas fontes"


async def test_the_record_is_scheduled_and_drained() -> None:
    log = _Log(delay=0.05)
    inner = _Inner()
    gateway = _gateway(inner, log)
    with usage_scope(tenant_id=TENANT, correlation_id="c"):
        await gateway.complete(_request())
        await gateway.complete(_request())

    # The call returned before the INSERT finished: the slot is not held by the log (RL-06).
    assert log.entries == []
    await gateway.aclose()
    assert len(log.entries) == 2
    assert inner.closed
    assert gateway._recorder._pending == set()

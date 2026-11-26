"""``UsageReportingLlmGateway``: one ledger event per successful call (spec LU-01..08)."""

import logging
from datetime import UTC, datetime
from decimal import Decimal

import pytest

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmMessage,
    LlmRequest,
    LlmResult,
    MessageRole,
)
from app.modules.orchestration.application.ports.outbound.usage import UsageEvent
from app.modules.orchestration.domain.run import Usage
from app.modules.orchestration.infrastructure.llm.usage_reporting import (
    OPERATION_BY_ROLE,
    UsageReportingLlmGateway,
)
from app.shared.application.llm_usage import (
    OP_GROUNDING,
    usage_operation,
    usage_scope,
)

TENANT = "11111111-1111-1111-1111-111111111111"
USER = "22222222-2222-2222-2222-222222222222"
NOW = datetime(2026, 10, 14, 12, 0, tzinfo=UTC)


class _Inner:
    def __init__(self, result: LlmResult | None = None, error: Exception | None = None) -> None:
        self.result = result or LlmResult(
            deployment="gpt-5.4",
            usage=Usage(
                input_tokens=1000,
                output_tokens=200,
                cached_tokens=400,
                cost_usd=Decimal("0.0034"),
                llm_calls=1,
            ),
            latency_ms=10,
            text="ok",
            provider_response_id="resp_1",
            reasoning_tokens=50,
        )
        self.error = error

    async def complete(self, request: LlmRequest) -> LlmResult:
        if self.error is not None:
            raise self.error
        return self.result


class _Recorder:
    def __init__(self, error: Exception | None = None) -> None:
        self.events: list[UsageEvent] = []
        self.error = error

    def publish(self, event: UsageEvent) -> None:
        if self.error is not None:
            raise self.error
        self.events.append(event)


def _request(role: LlmCallRole = LlmCallRole.PARTICIPANT) -> LlmRequest:
    return LlmRequest(call_role=role, messages=(LlmMessage(MessageRole.USER, "oi"),))


def _gateway(inner: _Inner, publisher: _Recorder) -> UsageReportingLlmGateway:
    return UsageReportingLlmGateway(inner, publisher, clock=lambda: NOW)


async def test_successful_call_publishes_the_legacy_event() -> None:
    publisher = _Recorder()
    gateway = _gateway(_Inner(), publisher)

    with usage_scope(tenant_id=TENANT, correlation_id="run-1", user_id=USER):
        result = await gateway.complete(_request())

    assert result.text == "ok"
    (event,) = publisher.events
    assert event.to_payload() == {
        "event_key": "azure:resp_1",
        "provider_response_id": "resp_1",
        "tenant_id": TENANT,
        "user_id": USER,
        "correlation_id": "run-1",
        "operation": "squad_spawn",
        "provider": "azure",
        "model": "gpt-5.4",
        "input_tokens": 1000,
        "output_tokens": 200,
        "cached_tokens": 400,
        "cache_write_tokens": None,
        "reasoning_tokens": 50,
        "total_tokens": 1200,
        "occurred_at": "2026-10-14T12:00:00+00:00",
    }


@pytest.mark.parametrize(
    ("role", "operation"),
    [
        (LlmCallRole.ORCHESTRATOR, "squad_orchestration"),
        (LlmCallRole.PARTICIPANT, "squad_spawn"),
        (LlmCallRole.SYNTHESIS, "squad_synthesis"),
        (LlmCallRole.JUDGE, "squad_quality_gate"),
        (LlmCallRole.CHAT, "squad_chat"),
        (LlmCallRole.TRIAGE, "squad_triage"),
        (LlmCallRole.AUTHORING, "squad_studio_experts"),
    ],
)
async def test_operation_comes_from_the_call_role(role: LlmCallRole, operation: str) -> None:
    publisher = _Recorder()
    with usage_scope(tenant_id=TENANT, correlation_id="run-1"):
        await _gateway(_Inner(), publisher).complete(_request(role))

    assert publisher.events[0].operation == operation


def test_every_call_role_has_an_operation() -> None:
    assert set(OPERATION_BY_ROLE) == set(LlmCallRole)


async def test_scope_operation_overrides_the_role() -> None:
    publisher = _Recorder()
    with usage_scope(tenant_id=TENANT, correlation_id="run-1"), usage_operation(OP_GROUNDING):
        await _gateway(_Inner(), publisher).complete(_request(LlmCallRole.JUDGE))

    assert publisher.events[0].operation == "squad_grounding"


async def test_response_without_provider_id_gets_a_random_key() -> None:
    inner = _Inner()
    inner.result = LlmResult(deployment="gpt-5.4", usage=Usage(llm_calls=1), latency_ms=1)
    publisher = _Recorder()
    with usage_scope(tenant_id=TENANT, correlation_id="run-1"):
        await _gateway(inner, publisher).complete(_request())

    (event,) = publisher.events
    assert event.provider_response_id is None
    assert event.event_key.startswith("azure:call:")


async def test_failed_call_publishes_nothing() -> None:
    publisher = _Recorder()
    with usage_scope(tenant_id=TENANT, correlation_id="run-1"), pytest.raises(LlmError):
        await _gateway(_Inner(error=LlmError("boom")), publisher).complete(_request())

    assert publisher.events == []


async def test_call_without_scope_is_reported_and_not_published(
    caplog: pytest.LogCaptureFixture,
) -> None:
    publisher = _Recorder()
    with caplog.at_level(logging.WARNING):
        result = await _gateway(_Inner(), publisher).complete(_request(LlmCallRole.CHAT))

    assert result.text == "ok"
    assert publisher.events == []
    assert any(record.message == "usage_scope_missing" for record in caplog.records)


async def test_a_failing_publisher_never_fails_the_call() -> None:
    with usage_scope(tenant_id=TENANT, correlation_id="run-1"):
        result = await _gateway(_Inner(), _Recorder(error=RuntimeError("x"))).complete(_request())

    assert result.text == "ok"


def test_naive_occurred_at_is_sent_as_utc() -> None:
    event = UsageEvent(
        event_key="azure:resp_1",
        provider_response_id="resp_1",
        tenant_id=TENANT,
        user_id=None,
        correlation_id="c",
        operation="squad_chat",
        provider="azure",
        model="m",
        input_tokens=1,
        output_tokens=2,
        cached_tokens=None,
        cache_write_tokens=None,
        reasoning_tokens=None,
        occurred_at=datetime(2026, 10, 14, 12, 0),
    )

    payload = event.to_payload()
    assert payload["occurred_at"] == "2026-10-14T12:00:00+00:00"
    assert payload["total_tokens"] == 3

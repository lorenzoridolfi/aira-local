"""The attachment summary over the engine's ``LlmGateway`` (``app.bootstrap.summary_bridge``)."""

import pytest

from app.bootstrap.summary_bridge import AttachmentSummaryBridge
from app.modules.dossiers.application.ports.providers import SummaryError
from app.modules.dossiers.application.summarize import SummaryPrompts
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmRequest,
    LlmResult,
    MessageRole,
)
from app.shared.application.llm_call_context import PURPOSE_BY_OPERATION
from app.shared.application.llm_usage import (
    KNOWN_OPERATIONS,
    OP_ATTACHMENT_SUMMARY,
    UsageScope,
    current_usage_scope,
)
from tests.fakes.llm import FakeLlmGateway, LocalLlmRateLimiter, text

TENANT = "11111111-1111-1111-1111-111111111111"
PROMPTS = SummaryPrompts(map_system="MAP", reduce_system="REDUCE")


def _bridge(
    llm: FakeLlmGateway, limiter: LocalLlmRateLimiter | None = None, *, window_chars: int = 100
) -> AttachmentSummaryBridge:
    return AttachmentSummaryBridge(
        llm=llm,
        limiter=limiter or LocalLlmRateLimiter(),
        prompts=PROMPTS,
        window_chars=window_chars,
        fanin=2,
        max_chars=50,
    )


def test_operation_is_known_and_has_a_purpose() -> None:
    assert OP_ATTACHMENT_SUMMARY == "squad_attachment_summary"
    assert OP_ATTACHMENT_SUMMARY in KNOWN_OPERATIONS
    assert OP_ATTACHMENT_SUMMARY in PURPOSE_BY_OPERATION


async def test_call_goes_out_with_the_tenant_and_the_summary_operation() -> None:
    llm = FakeLlmGateway()
    scopes: list[UsageScope | None] = []

    def answer(request: LlmRequest) -> LlmResult:
        scopes.append(current_usage_scope())
        return text("  resumo factual  ")

    llm.script(LlmCallRole.SYNTHESIS, answer)
    summary = await _bridge(llm).summarize(title="Edital", text="um parágrafo", tenant_id=TENANT)

    assert summary == "resumo factual"
    [request] = llm.requests
    assert request.call_role is LlmCallRole.SYNTHESIS
    assert request.response_format is None
    assert [m.role for m in request.messages] == [MessageRole.SYSTEM, MessageRole.USER]
    assert request.messages[0].content == "MAP"
    assert "um parágrafo" in request.messages[1].content
    [scope] = scopes
    assert scope is not None
    assert scope.tenant_id == TENANT
    assert scope.operation == OP_ATTACHMENT_SUMMARY
    assert scope.user_id is None
    [context] = llm.contexts
    assert context is not None
    assert context.challenge_digest is None
    assert current_usage_scope() is None


async def test_every_call_holds_a_limiter_slot() -> None:
    llm = FakeLlmGateway()
    limiter = LocalLlmRateLimiter(max_concurrency=1)
    llm.script(LlmCallRole.SYNTHESIS, text("a"), text("b"), text("ab"))
    body = "\n\n".join(["x" * 80, "y" * 80])

    summary = await _bridge(llm, limiter).summarize(title="T", text=body, tenant_id=TENANT)

    assert summary == "ab"
    assert len(llm.requests) == 3
    assert limiter.peak == 1


async def test_llm_error_becomes_the_port_error() -> None:
    llm = FakeLlmGateway()
    llm.script(LlmCallRole.SYNTHESIS, LlmError("provider down"))
    with pytest.raises(SummaryError):
        await _bridge(llm).summarize(title="T", text="texto", tenant_id=TENANT)


async def test_blank_answer_is_a_port_error() -> None:
    llm = FakeLlmGateway()
    llm.script(LlmCallRole.SYNTHESIS, text("   "))
    with pytest.raises(SummaryError):
        await _bridge(llm).summarize(title="T", text="texto", tenant_id=TENANT)

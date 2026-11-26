"""``UsageReportingLlmGateway``: one cost-ledger event per successful call (spec LU-01..08).

A decorator over the real gateway (design D-1): every call of the service — run steps, the
deliverable, the judge, the triage, the chat and the Studio — already goes through the
``LlmGateway``, so wrapping it once covers them all. Identity comes from the usage scope the
entry point opened (``app.shared.application.llm_usage``); the operation, when the scope does
not name one, from the call role (D-3). Publishing never fails the call: the result was
already paid for.
"""

import logging
from collections.abc import Callable
from datetime import UTC, datetime

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmGateway,
    LlmRequest,
    LlmResult,
)
from app.modules.orchestration.application.ports.outbound.usage import (
    UsageEvent,
    UsagePublisher,
    event_key_for,
)
from app.shared.application.llm_usage import (
    OP_CHAT,
    OP_ORCHESTRATION,
    OP_QUALITY_GATE,
    OP_SPAWN,
    OP_STUDIO_EXPERTS,
    OP_SYNTHESIS,
    OP_TRIAGE,
    current_usage_scope,
)

logger = logging.getLogger(__name__)

PROVIDER = "azure"
"""The ledger's provider name for Azure OpenAI, as ``apps/api-ai-squad-old`` wrote it."""

OPERATION_BY_ROLE: dict[LlmCallRole, str] = {
    LlmCallRole.ORCHESTRATOR: OP_ORCHESTRATION,
    LlmCallRole.PARTICIPANT: OP_SPAWN,
    LlmCallRole.SYNTHESIS: OP_SYNTHESIS,
    LlmCallRole.JUDGE: OP_QUALITY_GATE,
    LlmCallRole.CHAT: OP_CHAT,
    LlmCallRole.TRIAGE: OP_TRIAGE,
    LlmCallRole.AUTHORING: OP_STUDIO_EXPERTS,
}


def _utc_now() -> datetime:
    return datetime.now(UTC)


class UsageReportingLlmGateway:
    def __init__(
        self,
        inner: LlmGateway,
        publisher: UsagePublisher,
        *,
        provider: str = PROVIDER,
        clock: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._inner = inner
        self._publisher = publisher
        self._provider = provider
        self._clock = clock

    async def complete(self, request: LlmRequest) -> LlmResult:
        result = await self._inner.complete(request)
        # The instant of the RESPONSE, not of the POST: the queue may delay it (legacy RN-022).
        occurred_at = self._clock()
        try:
            self._report(request, result, occurred_at)
        except Exception:
            logger.warning("usage_report_failed", exc_info=True)
        return result

    def _report(self, request: LlmRequest, result: LlmResult, occurred_at: datetime) -> None:
        scope = current_usage_scope()
        if scope is None:
            logger.warning(
                "usage_scope_missing",
                extra={"call_role": request.call_role.value, "deployment": result.deployment},
            )
            return
        usage = result.usage
        self._publisher.publish(
            UsageEvent(
                event_key=event_key_for(self._provider, result.provider_response_id),
                provider_response_id=result.provider_response_id,
                tenant_id=scope.tenant_id,
                user_id=scope.user_id,
                correlation_id=scope.correlation_id,
                operation=scope.operation or OPERATION_BY_ROLE[request.call_role],
                provider=self._provider,
                model=result.deployment,
                input_tokens=usage.input_tokens,
                output_tokens=usage.output_tokens,
                cached_tokens=usage.cached_tokens,
                cache_write_tokens=None,
                reasoning_tokens=result.reasoning_tokens,
                occurred_at=occurred_at,
            )
        )

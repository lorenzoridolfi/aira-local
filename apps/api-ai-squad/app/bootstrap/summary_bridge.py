"""Adapts the orchestration's ``LlmGateway`` to the ``DocumentSummarizer`` port of ``dossiers``
(spec ``home-anexos-resumo-no-desafio``, ANX-18, ANX-41).

The modules are independent (import-linter): ``dossiers`` keeps the map-reduce as a pure
service (``application.summarize``) over a ``complete(system, user)`` callable, and only the
composition root, which sees both modules, turns that callable into a free-text call of the
engine's gateway — same adapter, retries, timeout and concurrency permit as a run step.

The summary is a background job with no user: its calls go out under the document's tenant
and ``squad_attachment_summary`` (no ``user_id``), and one ``usage_scope`` covers every call of
one document, so the ledger correlates them. The map runs in parallel; each call holds its own
rate-limiter permit, which keeps a long document from taking more than its share.
"""

import logging

from app.modules.dossiers.application.ports.providers import SummaryError
from app.modules.dossiers.application.summarize import SummaryPrompts, summarize
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmGateway,
    LlmMessage,
    LlmRateLimiter,
    LlmRequest,
    MessageRole,
)
from app.shared.application.llm_call_context import call_context
from app.shared.application.llm_usage import OP_ATTACHMENT_SUMMARY, usage_scope

logger = logging.getLogger(__name__)


class AttachmentSummaryBridge:
    """Implements ``DocumentSummarizer`` on top of the engine's :class:`LlmGateway`."""

    def __init__(
        self,
        *,
        llm: LlmGateway,
        limiter: LlmRateLimiter,
        prompts: SummaryPrompts,
        window_chars: int,
        fanin: int,
        max_chars: int,
    ) -> None:
        self._llm = llm
        self._limiter = limiter
        self._prompts = prompts
        self._window_chars = window_chars
        self._fanin = fanin
        self._max_chars = max_chars

    async def summarize(self, *, title: str, text: str, tenant_id: str) -> str:
        try:
            with (
                usage_scope(tenant_id=tenant_id, operation=OP_ATTACHMENT_SUMMARY),
                call_context(challenge=None),
            ):
                return await summarize(
                    title,
                    text,
                    complete=self._complete,
                    prompts=self._prompts,
                    window_chars=self._window_chars,
                    fanin=self._fanin,
                    max_chars=self._max_chars,
                )
        except LlmError as exc:
            # The provider error names endpoints and models: the log only (ANX-16).
            logger.warning(
                "attachment_summary_failed",
                extra={"tenant_id": tenant_id, "error": f"{type(exc).__name__}: {exc}"},
            )
            raise SummaryError("the summary call failed") from exc

    async def _complete(self, system: str, user: str) -> str:
        request = LlmRequest(
            call_role=LlmCallRole.SYNTHESIS,
            messages=(
                LlmMessage(MessageRole.SYSTEM, system),
                LlmMessage(MessageRole.USER, user),
            ),
        )
        async with self._limiter.slot():
            result = await self._llm.complete(request)
        answer = (result.text or "").strip()
        if not answer:
            raise SummaryError("the model answered an empty summary")
        return answer

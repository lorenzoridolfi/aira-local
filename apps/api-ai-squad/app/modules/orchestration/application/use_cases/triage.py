"""Triage: the narration script (TRI-01) and the squad suggestion (TSG-01..07).

The script is a domain constant (:data:`app.modules.orchestration.domain.triage.TRIAGE_SCRIPT`),
read with ``runs:read``. The suggestion spends tokens and precedes a run, so it takes
``runs:write``; it is the port of ``suggest_squads`` of ``apps/api-ai-squad/src/routes/triage.py``.

Why the suggestion's edge cases fail as they do:

- no squad of the tenant → an empty answer BEFORE spending a call (TST-02): it is the state of
  the customer's catalog, not a server failure, and the model would not change it;
- no fallback squad, ever: a provider failure or nothing valid is a 502 — a default squad here
  would come back later as a deliverable of the wrong team;
- the provider error and the deployment that answered go to the log only (they name endpoints
  and models); the client gets a fixed message and no model field.

With ``attachment_ids`` (ANX-12), the prompt carries the attachments' summaries after the
challenge, as the session's does (404 for an id that is not the tenant's, 409 for one not
``READY``), checked BEFORE any call; the call-log digest stays on the typed challenge.
"""

import logging
from collections.abc import Sequence
from uuid import UUID

from app.modules.orchestration.application.ports.outbound.knowledge import KnowledgeBase
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmGateway,
    LlmMessage,
    LlmRateLimiter,
    LlmRequest,
    LlmResponseFormat,
    MessageRole,
)
from app.modules.orchestration.application.ports.outbound.triage import TriageCandidateReader
from app.modules.orchestration.domain.challenge_context import (
    compose_context,
    prompt_challenge,
    require_ready,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.session_summary import CHALLENGE_CONTEXT_KEY, CHALLENGE_KEY
from app.modules.orchestration.domain.triage import TRIAGE_SCRIPT, TriageScript
from app.modules.orchestration.domain.triage_suggestion import (
    CHOICES_SCHEMA,
    CHOICES_SCHEMA_NAME,
    EMPTY_CHALLENGE,
    LIMIT_OUT_OF_RANGE,
    MAX_LIMIT,
    MIN_LIMIT,
    SYSTEM_PROMPT,
    SquadSuggestion,
    parse_choices,
    user_prompt,
    validate_choices,
)
from app.shared.application.llm_call_context import call_context
from app.shared.application.llm_usage import usage_scope, user_id_from_sub
from app.shared.application.principal import Principal
from app.shared.domain.errors import UpstreamError, ValidationError

from ._common import RUNS_READ, RUNS_WRITE

logger = logging.getLogger(__name__)

SUGGESTION_FAILED = "não foi possível sugerir times agora"
NOTHING_VALID = "a triagem não indicou nenhum time válido do catálogo"


class GetTriageScriptUseCase:
    async def execute(self, principal: Principal) -> TriageScript:
        principal.require_scope(RUNS_READ)
        return TRIAGE_SCRIPT


class SuggestSquadsUseCase:
    def __init__(
        self,
        *,
        candidates: TriageCandidateReader,
        llm: LlmGateway,
        limiter: LlmRateLimiter,
        knowledge: KnowledgeBase | None = None,
        context_max_chars: int,
    ) -> None:
        self._candidates = candidates
        self._llm = llm
        self._limiter = limiter
        self._knowledge = knowledge
        self._context_max_chars = context_max_chars

    async def execute(
        self,
        challenge: str,
        limit: int,
        principal: Principal,
        *,
        attachment_ids: Sequence[UUID] = (),
    ) -> tuple[SquadSuggestion, ...]:
        principal.require_scope(RUNS_WRITE)
        challenge = challenge.strip()
        if not challenge:
            raise ValidationError(EMPTY_CHALLENGE)
        if not MIN_LIMIT <= limit <= MAX_LIMIT:
            raise ValidationError(LIMIT_OUT_OF_RANGE)
        prompted = prompt_challenge(await self._prompt_input(challenge, attachment_ids, principal))

        candidates = await self._candidates.for_tenant(
            principal.tenant_id, unscoped=principal.unscoped
        )
        if not candidates:
            logger.info("triage_suggest_no_tenant_squad", extra={"tenant_id": principal.tenant_id})
            return ()

        request = LlmRequest(
            call_role=LlmCallRole.TRIAGE,
            messages=(
                LlmMessage(MessageRole.SYSTEM, SYSTEM_PROMPT),
                LlmMessage(MessageRole.USER, user_prompt(prompted, candidates, limit)),
            ),
            response_format=LlmResponseFormat(CHOICES_SCHEMA_NAME, CHOICES_SCHEMA),
        )
        try:
            # A triage is not a session: its ledger correlation is its own (legacy).
            with (
                usage_scope(tenant_id=principal.tenant_id, user_id=user_id_from_sub(principal.sub)),
                call_context(user_name=principal.name, challenge=challenge),
            ):
                async with self._limiter.slot():
                    result = await self._llm.complete(request)
        except LlmError as exc:
            logger.warning(
                "triage_suggest_failed",
                extra={"tenant_id": principal.tenant_id, "error": f"{type(exc).__name__}: {exc}"},
            )
            raise UpstreamError(SUGGESTION_FAILED) from exc
        logger.info(
            "triage_suggest_llm_call",
            extra={
                "tenant_id": principal.tenant_id,
                "deployment": result.deployment,
                "input_tokens": result.usage.input_tokens,
                "output_tokens": result.usage.output_tokens,
                "cost_usd": str(result.usage.cost_usd),
                "latency_ms": result.latency_ms,
            },
        )

        suggestions, unknown = validate_choices(parse_choices(result.output), candidates, limit)
        if unknown:
            logger.warning(
                "triage_suggest_unknown_ids_dropped",
                extra={"tenant_id": principal.tenant_id, "ids": list(unknown)},
            )
        if not suggestions:
            logger.warning(
                "triage_suggest_nothing_valid",
                extra={"tenant_id": principal.tenant_id, "deployment": result.deployment},
            )
            raise UpstreamError(NOTHING_VALID)
        return suggestions

    async def _prompt_input(
        self, challenge: str, attachment_ids: Sequence[UUID], principal: Principal
    ) -> JsonObject:
        """The challenge plus, with attachments, their composed context (as a session's input)."""
        prompt_input: JsonObject = {CHALLENGE_KEY: challenge}
        if not attachment_ids:
            return prompt_input
        if self._knowledge is None:
            raise ValidationError("attachments are not available in this deployment")
        ids = await self._knowledge.check_attachments(attachment_ids, tenant_id=principal.tenant_id)
        summaries = await self._knowledge.attachment_summaries(ids, tenant_id=principal.tenant_id)
        require_ready(summaries)
        context = compose_context(summaries, max_chars=self._context_max_chars)
        if context is not None:
            prompt_input[CHALLENGE_CONTEXT_KEY] = context
        return prompt_input

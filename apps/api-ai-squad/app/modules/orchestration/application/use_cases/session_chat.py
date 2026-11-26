"""The session chat (RT-01): port of the live legacy v1 chat.

``POST /squad/sessions/{id}/chat`` of ``apps/api-ai-squad/src/routes/sessions.py:632-681``
with ``CrewRunner.answer`` (``engine/runner.py:851``):

- 404 for a session outside the tenant, checked before the question (as the legacy);
- context = the markdown of the phases the session view shows (``load_session``: the
  ``PHASE`` artifacts of a ``graph`` run, the task outputs of a ``loop`` run), else the
  readout; history = ``role: text`` of the stored messages;
- one free-text call (``LlmCallRole.CHAT``) holding a rate-limiter slot, its text cleaned like
  every legacy provider output (``_sanitize``);
- a non-terminal provider failure answers ``_(resposta indisponível: …)_`` and, as in the
  legacy, that answer is stored like any other; a terminal one (quota, key, 401/403) is a 502
  and nothing is stored;
- the question and the answer are stored only after the answer exists.

The context comes in one of two modes (spec ``api-ai-squad-v4-chat-do-entregavel-rag``):
``rag``, the best passages of the deliverable of THIS session, searched in the tenant's corpus
(CHR-01, D-1), or ``full_context``, the legacy one above, whenever the passages cannot be had:
the run is not ``COMPLETED``, there is no corpus, the document is missing (indexed now, CHR-06),
pending or failed (ingested again, CHR-07), the search found nothing or failed (CHR-08). The
user always gets an answer; the corpus is read for ``principal.tenant_id`` only (CHR-05).

With the session in course (spec ``api-ai-squad-v4-pausar-sessao``, CTX-01..07/13, AD-12..AD-15)
the message is classified first (``chat_intent``, only when :func:`chat_moment` gives a moment:
a ``graph`` run ``QUEUED``/``RUNNING``/``PAUSED``/``REWINDING``). A ``pergunta`` is answered as
above. A ``contexto_novo`` gets no model answer: on a run not started yet (``QUEUED`` without a
step) it is accepted from phase 1 (CTX-13); otherwise it is proposed (``orch_run_context``
``PROPOSED``) and the answer carries the choice card in ``efeito.escolha_contexto`` (CTX-04),
nothing of it reaching the run before the user's choice (D-10). The classification and the
answer of one message share one ledger correlation, ``operation=OP_CHAT`` (nota 43, R6).
"""

import logging
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, replace

from app.modules.orchestration.application.engine.chat.intent import (
    CHAT_INTENT_TEXT_MAX,
    ChatClassification,
    ChatIntentClassifier,
    ChatPhase,
    PhaseState,
)
from app.modules.orchestration.application.engine.deliverable.chat import ChatPrompts
from app.modules.orchestration.application.ports.outbound.catalog import WorkflowRepository
from app.modules.orchestration.application.ports.outbound.knowledge import (
    FAILED,
    MISSING,
    PENDING,
    READY,
    KnowledgeBase,
    KnowledgePassage,
)
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmGateway,
    LlmMessage,
    LlmRateLimiter,
    LlmRequest,
    LlmTerminalError,
    MessageRole,
)
from app.modules.orchestration.application.ports.outbound.prompts import PromptRepository
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.chat import (
    CONTEXT_CARD_ANSWER,
    ChatIntent,
    ChatMessage,
    ChatReply,
    ChatRole,
    accepted_from_start_answer,
    chat_context,
    chat_history,
    chat_moment,
    chat_question,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Run, RunStatus
from app.modules.orchestration.domain.run_context import RunContext
from app.modules.orchestration.domain.session_knowledge import (
    session_knowledge_text,
    session_knowledge_title,
)
from app.modules.orchestration.domain.session_stream import (
    SessionDetail,
    StreamGrant,
    build_detail,
)
from app.modules.orchestration.domain.session_text import sanitize
from app.modules.orchestration.domain.step import RunStep
from app.shared.application.llm_call_context import call_context
from app.shared.application.llm_usage import OP_CHAT, usage_scope, user_id_from_sub
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock, IdGenerator
from app.shared.domain.errors import ConflictError, NotFoundError, UpstreamError
from app.shared.domain.ids import EntityId

from ._common import RUNS_READ, RUNS_WRITE, load_owned_session
from ._context_card import (
    CARD_EFFECT,
    PlanPhase,
    accepted_effect,
    card_effect,
    card_state,
    current_phase_index,
    plan_phases,
)
from .session_stream import SESSION_NOT_FOUND, load_session

logger = logging.getLogger(__name__)

CHAT_PROVIDER_UNAVAILABLE = "assistente indisponível agora"
MAX_STORE_ATTEMPTS = 3
"""Two answers of the same session stored at once may take the same ordinal; the loser
re-reads the last ordinal and tries again."""

MODE_RAG = "rag"
MODE_FULL_CONTEXT = "full_context"
# Why the context is what it is (``session_chat_context``, CHR-04).
REASON_HITS = "hits"
REASON_NO_KNOWLEDGE = "no_knowledge"
REASON_NOT_COMPLETED = "not_completed"
REASON_NO_HITS = "no_hits"
REASON_INDEXING = "indexing"
REASON_NOTHING_TO_INDEX = "nothing_to_index"
REASON_REINDEXING = "reindexing"
REASON_PENDING = "pending"
REASON_UNKNOWN_STATE = "unknown_state"
REASON_ERROR = "error"


@dataclass(frozen=True, slots=True)
class ChatContext:
    """Where the chat context comes from: ``rag`` (``passages``, best first) or
    ``full_context`` (the phases' markdown), and why (CHR-04)."""

    mode: str
    reason: str
    passages: tuple[KnowledgePassage, ...] = ()


def _full(reason: str) -> ChatContext:
    return ChatContext(mode=MODE_FULL_CONTEXT, reason=reason)


class AskSessionChatUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        workflows: WorkflowRepository,
        llm: LlmGateway,
        limiter: LlmRateLimiter,
        prompts: PromptRepository,
        classifier: ChatIntentClassifier,
        clock: Clock,
        ids: IdGenerator,
        knowledge: KnowledgeBase | None = None,
    ) -> None:
        self._uow_factory = uow_factory
        self._workflows = workflows
        self._llm = llm
        self._limiter = limiter
        self._prompts = ChatPrompts(prompts)
        self._classifier = classifier
        self._clock = clock
        self._ids = ids
        #: The client corpus; ``None`` (RAG off) answers in ``full_context`` always.
        self._knowledge = knowledge

    async def execute(self, run_id: EntityId, question: str, principal: Principal) -> ChatReply:
        principal.require_scope(RUNS_WRITE)
        grant = StreamGrant(run_id=run_id, tenant_id=principal.tenant_id)
        loaded = await load_session(self._uow_factory, self._workflows, grant)
        if loaded is None:
            raise NotFoundError(SESSION_NOT_FOUND)
        asked = chat_question(question)
        detail = build_detail(run=loaded.run, workflow=loaded.workflow, snapshot=loaded.snapshot)
        moment = chat_moment(loaded.run)
        steps: list[RunStep] = []
        async with self._uow_factory() as uow:
            history = await uow.chats.list_for_run(run_id)
            if moment is not None:
                steps = await uow.steps.list_for_run(run_id)
        # One ledger correlation per message: its classification and its answer (R6).
        correlation = uuid.uuid4().hex
        if moment is not None:
            phases = plan_phases(loaded.workflow)
            with (
                usage_scope(
                    tenant_id=principal.tenant_id,
                    correlation_id=correlation,
                    user_id=user_id_from_sub(principal.sub),
                    operation=OP_CHAT,
                ),
                call_context(
                    run_id=str(run_id), user_name=principal.name, challenge=detail.challenge
                ),
            ):
                classification = await self._classify(
                    run=loaded.run,
                    moment=moment,
                    challenge=detail.challenge,
                    phases=phases,
                    steps=steps,
                    history=history,
                    asked=asked,
                    principal=principal,
                )
            if classification.intent is ChatIntent.CONTEXTO_NOVO:
                reply = await self._take_context(run_id, asked, classification, phases, principal)
                if reply is not None:
                    return reply
        answer = await self._qa(
            run_id=run_id,
            run=loaded.run,
            detail=detail,
            history=history,
            asked=asked,
            principal=principal,
            correlation=correlation,
        )
        await self._store(
            run_id,
            principal,
            (
                ChatMessage(ChatRole.USER, asked),
                ChatMessage(ChatRole.ASSISTANT, answer, intent=ChatIntent.PERGUNTA),
            ),
        )
        return ChatReply(answer=answer, intent=ChatIntent.PERGUNTA, moment=moment)

    async def _classify(
        self,
        *,
        run: Run,
        moment: str,
        challenge: str,
        phases: Sequence[PlanPhase],
        steps: Sequence[RunStep],
        history: Sequence[ChatMessage],
        asked: str,
        principal: Principal,
    ) -> ChatClassification:
        """The message's destination (AD-12); a terminal provider error is the chat's 502."""
        try:
            return await self._classifier.classify(
                moment=moment,
                challenge=challenge,
                phases=_chat_phases(run, phases, steps),
                history=history,
                message=asked,
            )
        except LlmTerminalError as exc:
            logger.warning(
                "session_chat_provider_unavailable",
                extra={"tenant_id": principal.tenant_id, "error_type": type(exc).__name__},
            )
            raise UpstreamError(CHAT_PROVIDER_UNAVAILABLE) from exc

    async def _take_context(
        self,
        run_id: EntityId,
        asked: str,
        classification: ChatClassification,
        phases: Sequence[PlanPhase],
        principal: Principal,
    ) -> ChatReply | None:
        """Propose the card (CTX-04) or, on a run with no step yet, accept the context from
        phase 1 (CTX-13), with the messages, in one transaction. ``None`` when the session left
        its moment meanwhile (gate, end): the message is then answered as a question."""
        for attempt in range(1, MAX_STORE_ATTEMPTS + 1):
            try:
                async with self._uow_factory() as uow:
                    run = await load_owned_session(uow, run_id, principal)
                    moment = chat_moment(run)
                    if moment is None:
                        return None
                    now = self._clock.now()
                    context = RunContext.propose(
                        context_id=self._ids.new_id(),
                        run_id=run.id,
                        text=asked,
                        summary=classification.summary or asked[:CHAT_INTENT_TEXT_MAX],
                        suggested_phase_key=classification.phase_key,
                        reason=classification.reason,
                        phase_index_at_proposal=current_phase_index(run, len(phases)),
                        now=now,
                    )
                    effect: JsonObject
                    started = run.status is not RunStatus.QUEUED or bool(
                        await uow.steps.list_for_run(run.id)
                    )
                    if started:
                        answer = CONTEXT_CARD_ANSWER
                        effect = card_effect(context, phases)
                    else:
                        context.accept_ahead(0, by=principal.sub, now=now)
                        answer = accepted_from_start_answer(phases[0].name)
                        effect = accepted_effect(context, phases)
                        # Fences a claim in between: the loser re-reads (AD-17).
                        await uow.runs.save(run, owner=None)
                    await uow.contexts.add(context)
                    await uow.chats.append(
                        run.id,
                        (
                            ChatMessage(ChatRole.USER, asked),
                            ChatMessage(
                                ChatRole.ASSISTANT,
                                answer,
                                intent=ChatIntent.CONTEXTO_NOVO,
                                effect=effect,
                            ),
                        ),
                    )
                    await uow.commit()
            except ConflictError:
                if attempt == MAX_STORE_ATTEMPTS:
                    raise
                logger.info(
                    "session_chat_context_raced", extra={"run_id": str(run_id), "attempt": attempt}
                )
                continue
            logger.info(
                "session_chat_context",
                extra={
                    "run_id": str(run_id),
                    "context_id": str(context.id),
                    "proposed": started,
                    "suggested_phase": context.suggested_phase_key,
                },
            )
            if started:
                effect = _with_state(effect, card_state(context, len(phases)))
            return ChatReply(
                answer=answer, intent=ChatIntent.CONTEXTO_NOVO, moment=moment, effect=effect
            )
        raise AssertionError("unreachable")

    async def _qa(
        self,
        *,
        run_id: EntityId,
        run: Run,
        detail: SessionDetail,
        history: Sequence[ChatMessage],
        asked: str,
        principal: Principal,
        correlation: str,
    ) -> str:
        """The Q&A answer (CTX-02): the legacy chat, over the deliverable's passages or the
        phases' markdown."""
        context = await self._context(run, detail, asked, principal)
        logger.info(
            "session_chat_context",
            extra={
                "run_id": str(run_id),
                "tenant_id": principal.tenant_id,
                "mode": context.mode,
                "reason": context.reason,
                "passages": len(context.passages),
            },
        )
        if context.mode == MODE_RAG:
            user = self._prompts.user_rag(
                challenge=detail.challenge,
                passages=context.passages,
                question=asked,
                history=chat_history(history),
            )
        else:
            user = self._prompts.user(
                challenge=detail.challenge,
                context=chat_context(detail.phases, detail.readout),
                question=asked,
                history=chat_history(history),
            )
        return await self._answer(
            user, principal, run_id=run_id, challenge=detail.challenge, correlation=correlation
        )

    async def _context(
        self, run: Run, detail: SessionDetail, asked: str, principal: Principal
    ) -> ChatContext:
        """The context of the answer (design §6). ``run`` was loaded for the principal's tenant
        (``load_session``), so the corpus is read for ``principal.tenant_id`` and the run of the
        path, never for a value from the body or the model (CHR-05). A corpus failure only
        degrades the context: it never reaches the user (CHR-08)."""
        if self._knowledge is None:
            return _full(REASON_NO_KNOWLEDGE)
        if run.status is not RunStatus.COMPLETED:
            return _full(REASON_NOT_COMPLETED)
        try:
            return await self._from_corpus(
                self._knowledge, run, detail, asked, tenant_id=principal.tenant_id
            )
        except Exception as exc:  # never fail the answer for the corpus (CHR-08)
            logger.warning(
                "session_chat_knowledge_failed", extra={"error_type": type(exc).__name__}
            )
            return _full(REASON_ERROR)

    async def _from_corpus(
        self,
        knowledge: KnowledgeBase,
        run: Run,
        detail: SessionDetail,
        asked: str,
        *,
        tenant_id: str,
    ) -> ChatContext:
        """By the state of the session's deliverable: ``READY`` with passages is ``rag``
        (CHR-01); ``MISSING`` is indexed (CHR-06) and ``FAILED`` ingested again (CHR-07), both
        answered in ``full_context``, as ``PENDING`` and ``READY`` without hits (CHR-08)."""
        found = await knowledge.session_passages(asked, tenant_id=tenant_id, run_id=run.id)
        if found.state == READY:
            if found.passages:
                return ChatContext(mode=MODE_RAG, reason=REASON_HITS, passages=found.passages)
            return _full(REASON_NO_HITS)
        if found.state == MISSING:
            return _full(await self._index(knowledge, run, detail, tenant_id))
        if found.state == FAILED:
            await knowledge.reindex_session(tenant_id=tenant_id, run_id=run.id)
            return _full(REASON_REINDEXING)
        if found.state == PENDING:
            return _full(REASON_PENDING)
        return _full(REASON_UNKNOWN_STATE)

    @staticmethod
    async def _index(
        knowledge: KnowledgeBase, run: Run, detail: SessionDetail, tenant_id: str
    ) -> str:
        """Index a ``COMPLETED`` session that has no document yet (a session older than the
        RAG, CHR-06), through the same port and idempotency the ``finish`` uses; the reason
        to log. The text comes from the detail, which serves both engines (TD-2):

        - SPEC_DEVIATION (TD-2a, accepted): the ``finish`` indexes each phase with its approved
          gate adjustment (``ClosedPhase.text``); ``SessionPhase.text`` is the bare text of
          the ``PHASE`` artifact (the adjustment lives in the answered human request), so an
          adjustment is not indexed here. It changes neither the isolation nor the contract.
        - TD-2b: the readout adds nothing to index. A ``graph`` run reads ``html`` (the
          deliverable, indexed as ``deliverable_html``) or ``markdown`` (the synthesis
          phase's text); a ``loop`` run reads ``artefatos``, the phases in order. Both
          markdown readouts are text the phases already carry.
        """
        content = session_knowledge_text(
            squad_name=detail.squad,
            challenge=detail.challenge,
            phases=[(phase.name, phase.text) for phase in detail.phases],
            deliverable_html=detail.deliverable.html if detail.deliverable is not None else None,
        )
        if not content:
            return REASON_NOTHING_TO_INDEX
        await knowledge.index_session(
            tenant_id=tenant_id,
            run_id=run.id,
            title=session_knowledge_title(detail.squad, detail.challenge),
            content=content,
        )
        return REASON_INDEXING

    async def _answer(
        self,
        user: str,
        principal: Principal,
        *,
        run_id: EntityId,
        challenge: str,
        correlation: str,
    ) -> str:
        request = LlmRequest(
            call_role=LlmCallRole.CHAT,
            messages=(
                LlmMessage(MessageRole.SYSTEM, self._prompts.system()),
                LlmMessage(MessageRole.USER, user),
            ),
        )
        try:
            # Each message has its own ledger correlation, not the session's (legacy ``answer``),
            # shared with its classification (R6). The call log still ties the answer to its
            # session and the challenge (RL-13).
            with (
                usage_scope(
                    tenant_id=principal.tenant_id,
                    correlation_id=correlation,
                    user_id=user_id_from_sub(principal.sub),
                ),
                call_context(run_id=str(run_id), user_name=principal.name, challenge=challenge),
            ):
                async with self._limiter.slot():
                    result = await self._llm.complete(request)
        except LlmTerminalError as exc:
            logger.warning(
                "session_chat_provider_unavailable",
                extra={"tenant_id": principal.tenant_id, "error_type": type(exc).__name__},
            )
            raise UpstreamError(CHAT_PROVIDER_UNAVAILABLE) from exc
        except LlmError as exc:
            # Legacy: ``f"_(resposta indisponível: {exc})_"``, returned AND stored.
            logger.warning("session_chat_failed", extra={"error_type": type(exc).__name__})
            return self._prompts.unavailable(str(exc))
        logger.info(
            "session_chat_llm_call",
            extra={
                "tenant_id": principal.tenant_id,
                "deployment": result.deployment,
                "input_tokens": result.usage.input_tokens,
                "output_tokens": result.usage.output_tokens,
            },
        )
        return sanitize(result.text or "")

    async def _store(
        self, run_id: EntityId, principal: Principal, messages: tuple[ChatMessage, ...]
    ) -> None:
        for attempt in range(1, MAX_STORE_ATTEMPTS + 1):
            try:
                async with self._uow_factory() as uow:
                    await load_owned_session(uow, run_id, principal)
                    await uow.chats.append(run_id, messages)
                    await uow.commit()
                return
            except ConflictError:
                if attempt == MAX_STORE_ATTEMPTS:
                    raise
                logger.info(
                    "session_chat_ordinal_taken", extra={"run_id": str(run_id), "attempt": attempt}
                )


class GetSessionChatUseCase:
    def __init__(self, *, uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork]) -> None:
        self._uow_factory = uow_factory

    async def execute(self, run_id: EntityId, principal: Principal) -> list[ChatMessage]:
        """The stored messages, oldest first; a card's ``efeito.escolha_contexto`` gets the
        state of its context as it is now (AD-14, CTX-07)."""
        principal.require_scope(RUNS_READ)
        async with self._uow_factory() as uow:
            await load_owned_session(uow, run_id, principal)
            messages = await uow.chats.list_for_run(run_id)
            out: list[ChatMessage] = []
            for message in messages:
                card = (message.effect or {}).get(CARD_EFFECT)
                if message.effect is not None and isinstance(card, dict):
                    context = None
                    context_id = _uuid(card.get("id"))
                    if context_id is not None:
                        context = await uow.contexts.get_for_run(run_id, context_id)
                    total = card.get("total_fases")
                    state = card_state(context, total if isinstance(total, int) else 0)
                    out.append(replace(message, effect=_with_state(message.effect, state)))
                else:
                    out.append(message)
            return out


def _with_state(effect: JsonObject, state: JsonObject) -> JsonObject:
    """``effect`` with the card's state merged into ``escolha_contexto``."""
    card = effect.get(CARD_EFFECT)
    if not isinstance(card, dict):
        return effect
    return {**effect, CARD_EFFECT: {**card, **state}}


def _uuid(value: object) -> EntityId | None:
    if not isinstance(value, str):
        return None
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


def _chat_phases(
    run: Run, phases: Sequence[PlanPhase], steps: Sequence[RunStep]
) -> list[ChatPhase]:
    """Each plan phase as the classifier reads it: closed before the run's phase, in course
    when the run's phase has a step, pending otherwise (a pending rewind from K reopens K on)."""
    current = run.current_step_index
    if run.rewind_from_phase is not None:
        current = min(current, run.rewind_from_phase)
    started = {step.workflow_step_key for step in steps}
    lines: list[ChatPhase] = []
    for index, phase in enumerate(phases):
        if index < current:
            state = PhaseState.CLOSED
        elif index == current and phase.key in started:
            state = PhaseState.IN_COURSE
        else:
            state = PhaseState.PENDING
        lines.append(ChatPhase(key=phase.key, name=phase.name, state=state))
    return lines

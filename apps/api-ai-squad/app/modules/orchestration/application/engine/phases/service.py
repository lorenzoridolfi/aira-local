"""``SessionPhaseService``: the phase flow of the legacy v2 engine behind ``PhaseExecutionApi``
(LG-03 to LG-06, LG-10 to LG-18; design §3).

Framework-free: the LangGraph executor (T10) owns the topology and calls one method per node;
everything the legacy ``CrewRunner`` did inside a phase lives here, ported from
``apps/api-ai-squad/src/v2/engine/runner.py``:

- ``_fase_de_orquestrador`` / ``_consolida_sem_membros`` / ``_binda_synthesizer`` →
  :meth:`run_orchestrator_phase`;
- ``_uma_lente`` + ``_chama_a_lente`` + ``_chama_em_texto`` + ``complete_tools`` →
  :meth:`run_lens` (tool loop of ``SESSION_TOOL_ROUNDS`` rounds, the first one forced, then a
  final call without tools; or the pre-injected material);
- ``_texto_da_fase`` / ``_consolidate`` / ``_consolidate_record`` → :meth:`consolidate`;
- ``_run_round_robin`` / ``_uma_fala`` → :meth:`round_robin_turn` + :meth:`consolidate_debate`;
- ``_executa_fase`` (prior, briefing) → the context read from the closed ``PHASE`` artifacts.

Every model call: reload the run first (``RunStopped`` when cancelled, LG-04), check the run
limits (LG-05), take a rate-limiter slot, sanitize the output (LG-18). A provider error
degrades the lens/consolidation with the legacy text (fail-soft); a terminal one
(``LlmTerminalError``: quota, 401, 403) fails the run (LG-06).
"""

import logging
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID

from app.modules.orchestration.application.engine.context_builder import retry_messages
from app.modules.orchestration.application.engine.deliverable.service import DeliverableService
from app.modules.orchestration.application.engine.llm_calls import call_llm
from app.modules.orchestration.application.engine.phases.convene_prompts import (
    ConvenePromptBuilder,
    build_convene_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.gate_prompts import (
    GATE_QUESTION_MAX_TOKENS,
    GatePromptBuilder,
    build_gate_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.prompts import (
    DebateTurn,
    RenderedPrompt,
    SessionPromptBuilder,
    debate_rounds,
    merge_versions,
    record_artifact,
)
from app.modules.orchestration.application.engine.phases.steps import (
    Begun,
    PhaseSteps,
    StepSlot,
    StepsSettings,
    convene_slot,
    gate_question_slot,
    lens_sequence,
    phase_sequence,
    turn_sequence,
)
from app.modules.orchestration.application.engine.phases.toolbox import (
    KnowledgeSearch,
    LensToolbox,
    MaterialInventory,
    lens_citations,
)
from app.modules.orchestration.application.engine.tool_calls import recorded_tool
from app.modules.orchestration.application.ports.inbound.phase_execution import (
    ClosedPhase,
    RunStopped,
    SessionState,
    seat_key,
)
from app.modules.orchestration.application.ports.outbound.knowledge import (
    KnowledgeBase,
    SpacedPassages,
)
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmGateway,
    LlmMessage,
    LlmRateLimiter,
    LlmRequest,
    LlmResponseFormat,
    LlmResult,
    LlmTerminalError,
    LlmTool,
    MessageRole,
    ToolCall,
)
from app.modules.orchestration.application.ports.outbound.llm_call_log import CallRecorder
from app.modules.orchestration.application.ports.outbound.messaging import RunEventPublisher
from app.modules.orchestration.application.ports.outbound.session_catalog import (
    SessionCatalog,
    SessionMaterial,
)
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.challenge_context import prompt_challenge
from app.modules.orchestration.domain.convocation import (
    CONVENE_SCHEMA,
    CONVENE_SCHEMA_NAME,
    REASON_ATTEMPTS_EXHAUSTED,
    REASON_DISABLED,
    REASON_INVALID_OUTPUT,
    REASON_LEGACY_RUN,
    REASON_LLM_ERROR,
    Candidate,
    CandidateMethod,
    Convocation,
    ConvocationError,
    validate_convocation,
)
from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.gate_question import (
    GATE_QUESTION_SCHEMA,
    GATE_QUESTION_SCHEMA_NAME,
    GateQuestion,
    GateQuestionError,
    parse_gate_question,
    stored_gate_question,
)
from app.modules.orchestration.domain.human import gate_question
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.run import Run, RunStatus, Usage
from app.modules.orchestration.domain.run_context import context_block
from app.modules.orchestration.domain.session_knowledge import (
    session_knowledge_text,
    session_knowledge_title,
)
from app.modules.orchestration.domain.session_plan import (
    PRIMITIVE_FRAME_CHALLENGE,
    PRIMITIVE_SYNTHESIS,
    ConsolidateMode,
    PhaseSpec,
    Seat,
    SessionPlan,
)
from app.modules.orchestration.domain.session_summary import ATTACHMENTS_KEY, CHALLENGE_KEY
from app.modules.orchestration.domain.session_text import (
    DEFAULT_PRIOR_DIRECT_MAX_CHARS,
    DEFAULT_PRIOR_DIRECT_SYNTHESIS,
    DEFAULT_PRIOR_SUMMARY_MAX_CHARS,
    LensContribution,
    compile_record,
    compose_prior,
    direct_for,
    prior_blocks_for,
    sanitize,
)
from app.modules.orchestration.domain.step import RunStep, StepKind, StepStatus
from app.shared.application.llm_call_context import call_detail
from app.shared.application.llm_usage import OP_ROUND_ROBIN, usage_operation
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock, IdGenerator
from app.shared.domain.errors import ValidationError
from app.shared.domain.ids import EntityId

logger = logging.getLogger(__name__)

# Legacy fail-soft texts (``runner._chama_a_lente`` / ``_uma_fala`` and ``_orch_call``), verbatim.
LENS_UNAVAILABLE = "_(contribuição indisponível: {error})_"
CONSOLIDATION_UNAVAILABLE = "_(consolidação indisponível: {error})_"
# What goes in ``{error}`` when a step left RUNNING exhausted its attempts (no exception text).
ATTEMPTS_EXHAUSTED = "tentativas esgotadas"
# What the gate question prompt calls the pause of a phase without a ``gate`` label.
GATE_QUESTION_MARK = "validacao"

WORKFLOW_UNAVAILABLE = "workflow_unavailable"
LLM_PROVIDER_UNAVAILABLE = "llm_provider_unavailable"

# Legacy defaults (``v2/config.py``).
DEFAULT_LLM_MAX_TOKENS = 3500
DEFAULT_SPAWN_TOKEN_HEADROOM = 1.4
DEFAULT_TOOL_ROUNDS = 4


@dataclass(frozen=True, slots=True)
class PhaseServiceSettings:
    """Tunables of the phase service (design §8; wired from the settings by T11).

    The lens word cap is ``SessionPromptConfig.spawn_word_cap`` of the prompt builder, so the
    prompt rule and the hard token ceiling never disagree.
    """

    max_step_attempts: int = 3
    event_stream_ttl: timedelta = timedelta(hours=24)
    llm_max_tokens: int = DEFAULT_LLM_MAX_TOKENS
    spawn_token_headroom: float = DEFAULT_SPAWN_TOKEN_HEADROOM
    spawn_tools: bool = True
    tool_rounds: int = DEFAULT_TOOL_ROUNDS
    force_first_tool: bool = True
    prior_direct_max_chars: int = DEFAULT_PRIOR_DIRECT_MAX_CHARS
    prior_summary_max_chars: int = DEFAULT_PRIOR_SUMMARY_MAX_CHARS
    prior_direct_synthesis: int = DEFAULT_PRIOR_DIRECT_SYNTHESIS
    orchestrator_max_output_tokens: int | None = None
    """``None`` = the gateway default, as the legacy ``_orch_call`` (no ``max_tokens``)."""
    convene: bool = False
    """Phase convocation (CONV-*). Off here so the service's own tests keep the legacy flow;
    the composition turns it on from ``SESSION_CONVENE`` (default ``true``)."""
    convene_max_attempts: int = 3
    knowledge_searches_per_lens: int = 0
    """``buscar_conhecimento`` calls per lens (RAG-05); 0 = the tool is not offered. Off here
    so the service's own tests keep the legacy prompts; the composition sets it."""
    knowledge_top_k: int = 6
    """Passages one knowledge search returns."""
    gate_question: bool = False
    """The question a phase that pauses asks the user, with 2 to 4 options. Off here (one model
    call less to script); the composition turns it on from ``SESSION_GATE_QUESTION`` (default
    ``true``)."""

    def __post_init__(self) -> None:
        if self.max_step_attempts < 1:
            raise ValidationError("max_step_attempts must be >= 1")
        if self.llm_max_tokens <= 0 or self.spawn_token_headroom <= 0:
            raise ValidationError("llm_max_tokens and spawn_token_headroom must be > 0")
        if self.tool_rounds < 1:
            raise ValidationError("tool_rounds must be >= 1")
        if self.prior_direct_max_chars <= 0 or self.prior_summary_max_chars <= 0:
            raise ValidationError("prior caps must be > 0")
        if self.prior_direct_synthesis < 1:
            raise ValidationError("prior_direct_synthesis must be >= 1")
        if self.convene_max_attempts < 1:
            raise ValidationError("convene_max_attempts must be >= 1")


def spawn_max_tokens(word_cap: int, *, llm_max_tokens: int, headroom: float) -> int | None:
    """Hard output ceiling of a lens (legacy ``_spawn_max_tokens``): ``None`` without a cap."""
    if word_cap <= 0:
        return None
    return min(llm_max_tokens, int(word_cap * 3 * headroom))


@dataclass(frozen=True, slots=True)
class _Context:
    """What a phase call reads from the run: the plan, the challenge and the closed phases."""

    run: Run
    plan: SessionPlan
    challenge: str
    closed: tuple[ClosedPhase, ...]
    steps: tuple[RunStep, ...] = ()

    @property
    def briefing(self) -> str:
        return self.closed[0].text if self.closed else ""

    def closed_content(self, phase: PhaseSpec) -> PhaseArtifactContent | None:
        """The stored artifact of ``phase`` when it is already closed (a replayed node)."""
        for closed in self.closed:
            if closed.key == phase.key:
                return closed.content
        return None

    def phase_index(self, phase: PhaseSpec) -> int:
        for index, candidate in enumerate(self.plan.phases):
            if candidate.key == phase.key:
                return index
        raise ValidationError(f"phase {phase.key} is not in the session plan")


@dataclass(frozen=True, slots=True)
class _Call:
    """One model call of a unit (lens, turn, orchestrator) and how to account it."""

    role: LlmCallRole
    system: RenderedPrompt
    user: RenderedPrompt
    max_output_tokens: int | None = None

    @property
    def prompt_version(self) -> str:
        return merge_versions(self.system, self.user)

    def messages(self) -> tuple[LlmMessage, ...]:
        return (
            LlmMessage(role=MessageRole.SYSTEM, content=self.system.text),
            LlmMessage(role=MessageRole.USER, content=self.user.text),
        )


@dataclass(frozen=True, slots=True)
class _Unit:
    """The step a model call is accounted on."""

    run_id: EntityId
    owner: str
    slot: StepSlot


@dataclass(frozen=True, slots=True)
class _Answer:
    text: str
    ok: bool
    usage: Usage


class SessionPhaseService:
    """Implements ``PhaseExecutionApi`` over the orchestration ports."""

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        catalog: SessionCatalog,
        material: SessionMaterial,
        llm: LlmGateway,
        rate_limiter: LlmRateLimiter,
        prompts: SessionPromptBuilder,
        events: RunEventPublisher,
        clock: Clock,
        ids: IdGenerator,
        settings: PhaseServiceSettings,
        deliverable: DeliverableService | None = None,
        convene_prompts: ConvenePromptBuilder | None = None,
        knowledge: KnowledgeBase | None = None,
        gate_prompts: GatePromptBuilder | None = None,
        call_recorder: CallRecorder | None = None,
    ) -> None:
        self._knowledge = knowledge
        # Each tool run of a lens becomes a call-log row (spec CLT-01).
        self._call_recorder = call_recorder
        self._clock = clock
        self._convene_prompts = convene_prompts or build_convene_prompt_builder(prompts)
        self._gate_prompts = gate_prompts or build_gate_prompt_builder(prompts)
        self._catalog = catalog
        self._deliverable = deliverable
        self._material = material
        self._llm = llm
        self._limiter = rate_limiter
        self._prompts = prompts
        self._settings = settings
        self._steps = PhaseSteps(
            uow_factory=uow_factory,
            events=events,
            clock=clock,
            ids=ids,
            settings=StepsSettings(
                max_step_attempts=settings.max_step_attempts,
                event_stream_ttl=settings.event_stream_ttl,
            ),
        )

    # ── state ────────────────────────────────────────────────────────────────

    async def resume_state(self, run_id: EntityId, *, owner: str) -> SessionState:
        # AD-19: a pending rewind is applied first, under this worker's lease, so the history
        # below already lacks the phases to redo (and ``current_step_index`` is back at K).
        plan = await self._plan(await self._steps.running_run(run_id), owner)
        await self._steps.apply_rewind(run_id, owner=owner, phase_keys=[p.key for p in plan.phases])
        run, steps, contents, adjustments = await self._steps.history(run_id)
        if run is None or run.status is not RunStatus.RUNNING:
            raise RunStopped(run.status if run else None, "run_not_running")
        if not steps:
            await self._steps.publish_started(run_id, {"workflow_key": run.workflow_key})
        closed = self._closed(plan, steps, contents, adjustments)
        current = plan.phase_at(run.current_step_index)
        lenses: dict[str, LensContribution] = {}
        turns: dict[tuple[int, str], DebateTurn] = {}
        if current is not None:
            for step in steps:
                if step.workflow_step_key != current.key or step.status is not StepStatus.SUCCEEDED:
                    continue
                content = contents.get(step.id)
                if content is None:
                    continue
                if step.kind is StepKind.LENS:
                    key = str(content.get("seat_key", ""))
                    lenses[key] = _lens_from(content)
                elif step.kind is StepKind.TURN:
                    index = content.get("round_index")
                    if isinstance(index, int):
                        turns[(index, str(content.get("seat_key", "")))] = _turn_from(content)
        return SessionState(
            run_id=run_id,
            status=run.status,
            current_step_index=run.current_step_index,
            plan=plan,
            challenge=_challenge(run),
            closed_phases=closed,
            briefing=closed[0].text if closed else "",
            lenses_done=lenses,
            turns_done=turns,
            tenant_id=run.tenant_id,
            created_by=run.created_by,
            created_by_name=run.created_by_name,
        )

    # ── orchestrator phases (LG-11, LG-15, LG-17) ────────────────────────────

    async def run_orchestrator_phase(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec
    ) -> PhaseArtifactContent:
        ctx = await self._context(run_id, owner)
        closed = ctx.closed_content(phase)
        if closed is not None:
            return closed
        if phase.primitive == PRIMITIVE_FRAME_CHALLENGE:

            def build(added: str) -> RenderedPrompt:
                return self._prompts.frame_challenge(
                    phase=phase, challenge=ctx.challenge, added_context=added
                )

        elif phase.primitive == PRIMITIVE_SYNTHESIS:

            def build(added: str) -> RenderedPrompt:
                return self._prompts.synthesis(
                    phase=phase, prior=self._prior(ctx, phase), added_context=added
                )

        elif phase.has_members:
            raise ValidationError(f"phase {phase.key} has members: it is a lens phase")
        elif ctx.plan.synthesizer is not None and phase.wants_synthesizer:
            # Legacy ``_binda_synthesizer``: when the phase lists ``synthesizer`` in its
            # participants, the squad synthesizer runs as the one lens of the phase.
            seat = ctx.plan.synthesizer
            contribution = await self.run_lens(run_id, owner=owner, phase=phase, seat=seat)
            return await self.consolidate(
                run_id, owner=owner, phase=phase, contributions=(contribution,)
            )
        else:

            def build(added: str) -> RenderedPrompt:
                return self._prompts.phase_without_members(
                    phase=phase, prior=self._prior(ctx, phase), added_context=added
                )

        answer = await self._phase_call(ctx, owner, phase, build)
        return PhaseArtifactContent(
            text=answer.text,
            primitive=phase.primitive,
            contributors=(ctx.plan.orchestrator_title,),
            phase_ok=answer.ok,
        )

    # ── convocation (CONV-01..17) ────────────────────────────────────────────

    async def convene(self, run_id: EntityId, *, owner: str, phase: PhaseSpec) -> Convocation:
        """Which seats of ``phase`` work on it, and with which methods (vault "Convocar").

        One structured orchestrator call, validated by the domain, retried with the error up
        to ``convene_max_attempts`` calls; then the fallback (every seat, whole repertoire).
        Stored as the phase's ``ORCHESTRATION`` step, so a resume reads it back. Feature off,
        or a run whose phase already has lenses from before the feature: every seat, no step.
        """
        ctx = await self._context(run_id, owner)
        candidates = _candidates(phase)
        if not self._settings.convene or not candidates:
            return Convocation.everyone(candidates, REASON_DISABLED)
        slot = convene_slot(ctx.phase_index(phase), phase.key)
        key = slot.idempotency_key(run_id)
        if not any(s.idempotency_key == key for s in ctx.steps) and _has_lenses(ctx, phase):
            return Convocation.everyone(candidates, REASON_LEGACY_RUN)
        begun = await self._steps.begin(run_id, owner=owner, slot=slot)
        if begun.cached is not None:
            return Convocation.from_json(begun.cached)
        if begun.exhausted or begun.step.is_finished:
            convocation = Convocation.everyone(candidates, REASON_ATTEMPTS_EXHAUSTED)
            await self._finish_convocation(run_id, owner, phase, slot, convocation)
            return convocation
        system = self._convene_prompts.system(ctx.plan)
        user = self._convene_prompts.user(
            challenge=ctx.challenge,
            phase=phase,
            candidates=candidates,
            prior=self._prior(ctx, phase),
            added_context=await self._added_context(run_id, ctx.phase_index(phase)),
        )
        convocation, spent = await self._ask_convocation(
            _Unit(run_id, owner, slot), candidates, system, user
        )
        await self._finish_convocation(
            run_id,
            owner,
            phase,
            slot,
            convocation,
            usage=spent,
            prompt_version=merge_versions(system, user),
        )
        return convocation

    async def _ask_convocation(
        self,
        unit: _Unit,
        candidates: Sequence[Candidate],
        system: RenderedPrompt,
        user: RenderedPrompt,
    ) -> tuple[Convocation, Usage]:
        """The model calls of one convocation; a terminal provider error fails the run (A4)."""
        always = frozenset({candidates[0].key}) if len(candidates) == 1 else frozenset()
        messages: tuple[LlmMessage, ...] = (
            LlmMessage(role=MessageRole.SYSTEM, content=system.text),
            LlmMessage(role=MessageRole.USER, content=user.text),
        )
        spent = Usage.zero()
        discards: list[str] = []
        for attempt in range(1, self._settings.convene_max_attempts + 1):
            await self._steps.guard(unit.run_id, owner=unit.owner, slot=unit.slot, in_flight=spent)
            request = LlmRequest(
                call_role=LlmCallRole.ORCHESTRATOR,
                messages=messages,
                response_format=LlmResponseFormat(CONVENE_SCHEMA_NAME, CONVENE_SCHEMA),
                max_output_tokens=self._settings.orchestrator_max_output_tokens,
            )
            try:
                with call_detail(f"fase {unit.slot.phase_key} · convocação · tentativa {attempt}"):
                    result = await call_llm(self._llm, self._limiter, request)
            except LlmTerminalError as exc:
                await self._steps.fail_run(
                    unit.run_id,
                    owner=unit.owner,
                    reason=LLM_PROVIDER_UNAVAILABLE,
                    message=f"provider unavailable in phase {unit.slot.phase_key}: {exc}",
                )
                raise RunStopped(RunStatus.FAILED, LLM_PROVIDER_UNAVAILABLE) from exc
            except LlmError as exc:
                logger.warning("phase_convene_failed", extra={"error_type": type(exc).__name__})
                return Convocation.everyone(candidates, REASON_LLM_ERROR), spent
            spent = spent + result.usage
            try:
                return validate_convocation(result.output, candidates, always=always), spent
            except ConvocationError as exc:
                discards.append(str(exc))
                messages = (*messages, *retry_messages(result.output, str(exc)))
        return Convocation.everyone(candidates, REASON_INVALID_OUTPUT, discards=discards), spent

    async def _finish_convocation(
        self,
        run_id: EntityId,
        owner: str,
        phase: PhaseSpec,
        slot: StepSlot,
        convocation: Convocation,
        *,
        usage: Usage | None = None,
        prompt_version: str | None = None,
    ) -> None:
        done = await self._steps.succeed(
            run_id,
            owner=owner,
            slot=slot,
            content=convocation.to_json(),
            summary=convocation.summary(),
            usage=usage or Usage.zero(),
            prompt_version=prompt_version,
        )
        if done:
            await self._steps.publish_decision(
                run_id, {"phase_key": phase.key, **convocation.public_json()}
            )

    # ── lenses (LG-12, LG-13) ────────────────────────────────────────────────

    async def run_lens(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec, seat: Seat
    ) -> LensContribution:
        ctx = await self._context(run_id, owner)
        slot = StepSlot(
            kind=StepKind.LENS,
            phase_key=phase.key,
            sequence=lens_sequence(ctx.phase_index(phase), self._member_index(ctx, phase, seat)),
            key_parts=(seat.role_id, seat.expert_key),
            participant_key=seat.expert_key,
            participant_version=seat.version,
        )
        unit = _Unit(run_id, owner, slot)
        begun = await self._steps.begin(run_id, owner=owner, slot=slot)
        if begun.cached is not None:
            return _lens_from(begun.cached)
        if begun.exhausted or begun.step.is_finished:
            text = LENS_UNAVAILABLE.format(error=ATTEMPTS_EXHAUSTED)
            contribution = LensContribution(seat.name, seat.role_id, text, ok=False)
            await self._finish_lens(
                unit, seat, contribution, usage=Usage.zero(), prompt_version=None
            )
            return contribution

        tenant, run_id = ctx.run.tenant_id, ctx.run.id

        async def open_slice(ref: str) -> str | None:
            return await self._material.open_slice(ref, tenant_id=tenant, run_id=run_id)

        async def open_method(slug: str) -> str | None:
            return await self._material.open_method(slug, tenant_id=tenant, run_id=run_id)

        toolbox: LensToolbox | None = None
        inventory: MaterialInventory
        if self._settings.spawn_tools:
            tools = self._prompts.lens_tools(
                seat,
                open_slice=open_slice,
                open_method=open_method,
                methods_limit=phase.inject_methods,
                search_knowledge=self._knowledge_search(ctx),
                knowledge_searches=self._settings.knowledge_searches_per_lens,
            )
            toolbox, material = tools.toolbox, tools.material
        if toolbox is None:
            preinjected = await self._prompts.preinjected_material(
                seat,
                open_slice=open_slice,
                open_method=open_method,
                methods_limit=phase.inject_methods,
            )
            material, inventory = preinjected.material, preinjected.inventory
        else:
            # Filled by the tool dispatch during the call below (what the lens opened).
            inventory = toolbox.inventory
        call = _Call(
            role=LlmCallRole.PARTICIPANT,
            system=self._prompts.lens_system(ctx.plan, seat),
            user=self._prompts.lens_user(
                challenge=ctx.challenge,
                phase=phase,
                seat=seat,
                prior=self._prior(ctx, phase),
                material=material,
                added_context=await self._added_context(run_id, ctx.phase_index(phase)),
            ),
            max_output_tokens=self._lens_max_tokens(),
        )
        answer = await self._answer(unit, call, toolbox, LENS_UNAVAILABLE)
        contribution = LensContribution(
            seat.name,
            seat.role_id,
            answer.text,
            ok=answer.ok,
            methods=tuple(inventory.opened_methods),
        )
        await self._finish_lens(
            unit,
            seat,
            contribution,
            usage=answer.usage,
            prompt_version=call.prompt_version,
            citations=lens_citations(inventory),
        )
        return contribution

    def _knowledge_search(self, ctx: _Context) -> KnowledgeSearch | None:
        """The lens search of the client corpus (RAG-05): the RUN's tenant, its own
        attachments and the shared dossiers its squad uses, as two separate spaces (D-11).
        Nothing of it comes from the model, which only writes the query."""
        knowledge = self._knowledge
        if knowledge is None or self._settings.knowledge_searches_per_lens <= 0:
            return None
        tenant_id = ctx.run.tenant_id
        shared = squad_dossier_slugs(ctx.plan)
        attachments = session_attachments(ctx.run)
        top_k = self._settings.knowledge_top_k

        async def search(query: str) -> SpacedPassages:
            return await knowledge.search(
                query,
                tenant_id=tenant_id,
                session_attachment_ids=attachments,
                shared_dossier_slugs=shared,
                top_k=top_k,
            )

        return search

    async def _stored_convocation(self, ctx: _Context, phase: PhaseSpec) -> Convocation | None:
        """The convocation stored for ``phase``, or ``None`` (none, or unreadable)."""
        slot = convene_slot(ctx.phase_index(phase), phase.key)
        key = slot.idempotency_key(ctx.run.id)
        if not any(s.idempotency_key == key for s in ctx.steps):
            return None
        _, content = await self._steps.find(ctx.run.id, slot)
        if content is None:
            return None
        try:
            return Convocation.from_json(content)
        except ValidationError:
            logger.warning("phase_convocation_unreadable", extra={"phase_key": phase.key})
            return None

    async def _finish_lens(
        self,
        unit: _Unit,
        seat: Seat,
        contribution: LensContribution,
        *,
        usage: Usage,
        prompt_version: str | None,
        citations: tuple[str, ...] = (),
    ) -> None:
        content: JsonObject = {
            "text": contribution.text,
            "ok": contribution.ok,
            "agent_name": contribution.agent_name,
            "role": contribution.role,
            "seat_key": seat_key(seat),
            "methods": list(contribution.methods),
        }
        await self._steps.succeed(
            unit.run_id,
            owner=unit.owner,
            slot=unit.slot,
            content=content,
            summary=contribution.text,
            usage=usage,
            prompt_version=prompt_version,
            citations=citations,
        )

    # ── consolidation (LG-14) ────────────────────────────────────────────────

    async def consolidate(
        self,
        run_id: EntityId,
        *,
        owner: str,
        phase: PhaseSpec,
        contributions: Sequence[LensContribution],
    ) -> PhaseArtifactContent:
        ctx = await self._context(run_id, owner)
        closed = ctx.closed_content(phase)
        if closed is not None:
            return closed
        contributors = _distinct([c.agent_name for c in contributions])
        ok_count = sum(1 for c in contributions if c.ok)
        if phase.consolidate is ConsolidateMode.NONE:
            text, phase_ok = compile_record(contributions), all(c.ok for c in contributions)
        else:

            def build(added: str) -> RenderedPrompt:
                return self._prompts.consolidate(
                    phase=phase,
                    contributions=contributions,
                    challenge=ctx.challenge,
                    briefing=ctx.briefing,
                    added_context=added,
                )

            answer = await self._phase_call(ctx, owner, phase, build)
            text, phase_ok = answer.text, answer.ok
            if phase.consolidate is ConsolidateMode.RECORD:
                text = record_artifact(answer.text, contributions)
        return PhaseArtifactContent(
            text=text,
            primitive=phase.primitive,
            contributors=contributors,
            contributors_ok=ok_count,
            contributors_total=len(contributions),
            phase_ok=phase_ok,
            used_methods=_used_by_name(contributions),
        )

    # ── round-robin (LG-16) ──────────────────────────────────────────────────

    async def round_robin_turn(
        self,
        run_id: EntityId,
        *,
        owner: str,
        phase: PhaseSpec,
        round_index: int,
        seat: Seat,
        transcript: Sequence[DebateTurn],
    ) -> DebateTurn:
        # A PARTICIPANT call, but its own ledger operation (legacy ``OP_ROUND_ROBIN``).
        with usage_operation(OP_ROUND_ROBIN):
            return await self._round_robin_turn(
                run_id,
                owner=owner,
                phase=phase,
                round_index=round_index,
                seat=seat,
                transcript=transcript,
            )

    async def _round_robin_turn(
        self,
        run_id: EntityId,
        *,
        owner: str,
        phase: PhaseSpec,
        round_index: int,
        seat: Seat,
        transcript: Sequence[DebateTurn],
    ) -> DebateTurn:
        ctx = await self._context(run_id, owner)
        rounds = debate_rounds(phase)
        if not 0 <= round_index < len(rounds):
            raise ValidationError(f"phase {phase.key} has no round {round_index}")
        member = self._member_index(ctx, phase, seat)
        slot = StepSlot(
            kind=StepKind.TURN,
            phase_key=phase.key,
            sequence=turn_sequence(
                ctx.phase_index(phase), round_index * len(phase.members) + member
            ),
            key_parts=(round_index, seat.role_id, seat.expert_key),
            participant_key=seat.expert_key,
            participant_version=seat.version,
        )
        round_name = rounds[round_index]
        unit = _Unit(run_id, owner, slot)
        begun = await self._steps.begin(run_id, owner=owner, slot=slot)
        if begun.cached is not None:
            return _turn_from(begun.cached)
        if begun.exhausted or begun.step.is_finished:
            turn = DebateTurn(
                round_name,
                seat.name,
                seat.role_id,
                LENS_UNAVAILABLE.format(error=ATTEMPTS_EXHAUSTED),
            )
            await self._finish_turn(
                unit, seat, turn, round_index=round_index, ok=False, usage=Usage.zero()
            )
            return turn
        call = _Call(
            role=LlmCallRole.PARTICIPANT,
            system=self._prompts.lens_system(ctx.plan, seat),
            user=self._prompts.round_robin_turn(
                challenge=ctx.challenge,
                phase=phase,
                seat=seat,
                round_name=round_name,
                prior=self._prior(ctx, phase),
                previous_turns=transcript,
                added_context=await self._added_context(run_id, ctx.phase_index(phase)),
            ),
            max_output_tokens=self._lens_max_tokens(),
        )
        answer = await self._answer(unit, call, None, LENS_UNAVAILABLE)
        turn = DebateTurn(round_name, seat.name, seat.role_id, answer.text)
        await self._finish_turn(
            unit,
            seat,
            turn,
            round_index=round_index,
            ok=answer.ok,
            usage=answer.usage,
            prompt_version=call.prompt_version,
        )
        return turn

    async def _finish_turn(
        self,
        unit: _Unit,
        seat: Seat,
        turn: DebateTurn,
        *,
        round_index: int,
        ok: bool,
        usage: Usage,
        prompt_version: str | None = None,
    ) -> None:
        content: JsonObject = {
            "text": turn.text,
            "ok": ok,
            "agent_name": turn.agent_name,
            "role": turn.role,
            "round": turn.round,
            "round_index": round_index,
            "seat_key": seat_key(seat),
        }
        await self._steps.succeed(
            unit.run_id,
            owner=unit.owner,
            slot=unit.slot,
            content=content,
            summary=turn.text,
            usage=usage,
            prompt_version=prompt_version,
        )

    async def consolidate_debate(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec, turns: Sequence[DebateTurn]
    ) -> PhaseArtifactContent:
        ctx = await self._context(run_id, owner)
        closed = ctx.closed_content(phase)
        if closed is not None:
            return closed

        def build(added: str) -> RenderedPrompt:
            return self._prompts.round_robin_consolidate(
                phase=phase, turns=turns, added_context=added
            )

        answer = await self._phase_call(ctx, owner, phase, build)
        # Legacy ``_run_round_robin``: contributors in speaking order, no ok/total counts.
        return PhaseArtifactContent(
            text=answer.text,
            primitive=phase.primitive,
            contributors=_distinct([t.agent_name for t in turns]),
            phase_ok=answer.ok,
        )

    # ── closing ──────────────────────────────────────────────────────────────

    async def close_phase(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec, content: PhaseArtifactContent
    ) -> bool:
        ctx = await self._context(run_id, owner)
        index = ctx.phase_index(phase)
        # HITL-02: pause after a phase the Studio marked — the last one too (22/10, HITL-03
        # revised): the author marked it, and the deliverable is built from what the user
        # approves. Past the last phase the run waits at ``index == len(phases)``; the approval
        # requeues it and the route goes straight to ``deliverable`` → ``finish``.
        pauses = phase.pauses
        question: GateQuestion | None = None
        if pauses and self._settings.gate_question and ctx.closed_content(phase) is None:
            question = await self._gate_question(ctx, owner, phase, content)
        closed = await self._steps.succeed(
            run_id,
            owner=owner,
            slot=self._phase_slot(index, phase),
            content=content.to_json(),
            summary=content.text,
            usage=Usage.zero(),
            prompt_version=None,
            advance_total=_advance_total(ctx.plan),
            expected_index=index,
            pause_question=_pause_text(phase, question) if pauses else None,
        )
        return closed and pauses

    async def _gate_question(
        self, ctx: _Context, owner: str, phase: PhaseSpec, content: PhaseArtifactContent
    ) -> GateQuestion | None:
        """The question the gate of ``phase`` asks the user, stored as the phase's
        ``ORCHESTRATION`` step in the slot before its ``PHASE`` step, so a resume reads it back
        without a new call. Anything wrong (provider error, an answer out of the contract,
        attempts exhausted) stores ``None``: the gate pauses without a question, the session
        never fails for it. A terminal provider error fails the run (LG-06)."""
        run_id = ctx.run.id
        slot = gate_question_slot(ctx.phase_index(phase), phase.key)
        begun = await self._steps.begin(run_id, owner=owner, slot=slot)
        if begun.cached is not None:
            return stored_gate_question(begun.cached)
        unit = _Unit(run_id, owner, slot)
        if begun.exhausted or begun.step.is_finished:
            await self._finish_question(unit, None, REASON_ATTEMPTS_EXHAUSTED)
            return None
        system = self._gate_prompts.system(ctx.plan)
        user = self._gate_prompts.user(
            challenge=ctx.challenge,
            phase=phase,
            kind=phase.gate or GATE_QUESTION_MARK,
            artifact=content.text,
        )
        question, reason, spent = await self._ask_gate_question(unit, system, user)
        await self._finish_question(
            unit, question, reason, usage=spent, prompt_version=merge_versions(system, user)
        )
        return question

    async def _ask_gate_question(
        self, unit: _Unit, system: RenderedPrompt, user: RenderedPrompt
    ) -> tuple[GateQuestion | None, str, Usage]:
        await self._steps.guard(
            unit.run_id, owner=unit.owner, slot=unit.slot, in_flight=Usage.zero()
        )
        request = LlmRequest(
            call_role=LlmCallRole.ORCHESTRATOR,
            messages=(
                LlmMessage(role=MessageRole.SYSTEM, content=system.text),
                LlmMessage(role=MessageRole.USER, content=user.text),
            ),
            response_format=LlmResponseFormat(GATE_QUESTION_SCHEMA_NAME, GATE_QUESTION_SCHEMA),
            max_output_tokens=GATE_QUESTION_MAX_TOKENS,
        )
        try:
            with call_detail(f"fase {unit.slot.phase_key} · pergunta do gate"):
                result = await call_llm(self._llm, self._limiter, request)
        except LlmTerminalError as exc:
            await self._steps.fail_run(
                unit.run_id,
                owner=unit.owner,
                reason=LLM_PROVIDER_UNAVAILABLE,
                message=f"provider unavailable in phase {unit.slot.phase_key}: {exc}",
            )
            raise RunStopped(RunStatus.FAILED, LLM_PROVIDER_UNAVAILABLE) from exc
        except LlmError as exc:
            logger.warning("gate_question_failed", extra={"error_type": type(exc).__name__})
            return None, REASON_LLM_ERROR, Usage.zero()
        try:
            return parse_gate_question(result.output), "", result.usage
        except GateQuestionError as exc:
            logger.warning("gate_question_invalid", extra={"reason": str(exc)})
            return None, REASON_INVALID_OUTPUT, result.usage

    async def _finish_question(
        self,
        unit: _Unit,
        question: GateQuestion | None,
        reason: str,
        *,
        usage: Usage | None = None,
        prompt_version: str | None = None,
    ) -> None:
        content: JsonObject = {
            "kind": GATE_QUESTION_SCHEMA_NAME,
            "question": question.to_json() if question is not None else None,
        }
        if reason:
            content["reason"] = reason
        await self._steps.succeed(
            unit.run_id,
            owner=unit.owner,
            slot=unit.slot,
            content=content,
            summary=question.prompt if question is not None else f"sem pergunta: {reason}",
            usage=usage or Usage.zero(),
            prompt_version=prompt_version,
        )

    async def skip_phase(self, run_id: EntityId, *, owner: str, phase: PhaseSpec) -> None:
        ctx = await self._context(run_id, owner)
        await self._steps.advance(
            run_id,
            owner=owner,
            total_steps=_advance_total(ctx.plan),
            expected_index=ctx.phase_index(phase),
        )

    async def build_deliverable(
        self, run_id: EntityId, *, owner: str
    ) -> DeliverableArtifactContent | None:
        """Wave 2 (W5): delegated to the :class:`DeliverableService`; without one wired the run
        has no template deliverable (DLV-08)."""
        if self._deliverable is None:
            await self._steps.running_run(run_id)
            return None
        return await self._deliverable.build(run_id, owner=owner)

    async def finish(self, run_id: EntityId, *, owner: str) -> None:
        """The run completes here, after the deliverable node (never in :meth:`close_phase`).
        Then its outcome goes into the client corpus (RAG-04), best effort."""
        await self._steps.complete(run_id, owner=owner)
        if self._knowledge is not None:
            await self._index_session(self._knowledge, run_id)

    async def _index_session(self, knowledge: KnowledgeBase, run_id: EntityId) -> None:
        """Index the finished session as a ``deliverable`` of its tenant. A failure here never
        fails the session: it is already ``COMPLETED`` and the user has the deliverable."""
        try:
            run, steps, contents, adjustments = await self._steps.history(run_id)
            if run is None or run.status is not RunStatus.COMPLETED:
                return
            plan = await self._catalog.load_plan(
                run.workflow_id, tenant_id=run.tenant_id, run_id=run.id
            )
            if plan is None:
                return
            closed = self._closed(plan, steps, contents, adjustments)
            challenge = _challenge(run)
            content = session_knowledge_text(
                squad_name=plan.squad_name,
                challenge=challenge,
                phases=[(c.name, c.text) for c in closed],
                deliverable_html=_deliverable_html(steps, contents),
            )
            if not content:
                return
            await knowledge.index_session(
                tenant_id=run.tenant_id,
                run_id=run.id,
                title=session_knowledge_title(plan.squad_name, challenge),
                content=content,
            )
        except Exception as exc:  # never fail a completed session for the corpus
            logger.warning(
                "session_knowledge_index_failed", extra={"error_type": type(exc).__name__}
            )

    # ── model calls ──────────────────────────────────────────────────────────

    async def _phase_call(
        self,
        ctx: _Context,
        owner: str,
        phase: PhaseSpec,
        build: Callable[[str], RenderedPrompt],
    ) -> _Answer:
        """One orchestrator call accounted on the phase's ``PHASE`` step (left ``RUNNING``
        until :meth:`close_phase`). A step that already succeeded returns its text. ``build``
        renders the user prompt with the user's added context, read after the ``begin``
        (AD-22)."""
        index = ctx.phase_index(phase)
        slot = self._phase_slot(index, phase)
        run_id = ctx.run.id
        begun: Begun = await self._steps.begin(run_id, owner=owner, slot=slot)
        if begun.cached is not None:
            stored = PhaseArtifactContent.from_json(begun.cached)
            return _Answer(stored.text, stored.phase_ok, Usage.zero())
        if begun.exhausted or begun.step.is_finished:
            return _Answer(
                CONSOLIDATION_UNAVAILABLE.format(error=ATTEMPTS_EXHAUSTED), False, Usage.zero()
            )
        call = _Call(
            role=LlmCallRole.ORCHESTRATOR,
            system=self._prompts.orchestrator_system(ctx.plan),
            user=build(await self._added_context(run_id, index)),
            max_output_tokens=self._settings.orchestrator_max_output_tokens,
        )
        answer = await self._answer(
            _Unit(run_id, owner, slot), call, None, CONSOLIDATION_UNAVAILABLE
        )
        await self._steps.record_usage(
            run_id, owner=owner, slot=slot, usage=answer.usage, prompt_version=call.prompt_version
        )
        return answer

    async def _answer(
        self, unit: _Unit, call: _Call, toolbox: LensToolbox | None, unavailable: str
    ) -> _Answer:
        """The text of one unit with the legacy fail-soft; terminal errors fail the run."""
        spent = Usage.zero()
        try:
            if toolbox is None:
                result = await self._complete(unit, spent, call, call.messages())
                spent = spent + result.usage
                return _Answer(sanitize(result.text or ""), True, spent)
            return await self._tool_loop(unit, call, toolbox)
        except LlmTerminalError as exc:
            await self._steps.fail_run(
                unit.run_id,
                owner=unit.owner,
                reason=LLM_PROVIDER_UNAVAILABLE,
                message=f"provider unavailable in phase {unit.slot.phase_key}: {exc}",
            )
            raise RunStopped(RunStatus.FAILED, LLM_PROVIDER_UNAVAILABLE) from exc
        except _ToolLoopError as exc:
            logger.warning("phase_llm_call_failed", extra={"error_type": type(exc.cause).__name__})
            return _Answer(unavailable.format(error=exc.cause), False, exc.spent)
        except LlmError as exc:
            logger.warning("phase_llm_call_failed", extra={"error_type": type(exc).__name__})
            return _Answer(unavailable.format(error=exc), False, spent)

    async def _dispatch(self, toolbox: LensToolbox, tool_call: ToolCall) -> str:
        return await recorded_tool(
            self._call_recorder,
            self._clock.now,
            tool_call,
            lambda: toolbox.dispatch(tool_call.name, tool_call.arguments),
        )

    async def _tool_loop(self, unit: _Unit, call: _Call, toolbox: LensToolbox) -> _Answer:
        """Legacy ``complete_tools``: up to ``tool_rounds`` rounds offering the tools (the
        first one forced), then — still asking for tools — one final call without them."""
        messages = call.messages()
        spent = Usage.zero()
        tools = toolbox.tools
        try:
            for round_number in range(self._settings.tool_rounds):
                force = (
                    round_number == 0 and self._settings.force_first_tool and toolbox.has_catalog
                )
                result = await self._complete(unit, spent, call, messages, tools=tools, force=force)
                spent = spent + result.usage
                if not result.tool_calls:
                    return _Answer(sanitize(result.text or ""), True, spent)
                replies = [
                    LlmMessage(
                        role=MessageRole.TOOL,
                        content=await self._dispatch(toolbox, tool_call),
                        tool_call_id=tool_call.id,
                    )
                    for tool_call in result.tool_calls
                ]
                messages = (
                    *messages,
                    LlmMessage(
                        role=MessageRole.ASSISTANT,
                        content=result.text or "",
                        tool_calls=result.tool_calls,
                    ),
                    *replies,
                )
            result = await self._complete(unit, spent, call, messages)
            spent = spent + result.usage
            return _Answer(sanitize(result.text or ""), True, spent)
        except LlmTerminalError:
            raise
        except LlmError as exc:
            raise _ToolLoopError(exc, spent) from exc

    async def _complete(
        self,
        unit: _Unit,
        spent: Usage,
        call: _Call,
        messages: tuple[LlmMessage, ...],
        *,
        tools: tuple[LlmTool, ...] = (),
        force: bool = False,
    ) -> LlmResult:
        await self._steps.guard(unit.run_id, owner=unit.owner, slot=unit.slot, in_flight=spent)
        request = LlmRequest(
            call_role=call.role,
            messages=messages,
            tools=tools,
            max_output_tokens=call.max_output_tokens,
            tool_choice="required" if force and tools else "auto",
        )
        with call_detail(_call_detail(unit.slot)):
            return await call_llm(self._llm, self._limiter, request)

    # ── helpers ──────────────────────────────────────────────────────────────

    async def _context(self, run_id: EntityId, owner: str) -> _Context:
        run, steps, contents, adjustments = await self._steps.history(run_id)
        if run is None or run.status is not RunStatus.RUNNING:
            raise RunStopped(run.status if run else None, "run_not_running")
        plan = await self._plan(run, owner)
        return _Context(
            run=run,
            plan=plan,
            # ANX-08: the prompts read the challenge with the attachments' context.
            challenge=prompt_challenge(run.input),
            closed=self._closed(plan, steps, contents, adjustments),
            steps=tuple(steps),
        )

    async def _added_context(self, run_id: EntityId, phase_index: int) -> str:
        """The block of contexts the user accepted for the phase ``phase_index`` (CTX-16),
        read fresh: a node reads it after its ``begin``, so a context accepted while this
        worker ran an earlier phase reaches it (AD-22). ``""`` without contexts."""
        texts = await self._steps.contexts_for(run_id, phase_index)
        return context_block(texts, self._settings.prior_direct_max_chars)

    async def _plan(self, run: Run, owner: str) -> SessionPlan:
        plan = await self._catalog.load_plan(
            run.workflow_id, tenant_id=run.tenant_id, run_id=run.id
        )
        if plan is None:
            await self._steps.fail_run(
                run.id,
                owner=owner,
                reason=WORKFLOW_UNAVAILABLE,
                message="session plan is not available",
            )
            raise RunStopped(RunStatus.FAILED, WORKFLOW_UNAVAILABLE)
        return plan

    @staticmethod
    def _closed(
        plan: SessionPlan,
        steps: Sequence[RunStep],
        contents: dict[EntityId, JsonObject],
        adjustments: Mapping[str, str],
    ) -> tuple[ClosedPhase, ...]:
        by_phase = {
            step.workflow_step_key: contents[step.id]
            for step in steps
            if step.kind is StepKind.PHASE
            and step.status is StepStatus.SUCCEEDED
            and step.id in contents
        }
        return tuple(
            ClosedPhase(
                key=p.key,
                name=p.name,
                content=PhaseArtifactContent.from_json(by_phase[p.key]),
                adjustment=adjustments.get(p.key),
            )
            for p in plan.phases
            if p.key in by_phase
        )

    def _prior(self, ctx: _Context, phase: PhaseSpec) -> str:
        """Legacy ``_executa_fase``: every closed phase, the last ``direct`` whole (D-10)."""
        blocks = [(c.key, c.name, c.content.text) for c in ctx.closed]
        return compose_prior(
            prior_blocks_for(blocks),
            direct=direct_for(
                phase.primitive, synthesis_direct=self._settings.prior_direct_synthesis
            ),
            direct_max_chars=self._settings.prior_direct_max_chars,
            summary_max_chars=self._settings.prior_summary_max_chars,
            adjustments={i: c.adjustment for i, c in enumerate(ctx.closed) if c.adjustment},
        )

    @staticmethod
    def _member_index(ctx: _Context, phase: PhaseSpec, seat: Seat) -> int:
        for index, member in enumerate(phase.members):
            if member.role_id == seat.role_id and member.expert_key == seat.expert_key:
                return index
        if not phase.members and phase.wants_synthesizer and seat == ctx.plan.synthesizer:
            return 0
        raise ValidationError(f"seat {seat_key(seat)} does not sit in phase {phase.key}")

    @staticmethod
    def _phase_slot(index: int, phase: PhaseSpec) -> StepSlot:
        return StepSlot(kind=StepKind.PHASE, phase_key=phase.key, sequence=phase_sequence(index))

    def _lens_max_tokens(self) -> int | None:
        return spawn_max_tokens(
            self._prompts.config.spawn_word_cap,
            llm_max_tokens=self._settings.llm_max_tokens,
            headroom=self._settings.spawn_token_headroom,
        )


class _ToolLoopError(Exception):
    """A non-terminal provider error inside the tool loop, with the usage already spent."""

    def __init__(self, cause: LlmError, spent: Usage) -> None:
        super().__init__(str(cause))
        self.cause = cause
        self.spent = spent


def _advance_total(plan: SessionPlan) -> int:
    """``total_steps`` handed to ``Run.advance_step`` by :meth:`SessionPhaseService.close_phase`
    and :meth:`SessionPhaseService.skip_phase`: the phases plus the tail (deliverable +
    ``finish``).

    SPEC_DEVIATION (wave 2, W6; DLV-01): closing the last phase no longer completes the run.
    It moves ``current_step_index`` to ``len(plan.phases)`` — past every phase, still
    ``RUNNING`` — so the ``deliverable`` node runs on a ``RUNNING`` run and ``finish``
    completes it. A run that crashed in between resumes at that index and routes straight to
    ``deliverable`` → ``finish``. ``Run.advance_step`` (shared with the ``loop`` engine) is
    unchanged: the tail just counts as one more step that is never advanced past.
    """
    return len(plan.phases) + 1


def _candidates(phase: PhaseSpec) -> tuple[Candidate, ...]:
    """The seats of ``phase`` as the orchestrator sees them when convening (never the
    persona: what goes into this prompt may come back in the stored rationale)."""
    return tuple(
        Candidate(
            role_id=seat.role_id,
            expert_key=seat.expert_key,
            name=seat.name,
            archetype=seat.archetype,
            description=seat.description,
            role_task=phase.task_for(seat) or "",
            methods=tuple(
                CandidateMethod(m.slug, m.purpose, m.modes, m.description) for m in seat.methods
            ),
        )
        for seat in phase.members
    )


def _used_by_name(
    contributions: Sequence[LensContribution],
) -> tuple[tuple[str, tuple[str, ...]], ...]:
    """The method slugs each contributor opened, in contribution (plan) order (MET-17); a
    contributor that opened none is left out."""
    used: dict[str, list[str]] = {}
    for c in contributions:
        if c.methods:
            slugs = used.setdefault(c.agent_name, [])
            slugs.extend(m for m in c.methods if m not in slugs)
    return tuple((name, tuple(slugs)) for name, slugs in used.items())


def _has_lenses(ctx: _Context, phase: PhaseSpec) -> bool:
    """A lens of ``phase`` already ran (a run from before the convocation)."""
    return any(
        step.kind is StepKind.LENS
        and step.workflow_step_key == phase.key
        and step.status is StepStatus.SUCCEEDED
        for step in ctx.steps
    )


_KIND_LABELS: dict[StepKind, str] = {
    StepKind.LENS: "lente",
    StepKind.TURN: "turno de debate",
    StepKind.PHASE: "texto da fase",
}


def _call_detail(slot: StepSlot) -> str:
    """The call log's "why" of one unit call: ``fase X · lente · ana-ux``. The prompt version
    stays in ``orch_run_step.prompt_version``: in the report it only buried the reason."""
    parts = [f"fase {slot.phase_key}", _KIND_LABELS.get(slot.kind, slot.kind.value.lower())]
    if slot.participant_key:
        parts.append(slot.participant_key)
    return " · ".join(parts)


def squad_dossier_slugs(plan: SessionPlan) -> tuple[str, ...]:
    """The dossiers the squad's seats use (``'<dossier>/<file>'`` refs), once each."""
    slugs: dict[str, None] = {}
    for phase in plan.phases:
        for seat in phase.members:
            for slice_ in seat.dossier_slices:
                slugs.setdefault(slice_.ref.split("/", 1)[0], None)
    return tuple(slugs)


def session_attachments(run: Run) -> tuple[UUID, ...]:
    """The attachment ids the session was created with (``input.attachments``, RAG-02);
    anything unparsable is ignored (the corpus checks the tenant again anyway)."""
    raw = run.input.get(ATTACHMENTS_KEY)
    if not isinstance(raw, list):
        return ()
    out: list[UUID] = []
    for value in raw:
        try:
            out.append(UUID(str(value)))
        except ValueError:
            continue
    return tuple(out)


def _deliverable_html(
    steps: Sequence[RunStep], contents: Mapping[EntityId, JsonObject]
) -> str | None:
    for step in steps:
        if (
            step.kind is StepKind.DELIVERABLE
            and step.status is StepStatus.SUCCEEDED
            and step.id in contents
        ):
            return DeliverableArtifactContent.from_json(contents[step.id]).html
    return None


def _pause_text(phase: PhaseSpec, question: GateQuestion | None) -> str:
    """The text of the human request the pause opens: the generated question's prompt, else
    the fixed review text (what ``/api/v1/runs/{id}/human-requests`` shows)."""
    return question.prompt if question is not None else gate_question(phase.name)


def _challenge(run: Run) -> str:
    value = run.input.get(CHALLENGE_KEY)
    return value.strip() if isinstance(value, str) else ""


def _distinct(names: Sequence[str]) -> tuple[str, ...]:
    return tuple(dict.fromkeys(n for n in names if n))


def _text(content: JsonObject, key: str) -> str:
    value = content.get(key)
    return value if isinstance(value, str) else ""


def _lens_from(content: JsonObject) -> LensContribution:
    ok = content.get("ok")
    return LensContribution(
        agent_name=_text(content, "agent_name"),
        role=_text(content, "role"),
        text=_text(content, "text"),
        ok=ok if isinstance(ok, bool) else True,
        methods=_strings(content.get("methods")),
    )


def _strings(value: object) -> tuple[str, ...]:
    """A list of strings from stored content; anything else (a step from before MET-17
    has no ``methods``) is empty."""
    if not isinstance(value, list):
        return ()
    return tuple(v for v in value if isinstance(v, str))


def _turn_from(content: JsonObject) -> DebateTurn:
    return DebateTurn(
        round=_text(content, "round"),
        agent_name=_text(content, "agent_name"),
        role=_text(content, "role"),
        text=_text(content, "text"),
    )


__all__ = [
    "ATTEMPTS_EXHAUSTED",
    "CONSOLIDATION_UNAVAILABLE",
    "LENS_UNAVAILABLE",
    "LLM_PROVIDER_UNAVAILABLE",
    "WORKFLOW_UNAVAILABLE",
    "PhaseServiceSettings",
    "SessionPhaseService",
    "spawn_max_tokens",
]

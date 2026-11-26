"""``DeliverableService``: the template deliverable of a ``graph`` run (wave 2, W5).

Port of the legacy ``build_deliverable`` (``v2/engine/deliverable.py:3728-3953``) plus the
``CrewRunner`` glue that fed it (``_monta_o_entregavel``, ``_build_verify_fn``,
``_judge_provider``, ``_corpus_do_grounding``; ``runner.py:776-1431``), over the v4 ports:

1. the run must be ``RUNNING`` with its phases closed; a ``DELIVERABLE`` step that already
   ``SUCCEEDED`` is returned as is (DLV-07: never rebuilt on resume);
2. the readout bundle of the squad version; none → ``None`` and no step (DLV-08: the run keeps
   the markdown readout). An ambiguous template or an invalid ``context_schema`` degrades the
   same way (the legacy returned ``None`` when the template could not be read);
3. the inputs rebuilt from the steps (:mod:`.inputs`), the source collection from ``ai_crew``;
4. structuring: wave 1 (``decisao``/``conceitos``), the winner, wave 2, ``finaliza``, the
   headline repair, the ``_ensure_*`` fallbacks (:mod:`.structuring`);
5. with ``quality_gate_enabled``: teeth, judge and grounding (:mod:`.judge`), ONE repair of every
   fragment and the re-check;
6. degradation, template context, render; the ``DELIVERABLE`` step succeeds with
   :class:`DeliverableArtifactContent`. A render failure stores no ``html``/``data``: the run
   keeps the markdown readout (E-8).

Every model call goes through the phase-step checkpoint: cancel/limits before the call
(``RunStopped``), one limiter slot, usage accounted on the ``DELIVERABLE`` step. A terminal
provider error while STRUCTURING fails the run; in the judge it only loses the sample (legacy:
"antes do entregável, morrer; depois dele, degradar").
"""

import json
import logging
from dataclasses import dataclass, field
from typing import Any, cast

from app.modules.orchestration.application.engine.deliverable.inputs import (
    DeliverableInputs,
    PriorSettings,
    deliverable_inputs,
)
from app.modules.orchestration.application.engine.deliverable.judge import (
    Judge,
    grounding_corpus,
)
from app.modules.orchestration.application.engine.deliverable.prompt_builder import (
    DeliverablePrompts,
)
from app.modules.orchestration.application.engine.deliverable.structuring import (
    Assembly,
    AssemblyConfig,
    VerifyFn,
)
from app.modules.orchestration.application.engine.llm_calls import call_llm
from app.modules.orchestration.application.engine.phases.steps import (
    PhaseSteps,
    StepSlot,
    clip_summary,
    deliverable_slot,
)
from app.modules.orchestration.application.ports.inbound.phase_execution import RunStopped
from app.modules.orchestration.application.ports.outbound.deliverable_catalog import (
    DeliverableCatalog,
    ReadoutBundle,
    SourceCatalog,
    TemplateRenderer,
)
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmGateway,
    LlmMessage,
    LlmRateLimiter,
    LlmRequest,
    LlmResponseFormat,
    LlmResult,
    LlmTerminalError,
    MessageRole,
)
from app.modules.orchestration.application.ports.outbound.session_catalog import SessionCatalog
from app.modules.orchestration.domain.challenge_context import prompt_challenge
from app.modules.orchestration.domain.deliverable.cap import cap_prior
from app.modules.orchestration.domain.deliverable.coercao import coerce
from app.modules.orchestration.domain.deliverable.contexto import (
    build_meta,
    contexto_do_template,
    degradacao,
    fragmentos_do_exemplo,
    painel,
)
from app.modules.orchestration.domain.deliverable.fontes import (
    fontes_do_acervo,
    titulos_por_arquivo,
)
from app.modules.orchestration.domain.deliverable.legenda import cluster_legend
from app.modules.orchestration.domain.deliverable.montagem import expectativas_do_exemplo, ondas
from app.modules.orchestration.domain.deliverable.reconcilia import winner_name
from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Run, RunStatus, Usage
from app.modules.orchestration.domain.run_context import context_block
from app.modules.orchestration.domain.session_plan import SessionPlan
from app.modules.orchestration.domain.session_summary import CHALLENGE_KEY
from app.modules.orchestration.domain.session_text import sanitize
from app.shared.application.llm_call_context import call_detail
from app.shared.domain.clock import Clock
from app.shared.domain.errors import ValidationError
from app.shared.domain.ids import EntityId

logger = logging.getLogger(__name__)

WORKFLOW_UNAVAILABLE = "workflow_unavailable"
LLM_PROVIDER_UNAVAILABLE = "llm_provider_unavailable"
#: ``degraded_reason`` when the render failed (the run keeps the markdown readout, E-8).
RENDER_FAILED = "render do readout falhou"
#: ``degraded_reason`` when the step was left ``RUNNING`` too many times by crashed workers.
ATTEMPTS_EXHAUSTED = "entregável indisponível: tentativas esgotadas"


@dataclass(frozen=True, slots=True)
class DeliverableSettings:
    """Tunables of the deliverable (legacy ``v2/config.py`` defaults; design §8)."""

    #: ``SYNTH_MAX_TOKENS``: output ceiling of every structuring, judge and grounding call.
    synth_max_tokens: int = 4000
    #: ``SYNTH_PRIOR_SECTION_MAX_CHARS`` / ``SYNTH_PRIOR_MAX_CHARS``.
    prior_section_max_chars: int = 5000
    prior_max_chars: int = 24000
    #: ``SYNTH_PRIOR_FOCUS``: each fragment reads only the phases that feed it.
    prior_focus: bool = True
    #: ``GATE_SAMPLES`` (0 there meant "the manifest's", always 1 in v2; no DB setting, QG-04).
    gate_samples: int = 1
    #: ``GATE_JSON_SCHEMA``: the judge asks for the strict schema (falls back to text).
    gate_json_schema: bool = True
    #: ``quality_gate.grounding`` (not in the database: the v2 default, on).
    gate_grounding: bool = True
    #: Width of a structuring wave (the legacy pool of 4).
    wave_concurrency: int = 4
    #: The deliverable prior (``PRIOR_DIRECT_SYNTHESIS`` and the prior caps).
    prior: PriorSettings = field(default_factory=PriorSettings)

    def __post_init__(self) -> None:
        if self.synth_max_tokens < 1 or self.gate_samples < 1 or self.wave_concurrency < 1:
            raise ValidationError(
                "synth_max_tokens, gate_samples and wave_concurrency must be >= 1"
            )
        if self.prior_section_max_chars < 1 or self.prior_max_chars < 1:
            raise ValidationError("deliverable prior caps must be >= 1")


@dataclass(frozen=True, slots=True)
class _Unit:
    run_id: EntityId
    owner: str
    slot: StepSlot


class DeliverableService:
    def __init__(
        self,
        *,
        steps: PhaseSteps,
        catalog: SessionCatalog,
        deliverables: DeliverableCatalog,
        sources: SourceCatalog,
        renderer: TemplateRenderer,
        llm: LlmGateway,
        rate_limiter: LlmRateLimiter,
        prompts: DeliverablePrompts,
        clock: Clock,
        settings: DeliverableSettings,
    ) -> None:
        self._steps = steps
        self._catalog = catalog
        self._deliverables = deliverables
        self._sources = sources
        self._renderer = renderer
        self._llm = llm
        self._limiter = rate_limiter
        self._prompts = prompts
        self._clock = clock
        self._settings = settings

    async def build(self, run_id: EntityId, *, owner: str) -> DeliverableArtifactContent | None:
        """The deliverable of the run, or ``None`` when its squad has no readout template."""
        run = await self._steps.running_run(run_id)
        plan = await self._plan(run, owner)
        slot = deliverable_slot(len(plan.phases))
        _, stored = await self._steps.find(run_id, slot)
        if stored is not None:
            return DeliverableArtifactContent.from_json(stored)
        bundle = await self._bundle(run)
        if bundle is None:
            return None
        begun = await self._steps.begin(run_id, owner=owner, slot=slot)
        if begun.cached is not None:
            return DeliverableArtifactContent.from_json(begun.cached)
        unit = _Unit(run_id, owner, slot)
        if begun.exhausted or begun.step.is_finished:
            content = DeliverableArtifactContent(
                html=None, data=None, degraded=True, degraded_reason=ATTEMPTS_EXHAUSTED
            )
        else:
            inputs = await self._inputs(run, plan)
            content = await self._assemble(unit, run, bundle, inputs)
        await self._steps.succeed(
            run_id,
            owner=owner,
            slot=slot,
            content=content.to_json(),
            summary=clip_summary(content.degraded_reason or "entregável montado"),
            usage=Usage.zero(),
            prompt_version=None,
        )
        return content

    # ── reads ────────────────────────────────────────────────────────────────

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

    async def _bundle(self, run: Run) -> ReadoutBundle | None:
        try:
            return await self._deliverables.load(run.workflow_id, tenant_id=run.tenant_id)
        except ValidationError as exc:
            # AmbiguousTemplateError or an invalid context_schema: no deliverable, the run
            # keeps the markdown readout (the legacy returned None on an unreadable template).
            logger.warning("deliverable_bundle_unusable", extra={"error_type": type(exc).__name__})
            return None

    async def _inputs(self, run: Run, plan: SessionPlan) -> DeliverableInputs:
        _, steps, contents, adjustments = await self._steps.history(run.id)
        value = run.input.get(CHALLENGE_KEY)
        return deliverable_inputs(
            plan,
            steps,
            contents,
            challenge=value.strip() if isinstance(value, str) else "",
            prompt_challenge=prompt_challenge(run.input),
            prior=self._settings.prior,
            adjustments=adjustments,
            # CTX-16: every accepted context (``up_to_phase = len(phases)``), read after the
            # deliverable step's ``begin`` (AD-22).
            contexts=await self._steps.contexts_for(run.id, len(plan.phases)),
        )

    # ── build_deliverable (D:3728-3953) ──────────────────────────────────────

    async def _assemble(
        self, unit: _Unit, run: Run, bundle: ReadoutBundle, inputs: DeliverableInputs
    ) -> DeliverableArtifactContent:
        settings = self._settings
        artifacts = inputs.artifacts
        panel_ok, panel_total = painel(artifacts)
        example: dict[str, Any] = dict(bundle.context_example)
        meta = build_meta(
            squad_name=inputs.squad_name,
            orchestrator_title=inputs.orchestrator_title,
            challenge=inputs.challenge,
            member_names=inputs.member_names,
            now=self._clock.now(),
            recipe=bundle.recipe,
        )
        fragments = fragmentos_do_exemplo(example)
        acervo = await self._sources.acervo(tenant_id=run.tenant_id)

        async def synth(user: str) -> str:
            return await self._synth(unit, user)

        m = Assembly(
            prompts=self._prompts,
            synth=synth,
            example=example,
            artifacts=artifacts,
            capped_prior=cap_prior(
                inputs.prior,
                [a.name for a in artifacts],
                section_max_chars=settings.prior_section_max_chars,
                max_chars=settings.prior_max_chars,
            ),
            challenge=inputs.prompt_challenge,
            member_names=inputs.member_names,
            cluster_legend=cluster_legend(artifacts),
            config=AssemblyConfig(
                prior_focus=settings.prior_focus,
                prior_max_chars=settings.prior_max_chars,
                wave_width=settings.wave_concurrency,
            ),
            added_context=context_block(inputs.contexts, settings.prior.direct_max_chars),
        )
        first_wave, rest_wave = ondas(fragments)
        structured = await m.run_wave(first_wave)
        winner = winner_name(coerce(example, m.raw)) if first_wave else None
        structured += await m.run_wave(
            rest_wave, extra=self._prompts.extra_winner(str(winner)) if winner else ""
        )
        synth_failed = bool(fragments) and structured == 0
        if synth_failed:
            logger.warning("deliverable_structuring_failed", extra={"fragments": len(fragments)})
        m.finaliza()
        await m.repair_headline()
        m.expectativas = expectativas_do_exemplo(example)
        m.fontes_injetadas = (
            set(inputs.fontes_injetadas) if inputs.fontes_injetadas is not None else None
        )
        m.fontes_do_acervo = fontes_do_acervo((s.dossier_slug, s.filename) for s in acervo)
        await m.ensure_all()

        verify = self._verify_fn(unit, bundle, inputs) if bundle.gate.enabled else None
        gate_fail_reason, verification = await m.run_gate(verify, meta=meta, fragments=fragments)
        degraded, motivos = degradacao(
            artifacts,
            panel_ok,
            panel_total,
            synth_failed=synth_failed,
            gate_fail_reason=gate_fail_reason,
        )
        context = contexto_do_template(
            analysis=m.analysis,
            artifacts=artifacts,
            missing=m.missing,
            meta=meta,
            degraded=degraded,
            motivos=motivos,
            gate_fail_reason=gate_fail_reason,
            panel_ok=panel_ok,
            panel_total=panel_total,
            titulos=titulos_por_arquivo((s.dossier_slug, s.filename, s.body) for s in acervo),
            verificacao=verification,
        )
        for aviso in context.get("avisos_deterministicos") or []:
            logger.warning("deliverable_sizing_warning", extra={"warning": aviso})
        try:
            html = self._renderer.render(bundle, context)
        except Exception as exc:  # any template error degrades to the markdown readout
            logger.warning("deliverable_render_failed", extra={"error_type": type(exc).__name__})
            return DeliverableArtifactContent(
                html=None,
                data=None,
                degraded=True,
                degraded_reason=RENDER_FAILED,
                panel_ok=panel_ok,
                panel_total=panel_total,
                missing_slots=m.missing,
            )
        reason = str(context["degradacao"]["motivo"])
        logger.info(
            "deliverable_built",
            extra={
                "degraded": degraded,
                "panel_ok": panel_ok,
                "panel_total": panel_total,
                "missing_slots": len(m.missing),
                "fragments": len(fragments),
                "structured": structured,
            },
        )
        return DeliverableArtifactContent(
            html=html,
            data=cast(JsonObject, context),
            degraded=degraded,
            degraded_reason=reason,
            panel_ok=panel_ok,
            panel_total=panel_total,
            missing_slots=m.missing,
        )

    # ── quality gate (runner._build_verify_fn, R:1293-1431) ─────────────────

    def _verify_fn(self, unit: _Unit, bundle: ReadoutBundle, inputs: DeliverableInputs) -> VerifyFn:
        settings = self._settings
        judge_model = bundle.gate.judge_model or None

        async def call(
            system: str, user: str, response_format: dict[str, Any] | None, temperature: float
        ) -> str:
            return await self._judge_call(
                unit,
                system,
                user,
                response_format=response_format,
                temperature=temperature,
                judge_model=judge_model,
            )

        judge = Judge(
            prompts=self._prompts,
            call=call,
            challenge=inputs.prompt_challenge,
            language=inputs.language,
            rubric=bundle.rubric,
            samples=settings.gate_samples,
            structured=settings.gate_json_schema,
            corpus=grounding_corpus(inputs.artifacts, enabled=settings.gate_grounding),
            section_max_chars=settings.prior_section_max_chars,
            max_chars=settings.prior_max_chars,
        )

        async def verify(text: str, claims: list[str]) -> dict[str, Any] | None:
            verdict = await judge.verify(text, claims)
            logger.info(
                "deliverable_quality_gate",
                extra={
                    "ok": verdict.get("ok"),
                    "verdict": verdict.get("veredito"),
                    "samples": settings.gate_samples,
                },
            )
            return verdict

        return verify

    # ── model calls ──────────────────────────────────────────────────────────

    async def _synth(self, unit: _Unit, user: str) -> str:
        """One structuring call (text, no ``response_format``: quirk 5). A terminal provider
        error fails the run (legacy ``raise_if_terminal`` in ``_structure_fragment``)."""
        request = LlmRequest(
            call_role=LlmCallRole.SYNTHESIS,
            messages=_messages(self._prompts.synth_system(), user),
            max_output_tokens=self._settings.synth_max_tokens,
        )
        try:
            # The fragment is not known here (the assembly hands only the prompt).
            with call_detail("entregável · estruturação"):
                result = await self._complete(unit, request)
        except LlmTerminalError as exc:
            await self._steps.fail_run(
                unit.run_id,
                owner=unit.owner,
                reason=LLM_PROVIDER_UNAVAILABLE,
                message=f"provider unavailable in the deliverable: {exc}",
            )
            raise RunStopped(RunStatus.FAILED, LLM_PROVIDER_UNAVAILABLE) from exc
        return sanitize(result.text or "")

    async def _judge_call(
        self,
        unit: _Unit,
        system: str,
        user: str,
        *,
        response_format: dict[str, Any] | None,
        temperature: float,
        judge_model: str | None,
    ) -> str:
        """One judge or grounding call (QG-04): the judge model when declared, the strict
        schema when asked. Errors propagate to the judge, which loses the sample."""
        request = LlmRequest(
            call_role=LlmCallRole.JUDGE,
            messages=_messages(system, user),
            response_format=_response_format(response_format),
            model_id=judge_model,
            max_output_tokens=self._settings.synth_max_tokens,
            temperature=temperature,
        )
        result = await self._complete(unit, request)
        if result.output is not None:
            # The legacy provider returned the JSON as text and sanitized it like any answer.
            return sanitize(json.dumps(result.output, ensure_ascii=False))
        return sanitize(result.text or "")

    async def _complete(self, unit: _Unit, request: LlmRequest) -> LlmResult:
        # No token/cost/step limit here: once the phases are done the deliverable always
        # runs to the end (user's decision, 23/10). Its usage still counts on the run, and a
        # cancellation still stops it.
        await self._steps.guard(
            unit.run_id,
            owner=unit.owner,
            slot=unit.slot,
            in_flight=Usage.zero(),
            enforce_limits=False,
        )
        result = await call_llm(self._llm, self._limiter, request)
        await self._steps.record_usage(
            unit.run_id, owner=unit.owner, slot=unit.slot, usage=result.usage, prompt_version=None
        )
        return result


def _messages(system: str, user: str) -> tuple[LlmMessage, ...]:
    return (
        LlmMessage(role=MessageRole.SYSTEM, content=system),
        LlmMessage(role=MessageRole.USER, content=user),
    )


def _response_format(legacy: dict[str, Any] | None) -> LlmResponseFormat | None:
    """The legacy ``{"type": "json_schema", "json_schema": {name, strict, schema}}`` as the
    port's strict response format."""
    if legacy is None:
        return None
    spec = legacy["json_schema"]
    return LlmResponseFormat(name=str(spec["name"]), schema=spec["schema"])


__all__ = [
    "ATTEMPTS_EXHAUSTED",
    "RENDER_FAILED",
    "DeliverableService",
    "DeliverableSettings",
]

"""Orchestrator turn (FONTE §6): build the context, ask for a decision, validate it.

"The LLM decides, the code controls": the structured answer is parsed and checked by the
``DecisionValidator``. An invalid decision is sent back with the error message, at most
``MAX_DECISION_RETRIES`` times; if it is still invalid the turn reports a failure and the
engine fails the run. The catalog offered — and validated against — is the intersection of
the step's ``allowed_methods`` with what the catalog really has, so a pair whose participant
or method is unavailable can never be delegated.
"""

from collections.abc import Sequence
from dataclasses import dataclass, replace

from app.modules.orchestration.application.engine.context_builder import (
    ContextBuilder,
    catalog_for_step,
    retry_messages,
)
from app.modules.orchestration.application.engine.llm_calls import call_llm
from app.modules.orchestration.application.engine.schemas import (
    ORCHESTRATOR_DECISION_FORMAT,
    parse_decision,
)
from app.modules.orchestration.application.ports.outbound.catalog import CatalogRepository
from app.modules.orchestration.application.ports.outbound.dossiers import DossierCatalog
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmGateway,
    LlmMessage,
    LlmRateLimiter,
    LlmRequest,
)
from app.modules.orchestration.domain.catalog import Participant
from app.modules.orchestration.domain.decision import OrchestratorDecision
from app.modules.orchestration.domain.errors import InvalidDecisionError
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Run, Usage
from app.modules.orchestration.domain.services.decision_validator import DecisionValidator
from app.modules.orchestration.domain.services.run_limits import count_delegations
from app.modules.orchestration.domain.step import RunStep
from app.modules.orchestration.domain.workflow import Workflow, WorkflowStep
from app.shared.application.llm_call_context import call_detail

MAX_DECISION_RETRIES = 2


@dataclass(frozen=True, slots=True)
class OrchestratorOutcome:
    """``decision`` when a valid one was obtained; otherwise ``error`` says why not."""

    usage: Usage
    prompt_version: str
    decision: OrchestratorDecision | None = None
    error: str | None = None


class OrchestratorTurn:
    def __init__(
        self,
        *,
        llm: LlmGateway,
        rate_limiter: LlmRateLimiter,
        catalog: CatalogRepository,
        dossiers: DossierCatalog,
        context_builder: ContextBuilder,
        validator: DecisionValidator | None = None,
    ) -> None:
        self._llm = llm
        self._limiter = rate_limiter
        self._catalog = catalog
        self._dossiers = dossiers
        self._builder = context_builder
        self._validator = validator or DecisionValidator()

    async def run(
        self,
        *,
        run: Run,
        workflow: Workflow,
        steps: Sequence[RunStep],
        human_requests: Sequence[HumanRequest],
    ) -> OrchestratorOutcome:
        """Raises ``LlmError`` when the provider fails (the engine counts an attempt)."""
        step = workflow.step_at(run.current_step_index)
        participants = await self._participants_of(step, tenant_id=run.tenant_id)
        effective_step = replace(
            step,
            allowed_methods=frozenset(e.ref for e in catalog_for_step(step, participants)),
        )
        effective_workflow = replace(
            workflow,
            steps=tuple(effective_step if s.key == step.key else s for s in workflow.steps),
        )
        summaries = (
            await self._dossiers.get_summaries(run.dossier_ids, tenant_id=run.tenant_id)
            if run.dossier_ids
            else []
        )
        delegations_used = count_delegations(steps, step.key)
        context = self._builder.build_orchestrator(
            run=run,
            workflow=effective_workflow,
            participants=participants,
            dossiers=summaries,
            steps=steps,
            human_requests=human_requests,
            delegations_used=delegations_used,
        )

        messages: tuple[LlmMessage, ...] = context.messages
        usage = Usage.zero()
        error = ""
        for attempt in range(1, MAX_DECISION_RETRIES + 2):
            with call_detail(f"passo {run.current_step_index} · decisão · tentativa {attempt}"):
                result = await call_llm(
                    self._llm,
                    self._limiter,
                    LlmRequest(
                        call_role=LlmCallRole.ORCHESTRATOR,
                        messages=messages,
                        response_format=ORCHESTRATOR_DECISION_FORMAT,
                    ),
                )
            usage = usage + result.usage
            try:
                decision = self._decide(
                    result.output,
                    step=effective_step,
                    run=run,
                    delegations_used=delegations_used,
                )
            except InvalidDecisionError as exc:
                error = exc.message
                messages = (*messages, *retry_messages(result.output, error))
                continue
            return OrchestratorOutcome(
                usage=usage, prompt_version=context.prompt_version, decision=decision
            )
        return OrchestratorOutcome(usage=usage, prompt_version=context.prompt_version, error=error)

    def _decide(
        self,
        output: JsonObject | None,
        *,
        step: WorkflowStep,
        run: Run,
        delegations_used: int,
    ) -> OrchestratorDecision:
        if output is None:
            raise InvalidDecisionError(
                "No structured decision was returned. Answer with the decision object only."
            )
        decision = parse_decision(output)
        self._validator.validate(
            decision,
            step=step,
            run_dossier_ids=run.dossier_ids,
            delegations_used=delegations_used,
        )
        return decision

    async def _participants_of(self, step: WorkflowStep, *, tenant_id: str) -> list[Participant]:
        keys = sorted({ref.participant_key for ref in step.allowed_methods})
        found: list[Participant] = []
        for key in keys:
            participant = await self._catalog.get_participant(key, tenant_id=tenant_id)
            if participant is not None:
                found.append(participant)
        return found

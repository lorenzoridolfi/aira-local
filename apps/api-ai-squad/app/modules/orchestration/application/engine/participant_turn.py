"""Participant turn (FONTE §6): run one delegated method.

1. Load the participant and the method of the decision.
2. Gather the dossier material (whole dossiers or the top-k chunks, ENG-08).
3. Build the isolated context: participant persona, method instructions, decision
   instructions, the step guidance for this participant and the delimited chunks.
4. Offer ``search_dossier`` (restricted to the decision's dossiers) up to
   ``max_tool_calls`` times; once the budget is spent the model must answer without tools.
5. Demand the envelope ``result`` + ``summary`` + ``citations`` and validate ``result``
   against the method ``output_schema``; one retry with the errors, then the task fails.

A failed task does not fail the run: the outcome carries a summary the orchestrator reads.
Provider failures (``LlmError``) propagate: the engine counts them as a failed attempt.
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime

from app.modules.orchestration.application.engine.context_builder import (
    ContextBuilder,
    render_chunks,
    retry_messages,
)
from app.modules.orchestration.application.engine.dossier_policy import DossierContextPolicy
from app.modules.orchestration.application.engine.llm_calls import call_llm
from app.modules.orchestration.application.engine.schemas import (
    SEARCH_DOSSIER_TOOL,
    SEARCH_DOSSIER_TOOL_NAME,
    ParticipantOutput,
    parse_participant_output,
    parse_search_dossier_arguments,
    participant_output_format,
)
from app.modules.orchestration.application.engine.tool_calls import recorded_tool
from app.modules.orchestration.application.ports.outbound.catalog import CatalogRepository
from app.modules.orchestration.application.ports.outbound.dossiers import DossierRetriever
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmGateway,
    LlmMessage,
    LlmRateLimiter,
    LlmRequest,
    LlmResponseFormat,
    LlmTool,
    MessageRole,
    ToolCall,
)
from app.modules.orchestration.application.ports.outbound.llm_call_log import CallRecorder
from app.modules.orchestration.application.ports.outbound.schema import SchemaValidator
from app.modules.orchestration.domain.catalog import Method, Participant
from app.modules.orchestration.domain.decision import OrchestratorDecision
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Run, Usage
from app.modules.orchestration.domain.step import MAX_SUMMARY_CHARS
from app.modules.orchestration.domain.workflow import WorkflowStep
from app.shared.application.llm_call_context import call_detail
from app.shared.domain.errors import ValidationError

MAX_OUTPUT_RETRIES = 1
_MAX_REPORTED_ERRORS = 10


def _utc_now() -> datetime:
    return datetime.now(UTC)


class TaskFailure:
    """Reasons recorded in ``RunStep.error.reason`` for a failed task."""

    PARTICIPANT_UNAVAILABLE = "participant_unavailable"
    INVALID_OUTPUT = "invalid_output"


@dataclass(frozen=True, slots=True)
class TaskOutcome:
    """``output`` on success; otherwise ``error_reason``/``error`` and a ``summary`` for the
    orchestrator describing the failure."""

    usage: Usage
    prompt_version: str | None
    participant_version: int | None
    output: ParticipantOutput | None = None
    error_reason: str | None = None
    error: str | None = None

    @property
    def failure_summary(self) -> str:
        text = f"Tarefa falhou ({self.error_reason}): {self.error or ''}"
        return text if len(text) <= MAX_SUMMARY_CHARS else text[: MAX_SUMMARY_CHARS - 1] + "…"


class _InvalidOutputError(Exception):
    def __init__(self, message: str, output: JsonObject | None) -> None:
        super().__init__(message)
        self.message = message
        self.output = output


class ParticipantTurn:
    def __init__(
        self,
        *,
        llm: LlmGateway,
        rate_limiter: LlmRateLimiter,
        catalog: CatalogRepository,
        dossier_policy: DossierContextPolicy,
        retriever: DossierRetriever,
        context_builder: ContextBuilder,
        schema_validator: SchemaValidator,
        search_top_k: int,
        call_recorder: CallRecorder | None = None,
        clock: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._llm = llm
        self._limiter = rate_limiter
        # Each dossier search the LLM asks for becomes a call-log row (spec CLT-01).
        self._call_recorder = call_recorder
        self._clock = clock
        self._catalog = catalog
        self._policy = dossier_policy
        self._retriever = retriever
        self._builder = context_builder
        self._schemas = schema_validator
        self._top_k = search_top_k

    async def run(
        self, *, run: Run, step: WorkflowStep, decision: OrchestratorDecision
    ) -> TaskOutcome:
        participant_key = decision.participant_key or ""
        method_key = decision.method_key or ""
        participant = await self._catalog.get_participant(participant_key, tenant_id=run.tenant_id)
        if participant is None or not participant.has_method(method_key):
            return TaskOutcome(
                usage=Usage.zero(),
                prompt_version=None,
                participant_version=participant.version if participant else None,
                error_reason=TaskFailure.PARTICIPANT_UNAVAILABLE,
                error=f"{participant_key}.{method_key} is not available in the catalog",
            )
        method = participant.method(method_key)
        dossier_context = await self._policy.gather(
            query=decision.instructions or "",
            dossier_ids=decision.dossier_ids,
            tenant_id=run.tenant_id,
            uses_dossier=method.uses_dossier,
        )
        context = self._builder.build_participant(
            participant=participant,
            method=method,
            decision=decision,
            dossier_context=dossier_context,
            step_guidance=step.guidance_for(participant.key),
        )
        can_search = (
            method.uses_dossier and bool(decision.dossier_ids) and participant.max_tool_calls > 0
        )
        conversation = _Conversation(
            llm=self._llm,
            limiter=self._limiter,
            retriever=self._retriever,
            search_top_k=self._top_k,
            validate=self._validate,
            run=run,
            participant=participant,
            method=method,
            decision=decision,
            tools=(SEARCH_DOSSIER_TOOL,) if can_search else (),
            call_recorder=self._call_recorder,
            clock=self._clock,
        )
        messages: tuple[LlmMessage, ...] = context.messages
        error = ""
        for _ in range(MAX_OUTPUT_RETRIES + 1):
            try:
                output = await conversation.final_answer(messages)
            except _InvalidOutputError as exc:
                error = exc.message
                messages = (*conversation.messages, *retry_messages(exc.output, error))
                continue
            return TaskOutcome(
                usage=conversation.usage,
                prompt_version=context.prompt_version,
                participant_version=participant.version,
                output=output,
            )
        return TaskOutcome(
            usage=conversation.usage,
            prompt_version=context.prompt_version,
            participant_version=participant.version,
            error_reason=TaskFailure.INVALID_OUTPUT,
            error=error,
        )

    def _validate(self, output: JsonObject | None, method: Method) -> ParticipantOutput:
        if output is None:
            raise _InvalidOutputError("No structured answer was returned.", None)
        try:
            parsed = parse_participant_output(output)
        except ValidationError as exc:
            raise _InvalidOutputError(exc.message, output) from None
        errors = self._schemas.validate(parsed.result, method.output_schema)
        if errors:
            listed = "; ".join(errors[:_MAX_REPORTED_ERRORS])
            raise _InvalidOutputError(
                f"'result' does not match the method schema: {listed}", output
            )
        return parsed


class _Conversation:
    """One participant exchange: tool rounds until a final answer, sharing the search budget
    and the accumulated usage across the retry."""

    def __init__(
        self,
        *,
        llm: LlmGateway,
        limiter: LlmRateLimiter,
        retriever: DossierRetriever,
        search_top_k: int,
        validate: Callable[[JsonObject | None, Method], ParticipantOutput],
        run: Run,
        participant: Participant,
        method: Method,
        decision: OrchestratorDecision,
        tools: tuple[LlmTool, ...],
        call_recorder: CallRecorder | None = None,
        clock: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._call_recorder = call_recorder
        self._clock = clock
        self._llm = llm
        self._limiter = limiter
        self._retriever = retriever
        self._top_k = search_top_k
        self._validate = validate
        self._run = run
        self._participant = participant
        self._method = method
        self._decision = decision
        self._tools = tools
        self._format: LlmResponseFormat = participant_output_format(method.output_schema)
        self.searches_left = participant.max_tool_calls if tools else 0
        self.usage = Usage.zero()
        self.messages: tuple[LlmMessage, ...] = ()
        # The call log's "why" of every call of this exchange (design D-4).
        self._detail = f"passo {run.current_step_index} · {participant.key} · {method.key}"

    async def final_answer(self, messages: tuple[LlmMessage, ...]) -> ParticipantOutput:
        self.messages = messages
        # Each round either spends at least one search or ends; the bound is defensive.
        for _ in range(self._participant.max_tool_calls + 2):
            tools = self._tools if self.searches_left > 0 else ()
            with call_detail(self._detail):
                result = await call_llm(
                    self._llm,
                    self._limiter,
                    LlmRequest(
                        call_role=LlmCallRole.PARTICIPANT,
                        messages=self.messages,
                        response_format=self._format,
                        tools=tools,
                    ),
                )
            self.usage = self.usage + result.usage
            if not result.tool_calls:
                return self._validate(result.output, self._method)
            if not tools:
                raise _InvalidOutputError(
                    "No tools are available now; answer with the structured result.", None
                )
            replies = [await self._answer(call) for call in result.tool_calls]
            self.messages = (
                *self.messages,
                LlmMessage(role=MessageRole.ASSISTANT, content="", tool_calls=result.tool_calls),
                *replies,
            )
        raise _InvalidOutputError("Too many tool rounds without a final answer.", None)

    async def _answer(self, call: ToolCall) -> LlmMessage:
        content = await recorded_tool(
            self._call_recorder, self._clock, call, lambda: self._tool_reply(call)
        )
        return LlmMessage(role=MessageRole.TOOL, content=content, tool_call_id=call.id)

    async def _tool_reply(self, call: ToolCall) -> str:
        if self.searches_left <= 0:
            content = "Limite de buscas atingido. Responda com o resultado final."
        elif call.name != SEARCH_DOSSIER_TOOL_NAME:
            self.searches_left -= 1
            content = f"Ferramenta desconhecida: {call.name}."
        else:
            self.searches_left -= 1
            try:
                query = parse_search_dossier_arguments(call.arguments)
            except ValidationError as exc:
                content = exc.message
            else:
                chunks = await self._retriever.retrieve(
                    query,
                    dossier_ids=self._decision.dossier_ids,
                    tenant_id=self._run.tenant_id,
                    top_k=self._top_k,
                )
                content = render_chunks(chunks) or "Nenhum trecho encontrado."
        return content

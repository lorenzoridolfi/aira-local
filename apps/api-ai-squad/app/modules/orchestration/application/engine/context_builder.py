"""Context engineering for the orchestrator and the participants (FONTE §6, §12).

Orchestrator context, in this order: the fixed system template; the current step (goal and
completion criteria); the catalog of the methods allowed in this step only; the run input;
the run dossiers (id and name, never their content); the summaries of the finished steps;
and how many delegations the step has left. The first three blocks plus input and dossiers
go in messages that do not change between turns of the same step, so the provider can cache
the prefix; history and remaining delegations go last.

Only the history is ever cut, oldest entries first: first to ``history_max_chars`` and then,
if a token budget is set, until the estimated prompt fits. The system prompt, the step and
the catalog are never cut.

Participant context: the envelope template with the participant's own system prompt, the
method instructions, the decision instructions and the dossier chunks. Never the
orchestrator history or other participants' outputs.

User- and document-provided text is delimited (``<entrada>``, ``<trecho>``) and escaped so
it cannot close the delimiter and pose as instructions.
"""

import json
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from math import ceil
from string import Template

from app.modules.orchestration.application.engine.dossier_policy import DossierContext
from app.modules.orchestration.application.engine.prompt_files import (
    ORCHESTRATOR_SYSTEM_PROMPT,
    PARTICIPANT_ENVELOPE_PROMPT,
)
from app.modules.orchestration.application.ports.outbound.dossiers import (
    DossierSummary,
    RetrievedChunk,
)
from app.modules.orchestration.application.ports.outbound.llm import LlmMessage, MessageRole
from app.modules.orchestration.application.ports.outbound.prompts import PromptRepository
from app.modules.orchestration.domain.catalog import Method, Participant
from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.human import HumanRequest, HumanRequestStatus
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Run
from app.modules.orchestration.domain.step import RunStep, StepKind
from app.modules.orchestration.domain.workflow import (
    HumanReview,
    MethodRef,
    Workflow,
    WorkflowStep,
)
from app.shared.domain.errors import ValidationError
from app.shared.domain.ids import EntityId

_NON_DELEGATING_ACTIONS = "ADVANCE_STEP, REQUEST_HUMAN ou FINISH"

# MAP-4: ``squad_phase.hitl`` is only a signal; the engine never forces a pause.
_HUMAN_REVIEW_SIGNAL: dict[HumanReview, str] = {
    HumanReview.MANUAL: (
        "esta etapa admite revisão humana; use REQUEST_HUMAN se uma decisão relevante "
        "depender de validação de uma pessoa."
    ),
    HumanReview.ALWAYS: (
        "esta etapa pede revisão humana; antes de ADVANCE_STEP, confirme o resultado com "
        "REQUEST_HUMAN se isso ainda não foi feito nesta etapa."
    ),
}


def estimate_tokens(text: str) -> int:
    """Rough token estimate: one token per four characters (decision TD-6)."""
    return ceil(len(text) / 4)


def _messages_tokens(messages: Iterable[LlmMessage]) -> int:
    return estimate_tokens("\n".join(message.content for message in messages))


def _escape_text(text: str) -> str:
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _escape_attr(text: str) -> str:
    return _escape_text(text).replace('"', "&quot;")


@dataclass(frozen=True, slots=True)
class BuiltContext:
    messages: tuple[LlmMessage, ...]
    prompt_version: str
    estimated_tokens: int
    omitted_history_entries: int = 0


@dataclass(frozen=True, slots=True)
class CatalogEntry:
    """One method the orchestrator may delegate in the current step."""

    ref: MethodRef
    participant_name: str
    participant_description: str
    method_name: str
    method_description: str


def catalog_for_step(step: WorkflowStep, participants: Sequence[Participant]) -> list[CatalogEntry]:
    """The allowed methods of ``step`` that exist in ``participants``, sorted by reference.

    A pair whose participant or method is not in the catalog is left out: the orchestrator
    must never be offered something the engine cannot run.
    """
    by_key = {participant.key: participant for participant in participants}
    entries: list[CatalogEntry] = []
    for ref in sorted(step.allowed_methods):
        participant = by_key.get(ref.participant_key)
        if participant is None or not participant.has_method(ref.method_key):
            continue
        method = participant.method(ref.method_key)
        entries.append(
            CatalogEntry(
                ref=ref,
                participant_name=participant.name,
                participant_description=participant.description,
                method_name=method.name,
                method_description=method.description,
            )
        )
    return entries


def render_chunks(chunks: Iterable[RetrievedChunk]) -> str:
    """Dossier chunks wrapped in ``<trecho>`` delimiters, with content and attributes escaped."""
    rendered = [
        (
            f'<trecho id="{_escape_attr(chunk.chunk_id)}" dossie="{chunk.dossier_id}" '
            f'secao="{_escape_attr(" > ".join(chunk.section_path))}">\n'
            f"{_escape_text(chunk.content)}\n</trecho>"
        )
        for chunk in chunks
    ]
    return "\n".join(rendered)


def retry_messages(previous_output: JsonObject | None, error: str) -> tuple[LlmMessage, ...]:
    """Messages appended to a request whose answer was rejected, so the model can fix it."""
    correction = LlmMessage(
        role=MessageRole.USER,
        content=(
            f"A resposta anterior foi rejeitada: {error}\n"
            "Corrija o problema e responda novamente no formato estruturado."
        ),
    )
    if previous_output is None:
        return (correction,)
    previous = LlmMessage(
        role=MessageRole.ASSISTANT, content=json.dumps(previous_output, ensure_ascii=False)
    )
    return (previous, correction)


class ContextBuilder:
    def __init__(
        self,
        prompts: PromptRepository,
        *,
        history_max_chars: int,
        max_input_tokens: int | None = None,
    ) -> None:
        if history_max_chars < 1:
            raise ValidationError("history_max_chars must be >= 1")
        if max_input_tokens is not None and max_input_tokens < 1:
            raise ValidationError("max_input_tokens must be >= 1")
        self._prompts = prompts
        self._history_max_chars = history_max_chars
        self._max_input_tokens = max_input_tokens

    # --- orchestrator -----------------------------------------------------------------------

    def build_orchestrator(
        self,
        *,
        run: Run,
        workflow: Workflow,
        participants: Sequence[Participant],
        dossiers: Sequence[DossierSummary],
        steps: Sequence[RunStep],
        human_requests: Sequence[HumanRequest],
        delegations_used: int,
    ) -> BuiltContext:
        template = self._prompts.get(ORCHESTRATOR_SYSTEM_PROMPT)
        step = workflow.step_at(run.current_step_index)
        stable = (
            LlmMessage(role=MessageRole.SYSTEM, content=template.text),
            LlmMessage(
                role=MessageRole.USER,
                content=self._stable_block(run, workflow, step, participants, dossiers),
            ),
        )
        remaining = max(0, step.max_delegations - delegations_used)
        entries = self._history_entries(steps, human_requests)
        kept = self._fit_to_chars(entries)
        dynamic = self._dynamic_message(kept, omitted=len(entries) - len(kept), remaining=remaining)
        if self._max_input_tokens is not None:
            while kept and _messages_tokens((*stable, dynamic)) > self._max_input_tokens:
                kept = kept[1:]
                dynamic = self._dynamic_message(
                    kept, omitted=len(entries) - len(kept), remaining=remaining
                )
        messages = (*stable, dynamic)
        return BuiltContext(
            messages=messages,
            prompt_version=template.id,
            estimated_tokens=_messages_tokens(messages),
            omitted_history_entries=len(entries) - len(kept),
        )

    def _stable_block(
        self,
        run: Run,
        workflow: Workflow,
        step: WorkflowStep,
        participants: Sequence[Participant],
        dossiers: Sequence[DossierSummary],
    ) -> str:
        catalog = catalog_for_step(step, participants)
        if catalog:
            catalog_lines = "\n".join(
                f"- {entry.ref}: {entry.participant_name} — {entry.participant_description}. "
                f"Método {entry.method_name}: {entry.method_description}"
                for entry in catalog
            )
        else:
            catalog_lines = (
                "Nenhum método disponível nesta etapa: use " + _NON_DELEGATING_ACTIONS + "."
            )
        if dossiers:
            dossier_lines = "\n".join(
                f"- id={dossier.id}: {_escape_text(dossier.name)}" for dossier in dossiers
            )
        else:
            dossier_lines = "Nenhum dossiê neste run."
        run_input = _escape_text(
            json.dumps(run.input, ensure_ascii=False, indent=2, sort_keys=True)
        )
        guidance = self._step_guidance(step, catalog)
        return (
            f"## Etapa atual: {step.name} [{step.key}] "
            f"({run.current_step_index + 1} de {workflow.step_count})\n"
            f"Objetivo: {step.goal}\n"
            f"Critério de conclusão: {step.completion_criteria}\n"
            f"{guidance}\n"
            f"## Catálogo de métodos permitidos nesta etapa\n{catalog_lines}\n\n"
            f"## Entrada do run\n<entrada>\n{run_input}\n</entrada>\n\n"
            f"## Dossiês do run\n{dossier_lines}"
        )

    @staticmethod
    def _step_guidance(step: WorkflowStep, catalog: Sequence[CatalogEntry]) -> str:
        """Orchestrator guidance, per-participant guidance (only for participants offered in
        this step) and the human-review signal (MAP-2, MAP-4). Empty lines are omitted."""
        lines: list[str] = []
        if step.orchestrator_guidance:
            lines.append(f"Orientação para o orquestrador: {step.orchestrator_guidance}")
        offered = sorted({entry.ref.participant_key for entry in catalog})
        per_participant = [
            f"- {key}: {text}" for key in offered if (text := step.guidance_for(key)) is not None
        ]
        if per_participant:
            lines.append("Orientação por participante nesta etapa:")
            lines.extend(per_participant)
        review = _HUMAN_REVIEW_SIGNAL.get(step.human_review)
        if review:
            lines.append(f"Revisão humana: {review}")
        return "\n".join(lines) + ("\n" if lines else "")

    def _history_entries(
        self, steps: Sequence[RunStep], human_requests: Sequence[HumanRequest]
    ) -> list[str]:
        answers: dict[EntityId, list[HumanRequest]] = {}
        for request in human_requests:
            if request.status is HumanRequestStatus.ANSWERED:
                answers.setdefault(request.step_id, []).append(request)
        finished = sorted((s for s in steps if s.is_finished), key=lambda s: s.sequence)
        return [self._render_step(step, answers.get(step.id, [])) for step in finished]

    @staticmethod
    def _render_step(step: RunStep, answers: Sequence[HumanRequest]) -> str:
        summary = _escape_text(step.result_summary or "(sem resumo)")
        if step.kind is StepKind.TASK:
            head = (
                f"#{step.sequence} [tarefa {step.participant_key}.{step.method_key} | "
                f"etapa {step.workflow_step_key}] {step.status}"
            )
        else:
            action = ""
            decision = step.decision
            if decision is not None:
                action = f" {decision.action}"
                if decision.action is DecisionAction.DELEGATE and decision.method_ref:
                    action += f" {decision.method_ref}"
            head = f"#{step.sequence} [orquestração | etapa {step.workflow_step_key}] {step.status}"
            head += action
        lines = [f"{head} — {summary}"]
        for request in answers:
            lines.append(f"   Pergunta ao humano: {_escape_text(request.question)}")
            lines.append(f"   Resposta: {_escape_text(request.answer or '')}")
        return "\n".join(lines)

    def _fit_to_chars(self, entries: list[str]) -> list[str]:
        """The newest entries whose total length fits ``history_max_chars``."""
        kept: list[str] = []
        used = 0
        for entry in reversed(entries):
            used += len(entry) + 1
            if used > self._history_max_chars:
                break
            kept.append(entry)
        kept.reverse()
        return kept

    @staticmethod
    def _dynamic_message(entries: Sequence[str], *, omitted: int, remaining: int) -> LlmMessage:
        parts = ["## Histórico dos passos"]
        if omitted:
            parts.append(f"({omitted} passo(s) anterior(es) omitido(s) por limite de contexto.)")
        if entries:
            parts.extend(entries)
        elif not omitted:
            parts.append("Nenhum passo executado ainda.")
        parts.append("")
        parts.append(f"Delegações restantes nesta etapa: {remaining}.")
        if remaining == 0:
            parts.append(f"Ações válidas agora: {_NON_DELEGATING_ACTIONS}.")
        return LlmMessage(role=MessageRole.USER, content="\n".join(parts))

    # --- participant ------------------------------------------------------------------------

    def build_participant(
        self,
        *,
        participant: Participant,
        method: Method,
        decision: OrchestratorDecision,
        dossier_context: DossierContext,
        step_guidance: str | None = None,
    ) -> BuiltContext:
        """``step_guidance`` is the current step's guidance for this participant (MAP-2)."""
        template = self._prompts.get(PARTICIPANT_ENVELOPE_PROMPT)
        system = Template(template.text).substitute(
            participant_name=participant.name,
            participant_system_prompt=participant.system_prompt,
        )
        if dossier_context.chunks:
            note = (
                "Você recebeu o dossiê completo desta tarefa."
                if dossier_context.full
                else "Trechos recuperados para esta tarefa; use search_dossier se precisar de mais."
            )
            dossier_block = f"{note}\n{render_chunks(dossier_context.chunks)}"
        else:
            dossier_block = "Nenhum trecho de dossiê foi fornecido para esta tarefa."
        user = (
            f"## Método: {method.name}\n{method.instructions or '(sem instruções adicionais)'}\n\n"
            + (f"## Orientação da etapa\n{step_guidance}\n\n" if step_guidance else "")
            + f"## Tarefa\n{decision.instructions or ''}\n\n"
            f"## Trechos de dossiê\n{dossier_block}"
        )
        messages = (
            LlmMessage(role=MessageRole.SYSTEM, content=system),
            LlmMessage(role=MessageRole.USER, content=user),
        )
        return BuiltContext(
            messages=messages,
            prompt_version=template.id,
            estimated_tokens=_messages_tokens(messages),
        )

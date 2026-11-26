"""The prompts of the phase convocation (CONV-01, CONV-16): system and user. A rejected
answer is retried with the loop engine's ``retry_messages``.

The system is the session orchestrator's own system (title, language, common context,
posture) followed by the convocation rules and, when the squad declares it, the strategic
block: what only the orchestrator sees (vault ``arquitetura`` §7). The user lists the phase,
its per-role guidance and each candidate with its repertoire. Templates live in
``engine/prompts/convene/`` (:func:`convene_prompt_repository`).
"""

from collections.abc import Sequence
from string import Template

from app.modules.orchestration.application.engine.phases.prompts import (
    RenderedPrompt,
    SessionPromptBuilder,
    with_context,
)
from app.modules.orchestration.application.engine.prompt_files import convene_prompt_repository
from app.modules.orchestration.application.ports.outbound.prompts import PromptRepository
from app.modules.orchestration.domain.convocation import Candidate
from app.modules.orchestration.domain.session_plan import PhaseSpec, SessionPlan, StrategicContext

# Labels of the strategic block and of the user prompt (one line each, in this order).
_STRATEGIC_LABELS = (
    ("context_strategic", "Contexto estratégico"),
    ("goal", "Objetivo maior"),
    ("decision", "Decisão a apoiar"),
    ("truth", "O que precisa ser verdade ao final"),
)
NO_PRIOR = "(nenhuma fase anterior)"
NO_METHODS = "(sem métodos no repertório)"
ROLE_TASKS_HEADING = "Orientação da fase por papel (vence a tarefa acima para esse papel):"


class ConvenePromptBuilder:
    """Renders the convocation prompts; no file IO after construction."""

    def __init__(self, *, prompts: PromptRepository, session: SessionPromptBuilder) -> None:
        self._prompts = prompts
        self._session = session

    def system(self, plan: SessionPlan) -> RenderedPrompt:
        base = self._session.orchestrator_system(plan)
        used: list[str] = list(base.versions)
        text = base.text + self._render(used, "convene_system")
        lines = strategic_lines(plan.strategic)
        if lines:
            text += self._render(used, "convene_strategic", lines=lines)
        return RenderedPrompt(text=text, versions=tuple(used))

    def user(
        self,
        *,
        challenge: str,
        phase: PhaseSpec,
        candidates: Sequence[Candidate],
        prior: str,
        added_context: str = "",
    ) -> RenderedPrompt:
        # The task every lens gets without an authored one (the engine reads no whole-phase
        # task: ``PhaseSpec.task_for`` per seat, else the primitive's generic task).
        task, generic_id = self._session.generic_lens_task(phase)
        used: list[str] = [generic_id]
        text = self._render(
            used,
            "convene_user",
            challenge=challenge.strip(),
            phase_name=phase.name,
            primitive=phase.primitive or "-",
            task=task.strip(),
            role_tasks=role_tasks_block(candidates),
            candidates=candidates_block(candidates),
            prior=with_context(prior.strip() or NO_PRIOR, added_context),
        )
        return RenderedPrompt(text=text, versions=tuple(used))

    def _render(self, used: list[str], name: str, **values: str) -> str:
        template = self._prompts.get(name)
        if template.id not in used:
            used.append(template.id)
        return Template(template.text).substitute(values)


def build_convene_prompt_builder(
    session: SessionPromptBuilder, *, prompts: PromptRepository | None = None
) -> ConvenePromptBuilder:
    """The builder over the packaged convocation prompts (the composition helper)."""
    return ConvenePromptBuilder(
        prompts=prompts if prompts is not None else convene_prompt_repository(), session=session
    )


def strategic_lines(strategic: StrategicContext) -> str:
    """One labeled line per declared field; ``""`` when the squad declares none."""
    return "\n".join(
        f"{label}: {getattr(strategic, field)}"
        for field, label in _STRATEGIC_LABELS
        if getattr(strategic, field)
    )


def role_tasks_block(candidates: Sequence[Candidate]) -> str:
    """The authored task of each candidate (``Candidate.role_task``, from
    ``PhaseSpec.task_for``), or ``""`` when none has one."""
    lines = [f"- {c.key}: {c.role_task}" for c in candidates if c.role_task.strip()]
    return f"\n{ROLE_TASKS_HEADING}\n" + "\n".join(lines) + "\n" if lines else ""


def candidates_block(candidates: Sequence[Candidate]) -> str:
    return "\n\n".join(_candidate_block(c) for c in candidates)


def _candidate_block(candidate: Candidate) -> str:
    head = f"### assento: {candidate.key} · {candidate.name} (papel: {candidate.role_id})"
    if candidate.archetype:
        head += f" (arquétipo: {candidate.archetype})"
    lines = [head]
    if candidate.description:
        lines.append(f"Descrição: {candidate.description}")
    lines.append("Repertório:")
    if not candidate.methods:
        lines.append(NO_METHODS)
    for method in candidate.methods:
        parts = [f"- `{method.slug}`"]
        if method.purpose:
            parts.append(f"para quê: {method.purpose}")
        if method.modes:
            parts.append(f"modos: {', '.join(method.modes)}")
        if method.description:
            parts.append(method.description)
        lines.append(" · ".join(parts))
    return "\n".join(lines)


__all__ = [
    "ConvenePromptBuilder",
    "build_convene_prompt_builder",
    "candidates_block",
    "role_tasks_block",
    "strategic_lines",
]

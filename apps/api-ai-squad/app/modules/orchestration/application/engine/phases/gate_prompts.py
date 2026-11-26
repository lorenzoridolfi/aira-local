"""The prompt of the gate question: what the orchestrator gets when a phase stops.

The system is the session orchestrator's own (as the legacy ``_orch_call``); the user is the
legacy ``_GATE_QUESTION_USER``: the phase's authored guidance (when it has one), the challenge
and the record the phase just closed, capped like a consolidation section. The template lives in
``engine/prompts/gate/`` (:func:`gate_prompt_repository`).
"""

from string import Template

from app.modules.orchestration.application.engine.phases.prompts import (
    RenderedPrompt,
    SessionPromptBuilder,
)
from app.modules.orchestration.application.engine.prompt_files import gate_prompt_repository
from app.modules.orchestration.application.ports.outbound.prompts import PromptRepository
from app.modules.orchestration.domain.session_plan import PhaseSpec, SessionPlan
from app.modules.orchestration.domain.session_text import cap

GATE_QUESTION_PROMPT = "gate_question"
#: Output ceiling of the question (the legacy ``max_tokens=600``).
GATE_QUESTION_MAX_TOKENS = 600


class GatePromptBuilder:
    """Renders the gate question prompts; no file IO after construction."""

    def __init__(self, *, prompts: PromptRepository, session: SessionPromptBuilder) -> None:
        self._prompts = prompts
        self._session = session

    def system(self, plan: SessionPlan) -> RenderedPrompt:
        return self._session.orchestrator_system(plan)

    def user(self, *, challenge: str, phase: PhaseSpec, kind: str, artifact: str) -> RenderedPrompt:
        template = self._prompts.get(GATE_QUESTION_PROMPT)
        guidance = phase.orchestrator_task(auto=False)
        text = Template(template.text).substitute(
            conducao=f"Condução desta fase: {guidance}\n" if guidance else "",
            challenge=challenge,
            fase=phase.name or phase.key,
            marco=kind,
            artefato=cap(artifact, self._session.config.orch_section_max_chars),
        )
        return RenderedPrompt(text=text, versions=(template.id,))


def build_gate_prompt_builder(session: SessionPromptBuilder) -> GatePromptBuilder:
    return GatePromptBuilder(prompts=gate_prompt_repository(), session=session)


__all__ = [
    "GATE_QUESTION_MAX_TOKENS",
    "GATE_QUESTION_PROMPT",
    "GatePromptBuilder",
    "build_gate_prompt_builder",
]

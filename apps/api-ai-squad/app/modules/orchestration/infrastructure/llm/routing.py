"""Per-call routing shared by the Azure adapters: deployment, reasoning effort and temperature.

- Deciding roles (orchestrator, authoring, triage) run on the orchestrator's deployment.
- Run-output roles (wave 2: synthesis, judge, chat) run on the orchestrator's deployment too,
  unless ``model_id`` names another model (the judge's ``quality_gate_judge_model``, QG-04),
  which runs on ``LLM_MODEL`` when it is set, else as the deployment.
- Participants always run on the participant deployment: ``expert_version.model`` is never
  read (MAP-3).

The temperature goes only when the request sets one AND the model is not a reasoning model:
gpt-5 and the o-series reject it with a 400, and the v2 provider drops it the same way
(``llm/provider.py`` ``is_reasoning_model``).
"""

import re
from typing import TYPE_CHECKING

from app.modules.orchestration.application.ports.outbound.llm import LlmCallRole, LlmRequest

if TYPE_CHECKING:  # the config lives in the SDK adapter, which imports this module
    from app.modules.orchestration.infrastructure.llm.azure_openai import AzureOpenAiConfig

#: Roles that decide (not answer as a catalog agent): the orchestrator's deployment and effort.
DECIDING_ROLES = frozenset({LlmCallRole.ORCHESTRATOR, LlmCallRole.AUTHORING, LlmCallRole.TRIAGE})

# At the start of the name or after a gateway prefix (LiteLLM alias ``aira-gpt-5.4``,
# ``azure/gpt-5.4``).
_REASONING_MODEL = re.compile(r"(?:^|[-/])(?:o1|o3|o4|gpt-5)")


def resolve_deployment(config: "AzureOpenAiConfig", request: LlmRequest) -> str:
    """The Azure deployment that serves ``request``."""
    if request.call_role in DECIDING_ROLES:
        return config.orchestrator_deployment
    if request.call_role is LlmCallRole.PARTICIPANT:
        return config.participant_deployment
    if request.model_id is None:
        return config.orchestrator_deployment
    return config.named_model_deployment or request.model_id


def reasoning_effort(config: "AzureOpenAiConfig", role: LlmCallRole) -> str | None:
    """Participants use the participant effort; every other role the orchestrator's."""
    if role is LlmCallRole.PARTICIPANT:
        return config.participant_reasoning_effort
    return config.orchestrator_reasoning_effort


def is_reasoning_model(model: str) -> bool:
    """True for reasoning models (o1/o3/o4/gpt-5), which reject ``temperature`` (v2 rule)."""
    return _REASONING_MODEL.search(model.lower()) is not None


def temperature_for(request: LlmRequest, deployment: str) -> float | None:
    """The temperature to send, or ``None`` to leave the parameter out."""
    if request.temperature is None or is_reasoning_model(deployment):
        return None
    return request.temperature

"""Smoke test against the real Azure OpenAI deployment (``-m external``, off by default).

Needs ``AZURE_OPENAI_ENDPOINT``, ``AZURE_OPENAI_API_VERSION``, ``AZURE_OPENAI_API_KEY`` and
``AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT`` in the environment of the run.
"""

import os

import pytest

from app.modules.orchestration.application.engine.schemas import ORCHESTRATOR_DECISION_FORMAT
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmMessage,
    LlmRequest,
    MessageRole,
)
from app.modules.orchestration.infrastructure.llm.azure_openai import (
    AzureOpenAiConfig,
    AzureOpenAiLlmGateway,
)
from app.modules.orchestration.infrastructure.llm.pricing import PriceTable

pytestmark = pytest.mark.external

_REQUIRED = (
    "AZURE_OPENAI_ENDPOINT",
    "AZURE_OPENAI_API_VERSION",
    "AZURE_OPENAI_API_KEY",
    "AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT",
)


async def test_structured_decision_from_the_real_deployment() -> None:
    env = {name: os.environ.get(name) for name in _REQUIRED}
    missing = [name for name, value in env.items() if not value]
    if missing:
        pytest.skip(f"missing {', '.join(missing)}")
    key = env["AZURE_OPENAI_API_KEY"] or ""

    async def api_key() -> str:
        return key

    deployment = env["AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT"] or ""
    gateway = AzureOpenAiLlmGateway(
        AzureOpenAiConfig(
            endpoint=env["AZURE_OPENAI_ENDPOINT"] or "",
            api_version=env["AZURE_OPENAI_API_VERSION"] or "",
            orchestrator_deployment=deployment,
            participant_deployment=deployment,
            use_responses=os.environ.get("AZURE_OPENAI_USE_RESPONSES", "true") != "false",
        ),
        api_key=api_key,
        pricing=PriceTable({}),
    )
    try:
        result = await gateway.complete(
            LlmRequest(
                call_role=LlmCallRole.ORCHESTRATOR,
                messages=(
                    LlmMessage(role=MessageRole.SYSTEM, content="Responda com FINISH."),
                    LlmMessage(role=MessageRole.USER, content="Encerre o run."),
                ),
                response_format=ORCHESTRATOR_DECISION_FORMAT,
            )
        )
    finally:
        await gateway.aclose()
    assert result.output is not None
    assert result.output["action"] in {"FINISH", "ADVANCE_STEP"}
    assert result.usage.input_tokens > 0

"""Smoke test of the LangChain client against the real Azure OpenAI deployment (LG-40).

``-m external``, off by default. Needs ``AZURE_OPENAI_ENDPOINT``, ``AZURE_OPENAI_API_VERSION``,
``AZURE_OPENAI_API_KEY`` and ``AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT`` in the environment.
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
from app.modules.orchestration.infrastructure.llm.azure_openai import AzureOpenAiConfig
from app.modules.orchestration.infrastructure.llm.langchain_azure import (
    LangChainAzureLlmGateway,
)
from app.modules.orchestration.infrastructure.llm.pricing import PriceTable

pytestmark = pytest.mark.external

_REQUIRED = (
    "AZURE_OPENAI_ENDPOINT",
    "AZURE_OPENAI_API_VERSION",
    "AZURE_OPENAI_API_KEY",
    "AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT",
)


async def test_structured_decision_from_the_real_deployment_via_langchain() -> None:
    env = {name: os.environ.get(name) for name in _REQUIRED}
    missing = [name for name, value in env.items() if not value]
    if missing:
        pytest.skip(f"missing {', '.join(missing)}")
    key = env["AZURE_OPENAI_API_KEY"] or ""

    async def api_key() -> str:
        return key

    deployment = env["AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT"] or ""
    gateway = LangChainAzureLlmGateway(
        AzureOpenAiConfig(
            endpoint=env["AZURE_OPENAI_ENDPOINT"] or "",
            api_version=env["AZURE_OPENAI_API_VERSION"] or "",
            orchestrator_deployment=deployment,
            participant_deployment=deployment,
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

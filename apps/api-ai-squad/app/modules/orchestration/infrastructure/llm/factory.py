"""Selects the ``LlmGateway`` by ``LLM_PROVIDER`` (``azure_openai`` | ``litellm`` | ``fake``) and,
for Azure, the client by ``LLM_CLIENT`` (``sdk`` | ``langchain``, LG-40). LiteLLM is SDK only.

Receives plain values from the composition root: infrastructure never imports ``Settings``.
"""

from app.modules.orchestration.application.ports.outbound.llm import LlmGateway
from app.modules.orchestration.infrastructure.llm.azure_openai import (
    ApiKeyProvider,
    AzureOpenAiConfig,
    AzureOpenAiLlmGateway,
)
from app.modules.orchestration.infrastructure.llm.fake_gateway import DeterministicFakeLlmGateway
from app.modules.orchestration.infrastructure.llm.litellm import LiteLlmConfig, LiteLlmGateway
from app.modules.orchestration.infrastructure.llm.pricing import PriceTable

AZURE_OPENAI = "azure_openai"
LITELLM = "litellm"
FAKE = "fake"

CLIENT_SDK = "sdk"
CLIENT_LANGCHAIN = "langchain"


def build_llm_gateway(
    provider: str,
    *,
    azure: AzureOpenAiConfig | None = None,
    litellm: LiteLlmConfig | None = None,
    api_key: ApiKeyProvider | None = None,
    pricing: PriceTable | None = None,
    client: str = CLIENT_SDK,
) -> LlmGateway:
    if provider == FAKE:
        return DeterministicFakeLlmGateway()
    if provider == AZURE_OPENAI:
        if azure is None or api_key is None:
            raise ValueError("azure_openai provider requires its configuration and an API key")
        prices = pricing or PriceTable({})
        if client == CLIENT_SDK:
            return AzureOpenAiLlmGateway(azure, api_key=api_key, pricing=prices)
        if client == CLIENT_LANGCHAIN:
            # Imported only when selected: LangChain is not loaded on the default SDK path.
            from app.modules.orchestration.infrastructure.llm.langchain_azure import (  # noqa: PLC0415
                LangChainAzureLlmGateway,
            )

            return LangChainAzureLlmGateway(azure, api_key=api_key, pricing=prices)
        raise ValueError(f"unknown LLM client: {client!r}")
    if provider == LITELLM:
        if litellm is None or api_key is None:
            raise ValueError("litellm provider requires its configuration and an API key")
        return LiteLlmGateway(
            litellm.as_gateway_config(), api_key=api_key, pricing=pricing or PriceTable({})
        )
    raise ValueError(f"unknown LLM provider: {provider!r}")

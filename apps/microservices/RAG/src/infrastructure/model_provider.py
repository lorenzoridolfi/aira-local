"""Construct chat models at the provider boundary, not inside consumers."""

from langchain_core.language_models import BaseChatModel
from langchain_openai import AzureChatOpenAI, ChatOpenAI

from domain.rag_and_graph import UnsupportedCapability
from infrastructure.configuration import CrewConfiguration


def create_chat_model(
    configuration: CrewConfiguration, *, model_name: str | None = None
) -> BaseChatModel:
    """Build a supported chat provider using explicit parameters and vault mappings.

    Args:
        configuration: Validated provider selection and credential paths.
        model_name: Explicit participant model override, when required.

    Returns:
        Uninvoked chat model with retries disabled.

    Raises:
        UnsupportedCapability: The provider has no implementation.
    """
    provider = configuration.model.provider
    if provider not in {"azure_openai", "openai"}:
        raise UnsupportedCapability(f"Unsupported model provider: {provider}")
    credentials = configuration.credentials.read()
    name = configuration.model.name if model_name is None else model_name
    if not name.strip():
        raise ValueError("Model name must not be blank.")
    if provider == "azure_openai":
        return AzureChatOpenAI(
            api_key=credentials["api_key"],
            azure_endpoint=credentials["endpoint"],
            api_version=credentials["api_version"],
            azure_deployment=name,
            timeout=configuration.model.timeout_seconds,
            temperature=0,
            max_retries=0,
        )
    return ChatOpenAI(
        api_key=credentials["api_key"],
        base_url=credentials["endpoint"],
        model=name,
        timeout=configuration.model.timeout_seconds,
        temperature=0,
        max_retries=0,
    )

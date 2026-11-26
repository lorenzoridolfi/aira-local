"""``LlmGateway`` over the LiteLLM proxy (the infra team's AI gateway), OpenAI-compatible.

The proxy already routes, translates and retries per model, so it is called with the plain
``openai`` SDK pointed at ``base_url`` — not the LiteLLM SDK. Everything else (strict
structured output, tools, throttling retries, usage and cost) is the Azure adapter's.
Deployments are the gateway's aliases (e.g. ``aira-gpt-5.4``).
"""

from dataclasses import dataclass
from typing import Any

import httpx2
from openai import AsyncOpenAI

from app.modules.orchestration.infrastructure.llm.azure_openai import (
    ApiKeyProvider,
    AzureOpenAiConfig,
    AzureOpenAiLlmGateway,
)

# OpenTelemetry GenAI semantic conventions have no name for a proxy: the gateway's own.
GEN_AI_SYSTEM = "litellm"


@dataclass(frozen=True, slots=True)
class LiteLlmConfig:
    base_url: str
    orchestrator_model: str
    participant_model: str
    use_responses: bool = False
    api_version: str | None = None
    """Azure ``api-version`` the proxy forwards, sent as ``api_version`` in every body: with
    tools the proxy calls Azure's Responses API, which the model group's own (older) version
    rejects with a 400. ``None`` leaves the gateway's version."""
    orchestrator_reasoning_effort: str | None = None
    participant_reasoning_effort: str | None = None
    timeout_seconds: float = 120.0
    max_retries: int = 3
    log_payloads: bool = False

    def as_gateway_config(self) -> AzureOpenAiConfig:
        """The shape the shared adapter routes on; ``api_version`` goes in the body, not in
        the URL (:meth:`LiteLlmGateway._extra_body`)."""
        return AzureOpenAiConfig(
            endpoint=self.base_url,
            api_version=self.api_version or "",
            orchestrator_deployment=self.orchestrator_model,
            participant_deployment=self.participant_model,
            use_responses=self.use_responses,
            orchestrator_reasoning_effort=self.orchestrator_reasoning_effort,
            participant_reasoning_effort=self.participant_reasoning_effort,
            timeout_seconds=self.timeout_seconds,
            max_retries=self.max_retries,
            log_payloads=self.log_payloads,
        )


class LiteLlmGateway(AzureOpenAiLlmGateway):
    """Built with :meth:`LiteLlmConfig.as_gateway_config`; only the client differs."""

    gen_ai_system = GEN_AI_SYSTEM

    def _build_client(
        self,
        config: AzureOpenAiConfig,
        api_key: ApiKeyProvider,
        http_client: httpx2.AsyncClient | None,
    ) -> AsyncOpenAI:
        return AsyncOpenAI(
            base_url=config.endpoint,
            api_key=api_key,
            max_retries=0,
            timeout=config.timeout_seconds,
            http_client=http_client,
        )

    def _extra_body(self) -> dict[str, Any] | None:
        version = self._config.api_version
        return {"api_version": version} if version else None

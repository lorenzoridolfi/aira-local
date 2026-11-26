"""
llm_provider — resolução do client/model LLM (OpenAI ou Azure OpenAI).

Versão simplificada, para uso em Lambda, de
`apps/api-personas-sinteticas-quali/infra/llm_client.py::get_llm_provider`:

- Sem `Depends`/`HTTPException` do FastAPI (não há contexto HTTP na Lambda) —
  configuração ausente levanta `RuntimeError`.
- Lê `LLM_PROVIDER`/`LLM_MODEL`/`OPENAI_API_KEY`/`AZURE_OPENAI_*` direto de
  `os.environ`, em vez de `config.py` (que faz bootstrap via Secret Manager/
  `.env`, específico do processo FastAPI da api-personas).
- Sem `db.get_setting(...)`: as lambdas de persona não acessam Postgres (ver
  design.md, Tech Decision "Acesso a dados das lambdas de persona"), então
  `temperature`/`max_tokens`/`top_p` usam os mesmos defaults do original em
  vez de configuração por usuário vinda do banco.
"""
import logging
import os
from dataclasses import dataclass
from typing import Any, Protocol

from openai import AzureOpenAI, OpenAI

logger = logging.getLogger(__name__)


def is_reasoning_model(model: str) -> bool:
    """Returns True for OpenAI reasoning models (o1, o3, o4 families) e gpt-5+, que não suportam temperature."""
    if not model:
        return False
    m = model.lower()
    return m.startswith("o1") or m.startswith("o3") or m.startswith("o4") or m.startswith("gpt-5")


class LLMClientProtocol(Protocol):
    @property
    def chat(self) -> Any: ...


@dataclass
class LLMProvider:
    client: LLMClientProtocol
    model: str
    temperature: float = 0.8
    max_tokens: int = 4096
    top_p: float = 1.0


def _normalize_endpoint(endpoint: str) -> str:
    return endpoint.split("/openai/")[0].rstrip("/") + "/"


def get_llm_provider() -> LLMProvider:
    provider = (os.environ.get("LLM_PROVIDER") or "openai").strip().lower()
    model = os.environ.get("LLM_MODEL", "gpt-4o")
    logger.info("[LLM] provider=%s model=%s", provider, model)

    if provider == "azure":
        api_key = os.environ.get("AZURE_OPENAI_API_KEY", "")
        endpoint = os.environ.get("AZURE_OPENAI_ENDPOINT", "")
        api_version = os.environ.get("AZURE_OPENAI_API_VERSION") or "2024-10-21"
        deployment = model  # nome do deployment vem da mesma env var que o model do OpenAI

        if not api_key:
            raise RuntimeError("Azure API key não configurada (AZURE_OPENAI_API_KEY).")
        if not endpoint:
            raise RuntimeError("Azure endpoint não configurado (AZURE_OPENAI_ENDPOINT).")
        if not deployment:
            raise RuntimeError("Azure deployment não configurado (LLM_MODEL).")

        client = AzureOpenAI(
            api_key=api_key,
            azure_endpoint=_normalize_endpoint(endpoint),
            api_version=api_version,
        )
        return LLMProvider(client=client, model=deployment)

    # openai (default)
    api_key = os.environ.get("OPENAI_API_KEY", "")
    if not api_key:
        raise RuntimeError("OpenAI API key não configurada (OPENAI_API_KEY).")

    client = OpenAI(api_key=api_key)
    return LLMProvider(client=client, model=model)

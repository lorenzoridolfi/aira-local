"""Contrato do cliente LLM que o motor psicográfico exige.

Abstrai OpenAI/Azure e o roteamento reasoning/Responses API. Framework-free: o
structured output é tipado por um TypeVar (`type[T] -> T`), sem importar pydantic
neste port — a validação concreta vive no adapter (adapters/llm).
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal, Optional, Protocol, runtime_checkable


Messages = list[dict[str, Any]]


# --- Motivos de perda de evento de consumo -----------------------------------
# Ficam no PORT, nao no adapter: sao a linguagem compartilhada entre quem perde o
# evento (o adapter do LLM, antes da publicacao) e quem o contabiliza (o sink).
# A string e contrato de quem opera — e chave de contador e valor do campo
# `motivo` no log `usage_event_lost`. Nao renomear sem olhar quem consulta.
MOTIVO_CIRCUITO_ABERTO = "circuito_aberto"
MOTIVO_ERRO_DE_REDE = "erro_de_rede"
MOTIVO_REJEITADO_4XX = "rejeitado_4xx"
MOTIVO_ERRO_5XX = "erro_5xx"
MOTIVO_EXCECAO = "excecao"
MOTIVO_CONTEXTO_AUSENTE = "contexto_ausente"
MOTIVO_USAGE_AUSENTE = "usage_ausente"
MOTIVO_CONTAGEM_AUSENTE = "contagem_de_tokens_ausente"


class RespostaTruncada(RuntimeError):
    """A resposta do modelo foi cortada pelo limite de tokens (`finish_reason=length`).

    Só é levantada por `LLMClient.chat(..., exigir_completa=True)`: quem pede a
    checagem é quem não pode usar texto pela metade (a entrevista por bloco, que
    espera um JSON inteiro). Os demais chamadores seguem recebendo o texto como
    antes. A chamada já foi registrada no log (`personas.llm_call`) e no ledger
    quando a exceção sobe: o custo foi pago.

    `texto` é o que veio cortado — serve para diagnóstico, nunca como resposta.
    """

    def __init__(self, texto: str = "") -> None:
        super().__init__("resposta truncada pelo limite de tokens (finish_reason=length)")
        self.texto = texto


@dataclass(frozen=True)
class LLMCallContext:
    """Identidade e operacao associadas a uma resposta do provedor."""

    tenant_id: str
    user_id: str
    correlation_id: str
    operation: str


@dataclass(frozen=True)
class LLMUsage:
    """Consumo informado pelo provedor para uma unica resposta."""

    event_key: str
    provider_response_id: str | None
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    cached_tokens: int | None
    cache_write_tokens: int | None
    reasoning_tokens: int | None
    total_tokens: int
    occurred_at: datetime


@runtime_checkable
class LLMUsageSink(Protocol):
    """Destino assincrono dos eventos de consumo do LLM."""

    async def publish(self, context: LLMCallContext, usage: LLMUsage) -> None:
        """Publica um evento de consumo."""
        ...

    def registrar_descarte(
        self,
        motivo: str,
        *,
        correlation_id: str = "",
        operation: str = "",
        detalhe: object = "",
    ) -> None:
        """Contabiliza um evento descartado ANTES de virar publicacao.

        Faz parte do contrato porque a contagem e do EVENTO: um consumo perdido
        por falta de contexto de medicao custou token igual e precisa aparecer no
        mesmo lugar que um perdido por rede.
        """
        ...


@runtime_checkable
class LLMClient(Protocol):
    """Contrato das operacoes de texto e structured output usadas pelo dominio."""

    model: str

    async def chat(
        self,
        messages: Messages,
        *,
        temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
        json_mode: bool = False,
        retries: int = 3,
        exigir_completa: bool = False,
    ) -> str: ...

    async def structured[T](
        self,
        messages: Messages,
        response_model: type[T],
        *,
        temperature: Optional[float] = None,
        retries: int = 3,
    ) -> T: ...

    def is_reasoning(self) -> bool: ...


# --- Log de chamadas da LLM (relatorio de uso, PRL-01..06) --------------------

UNSCOPED = "unscoped"
"""``tenant_id`` de uma chamada feita fora de `generation_usage_scope` (PRL-04)."""

OPERACAO_DESCONHECIDA = "unknown"
"""``operation`` de uma chamada feita fora de `llm_operation_scope`."""

LlmCallStatus = Literal["ok", "error"]


@dataclass(frozen=True)
class LlmCallEntry:
    """Uma linha de ``personas.llm_call``: uma ida a rede da LLM, ok ou erro."""

    id: str
    tenant_id: str
    correlation_id: str
    operation: str
    purpose: str
    input: list[Any]
    prompt: str
    request_meta: dict[str, Any]
    status: LlmCallStatus
    created_at: datetime
    model: str | None = None
    output: dict[str, Any] | None = None
    error: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    latency_ms: int | None = None
    user_id: str | None = None
    user_name: str | None = None
    grupo_id: str | None = None
    persona_id: str | None = None
    entrevista_id: str | None = None


@runtime_checkable
class LlmCallLog(Protocol):
    """Destino das linhas do log de chamadas."""

    async def record(self, entry: LlmCallEntry) -> None:
        """Persiste uma chamada. Pode levantar: quem chama loga e segue (fail-open)."""
        ...


def render_prompt(messages: Sequence[Mapping[str, Any]]) -> str:
    """Texto exato enviado a LLM, a partir das mensagens (paridade RL-22 do squad).

    Mensagens na ordem, separadas por uma linha em branco; cada uma com o
    cabecalho ``### <role>`` e o conteudo SEM alteracao (sem strip, sem corte).
    Conteudo nao textual (ex.: lista de partes) vira JSON.
    """
    blocos: list[str] = []
    for message in messages:
        role = str(message.get("role", ""))
        raw = message.get("content")
        if raw is None:
            content = ""
        elif isinstance(raw, str):
            content = raw
        else:
            content = json.dumps(raw, ensure_ascii=False, default=str)
        blocos.append(f"### {role}\n{content}")
    return "\n\n".join(blocos)

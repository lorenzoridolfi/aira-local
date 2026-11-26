"""Gravação do log de chamadas da LLM fora do caminho crítico (PRL-01..05, D-3).

- `montar_entrada` monta a `LlmCallEntry` com a identidade do contexto CORRENTE
  (tenant/usuário/correlação/operação da geração + `LlmCallScope`). Sem contexto de
  geração a linha vai como `tenant_id='unscoped'` — nunca é descartada (PRL-04).
- `LlmCallRecorder` agenda o INSERT numa task (`schedule` não espera), guarda a
  referência forte até terminar e é drenado no shutdown (`drain`). Toda falha vira
  o warning `llm_call_log_failed` com o tipo do erro e NUNCA sobe (PRL-03).

O recorder é um singleton do processo (`dependencies.get_llm_call_recorder`): o
`LLMClient` é criado por request e não teria quem drenasse as tasks pendentes.
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections.abc import Mapping, Sequence
from datetime import datetime, timezone
from typing import Any

from personas_sinteticas_quali.application.llm_usage_context import (
    current_llm_call_scope,
    generation_usage_context,
    llm_operation,
    purpose_for,
)
from personas_sinteticas_quali.ports.llm import (
    OPERACAO_DESCONHECIDA,
    UNSCOPED,
    LlmCallEntry,
    LlmCallLog,
    render_prompt,
)

logger = logging.getLogger("personas_sinteticas_quali.llm_call")

ERRO_MAX_CHARS = 500


def texto_do_erro(exc: BaseException) -> str:
    """``"Classe: mensagem"`` cortado em 500 caracteres (PRL-02)."""
    return f"{type(exc).__name__}: {exc}"[:ERRO_MAX_CHARS]


def _json_seguro(valor: Any) -> Any:
    """Cópia serializável em JSON (o que não for vira `str`)."""
    return json.loads(json.dumps(valor, ensure_ascii=False, default=str))


def montar_entrada(
    messages: Sequence[Mapping[str, Any]],
    *,
    request_meta: dict[str, Any],
    latency_ms: int,
    model: str | None,
    output: dict[str, Any] | None = None,
    exc: BaseException | None = None,
    input_tokens: int | None = None,
    output_tokens: int | None = None,
) -> LlmCallEntry:
    """Uma linha do log com a identidade do contexto corrente.

    Args:
        messages: Mensagens enviadas, na ordem.
        request_meta: Modo da chamada e schema pedido.
        latency_ms: Duração da ida à rede.
        model: Modelo da resposta (ou o pedido, em erro).
        output: ``{"text": ...}`` ou ``{"json": ...}``; ``None`` em erro.
        exc: Exceção do provedor; presente → ``status='error'``.
        input_tokens: Tokens de entrada informados pelo provedor.
        output_tokens: Tokens de saída informados pelo provedor.

    Returns:
        A entrada pronta para o `LlmCallRecorder`.
    """
    geracao = generation_usage_context.get()
    operation = llm_operation.get()
    escopo = current_llm_call_scope()
    entrada = _json_seguro(list(messages))
    return LlmCallEntry(
        id=str(uuid.uuid4()),
        tenant_id=geracao.tenant_id if geracao else UNSCOPED,
        correlation_id=geracao.correlation_id if geracao else "",
        operation=operation or OPERACAO_DESCONHECIDA,
        purpose=purpose_for(operation, escopo.detail if escopo else None),
        input=entrada,
        prompt=render_prompt([m for m in entrada if isinstance(m, Mapping)]),
        request_meta=_json_seguro(request_meta),
        status="error" if exc is not None else "ok",
        created_at=datetime.now(timezone.utc),
        model=model,
        output=None if exc is not None or output is None else _json_seguro(output),
        error=texto_do_erro(exc) if exc is not None else None,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        latency_ms=latency_ms,
        user_id=geracao.user_id if geracao else None,
        user_name=escopo.user_name if escopo else None,
        grupo_id=escopo.grupo_id if escopo else None,
        persona_id=escopo.persona_id if escopo else None,
        entrevista_id=escopo.entrevista_id if escopo else None,
    )


class LlmCallRecorder:
    """Agenda um INSERT por chamada, sem bloquear quem chamou a LLM."""

    def __init__(self, log: LlmCallLog) -> None:
        self._log = log
        self._pendentes: set[asyncio.Task[None]] = set()

    def schedule(self, entry: LlmCallEntry) -> None:
        """Agenda a gravação e retorna na hora. Nunca levanta."""
        coro = self._safe_record(entry)
        try:
            task = asyncio.create_task(coro)
        except Exception as falha:  # sem loop rodando, por exemplo
            coro.close()
            logger.warning("llm_call_log_failed error_type=%s", type(falha).__name__)
            return
        self._pendentes.add(task)
        task.add_done_callback(self._pendentes.discard)

    async def drain(self) -> None:
        """Espera toda gravação agendada (shutdown; testes)."""
        while self._pendentes:
            await asyncio.gather(*self._pendentes, return_exceptions=True)

    async def _safe_record(self, entry: LlmCallEntry) -> None:
        try:
            await self._log.record(entry)
        except Exception as falha:
            # Sem conteúdo no log: o prompt pode ter dado do cliente.
            logger.warning("llm_call_log_failed error_type=%s", type(falha).__name__)

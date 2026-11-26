"""`SqlLlmCallLog`: grava uma linha em `personas.llm_call` por chamada à LLM (D-3).

Uma sessão própria e curta por linha (uma transação por INSERT), fora da Unit of
Work das rotas: a gravação roda numa task agendada pelo `LlmCallRecorder` e não
pode disputar a sessão de quem gerou a chamada.

O Postgres recusa o byte NUL em `text`/`jsonb`; o conteúdo da LLM pode trazê-lo
(escape JSON `\\u0000`), por isso tudo passa por `sem_nul` antes do INSERT.
"""

from __future__ import annotations

from collections.abc import Callable

from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from personas_sinteticas_quali.adapters.persistence.models import LlmCall
from personas_sinteticas_quali.domain.persona_dados import sem_nul
from personas_sinteticas_quali.ports.llm import LlmCallEntry


class SqlLlmCallLog:
    """Implementa o port `LlmCallLog` sobre SQLAlchemy async."""

    def __init__(self, sessionmaker: Callable[[], async_sessionmaker[AsyncSession]]) -> None:
        """Recebe a FÁBRICA do sessionmaker (resolvida só no primeiro INSERT).

        Args:
            sessionmaker: Ex.: `database.get_sessionmaker` — montar o recorder não
                pode exigir settings/banco (ele nasce no primeiro `get_llm`).
        """
        self._sessionmaker = sessionmaker

    async def record(self, entry: LlmCallEntry) -> None:
        """Insere a linha. Levanta em erro de banco (o recorder é fail-open)."""
        valores = {
            "id": entry.id,
            "tenant_id": sem_nul(entry.tenant_id),
            "correlation_id": sem_nul(entry.correlation_id),
            "operation": sem_nul(entry.operation),
            "purpose": sem_nul(entry.purpose),
            "model": sem_nul(entry.model),
            "input": sem_nul(entry.input),
            "prompt": sem_nul(entry.prompt),
            "request_meta": sem_nul(entry.request_meta),
            "output": sem_nul(entry.output),
            "status": entry.status,
            "error": sem_nul(entry.error),
            "input_tokens": entry.input_tokens,
            "output_tokens": entry.output_tokens,
            "latency_ms": entry.latency_ms,
            "user_id": sem_nul(entry.user_id),
            "user_name": sem_nul(entry.user_name),
            "grupo_id": sem_nul(entry.grupo_id),
            "persona_id": sem_nul(entry.persona_id),
            "entrevista_id": sem_nul(entry.entrevista_id),
            "created_at": entry.created_at,
        }
        async with self._sessionmaker()() as session:
            await session.execute(insert(LlmCall).values(**valores))
            await session.commit()

"""Contratos de mensageria/tempo-real que o núcleo exige (Protocols).

Abstraem SQS (fila de orquestração), Redis (job store da orquestração, Pub/Sub
de grupos) e a emissão/validação de tickets SSE.
"""

from __future__ import annotations

from collections.abc import AsyncGenerator
from typing import Optional, Protocol


class OrchestrationQueue(Protocol):
    """Publica a solicitação de geração assíncrona (consumida por lambda)."""

    async def enviar(self, payload: dict) -> None: ...


class JobStore(Protocol):
    """Leitura das chaves Redis da orquestração (escritas pelas lambdas)."""

    async def buscar_status(self, job_id: str) -> Optional[dict]: ...
    async def personas_concluidas(self, job_id: str) -> list[dict]: ...
    async def marcar_persistido(self, job_id: str) -> None: ...


class EventBus(Protocol):
    """Pub/Sub de mudanças da lista de grupos (SSE tempo-real)."""

    async def publicar_mudanca(self, user_id: str) -> None: ...
    def stream_eventos(
        self, user_id: str, tenant_id: Optional[str], request
    ) -> AsyncGenerator[str, None]: ...


class TicketStore(Protocol):
    """Tickets JWT de curta duração e uso único para o SSE de grupos."""

    def emitir(
        self, user_id: str, tab_id: Optional[str] = None, *, tenant_id: Optional[str] = None
    ) -> dict: ...
    async def validar(self, ticket: str) -> tuple[str, Optional[str]]: ...
    # -> (sub, tenant); TicketInvalido se inválido

"""Guarda compartilhada das rotas que leem o catálogo em Postgres.

Banco fora vira **503** (indisponibilidade declarada), não 500 opaco nem degradação em
silêncio. Vive em módulo próprio porque `routes/catalog.py` e `routes/triage.py`
dependem da MESMA regra: se a triagem caísse em 500 com o banco fora, o front não teria
como distinguir "serviço indisponível" de "erro do meu pedido".
"""

from __future__ import annotations

from typing import Awaitable

from fastapi import HTTPException
from sqlalchemy.exc import InterfaceError, OperationalError


async def guard[T](coro: Awaitable[T]) -> T:
    """Converte falha de conexão (banco fora) em 503, em vez de 500 opaco."""
    try:
        return await coro
    except (OperationalError, InterfaceError) as exc:
        raise HTTPException(
            status_code=503, detail="catálogo indisponível (sem persistência)"
        ) from exc

"""Engine assíncrona e fábrica de sessões (schema `personas`).

Porta o `_build_engine` do serviço original para SQLAlchemy async (asyncpg),
preservando o tuning de pool para RDS via VPN.

[P1] Engine global criada UMA vez (via lru_cache) — nunca por requisição.
[P2] Driver async (asyncpg): a query em andamento não bloqueia o event loop.
[P5] expire_on_commit=False — sem SELECTs silenciosos após commit.

Nota de driver: o asyncpg NÃO aceita os kwargs libpq do psycopg2
(`keepalives*`, `connect_timeout`, `options`). Traduzimos:
    connect_timeout=10            -> timeout=10
    -c statement_timeout=30000    -> server_settings={"statement_timeout": "30000"}
Os keepalives TCP são habilitados pelo SO por padrão no asyncpg; a mitigação do
drop de conexão ociosa pela VPN fica por conta de `pool_pre_ping` + `pool_recycle`
(ambos driver-agnósticos, idênticos ao original).
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from functools import lru_cache
from typing import Any

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from personas_sinteticas_quali.config import get_settings

logger = logging.getLogger(__name__)

# Tuning de pool (driver-agnóstico) — idêntico ao serviço original.
_POOL_SIZE = 5
_MAX_OVERFLOW = 10
_POOL_RECYCLE = 1800


def _connect_args(url: str) -> dict[str, Any]:
    if "asyncpg" in url:
        return {
            "timeout": 10,  # ex connect_timeout (connect travado falha rápido)
            "server_settings": {"statement_timeout": "30000"},  # limita queries presas
        }
    return {}


def build_engine(url: str | None = None) -> AsyncEngine:
    """Constrói a engine async. `url=None` usa `settings.async_database_url`."""
    if url is None:
        url = get_settings().async_database_url
    connect_args = _connect_args(url)
    if url.startswith("sqlite"):
        # aiosqlite tem pool próprio — sem pool_size/max_overflow.
        return create_async_engine(url, connect_args=connect_args)
    return create_async_engine(
        url,
        pool_pre_ping=True,       # reconexão graciosa após failover/drop ocioso
        pool_size=_POOL_SIZE,
        max_overflow=_MAX_OVERFLOW,
        pool_recycle=_POOL_RECYCLE,
        connect_args=connect_args,
    )


@lru_cache(maxsize=1)
def get_engine() -> AsyncEngine:
    return build_engine()


@lru_cache(maxsize=1)
def get_sessionmaker() -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(get_engine(), expire_on_commit=False)  # [P5]


@asynccontextmanager
async def get_session() -> AsyncIterator[AsyncSession]:
    """Sessão transacional avulsa (commit/rollback/close).

    O fluxo de casos de uso usa a Unit of Work; este helper serve a caminhos
    pontuais como o health-check (`SELECT 1`).
    """
    session = get_sessionmaker()()
    try:
        yield session
        await session.commit()
    except Exception:
        await session.rollback()
        logger.exception("get_session: erro na sessão do banco — rollback executado")
        raise
    finally:
        await session.close()

"""Fixtures de integração (PostgreSQL real, descartável).

Requer `PERSONAS_QUALI_TEST_DB` apontando para um banco DESCARTÁVEL. Recria o
schema `personas` e um dublê de `public.users`/`public.mjv_customer_assignments`
a cada teste (isolamento). GUARDA: recusa rodar contra um host RDS (evita
destruir o banco dev compartilhado).
"""

from __future__ import annotations

import os

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from personas_sinteticas_quali.adapters.persistence.models import ORMBase
from personas_sinteticas_quali.adapters.persistence.sql_functions import F_RESULTADO_ENTREVISTA
from personas_sinteticas_quali.adapters.persistence.unit_of_work import SQLAlchemyUnitOfWork
from personas_sinteticas_quali.config import _with_driver

_PUBLIC_DDL = [
    "CREATE SCHEMA IF NOT EXISTS public",
    """CREATE TABLE IF NOT EXISTS public.users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email text,
        keycloak_id text,
        tenant_id text
    )""",
    """CREATE TABLE IF NOT EXISTS public.mjv_customer_assignments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        mjv_user_id uuid,
        customer_id uuid,
        assigned_at timestamptz DEFAULT now()
    )""",
]


# Tenants dos donos semeados abaixo. DISTINTOS entre si e do tenant constante de
# dev: um teste que confunda "tenant do usuário" com "tenant de qualquer um" tem
# de falhar, e não passar por coincidência de valores iguais.
TENANT_DO_USER = "aaaa1111-0000-0000-0000-000000000001"
TENANT_DO_OUTRO = "bbbb2222-0000-0000-0000-000000000002"


def test_db_url() -> str:
    url = os.getenv("PERSONAS_QUALI_TEST_DB")
    if not url:
        pytest.skip("defina PERSONAS_QUALI_TEST_DB (banco descartável) para os testes PG")
    if "rds.amazonaws.com" in url:
        pytest.fail(
            "PERSONAS_QUALI_TEST_DB aponta para um RDS — recusado (destrutivo). "
            "Use um banco descartável (ex.: docker postgres)."
        )
    return _with_driver(url, "asyncpg")


@pytest_asyncio.fixture
async def engine():
    eng = create_async_engine(test_db_url())
    yield eng
    await eng.dispose()


@pytest_asyncio.fixture
async def prepared_db(engine):
    """Recria schema personas + dublês public a cada teste."""
    async with engine.begin() as conn:
        await conn.execute(text("DROP SCHEMA IF EXISTS personas CASCADE"))
        await conn.execute(text("CREATE SCHEMA personas"))
        for ddl in _PUBLIC_DDL:
            await conn.execute(text(ddl))
        await conn.execute(text("TRUNCATE public.users, public.mjv_customer_assignments"))
        await conn.run_sync(ORMBase.metadata.create_all)
        # Objetos não-tabela (funções) não vêm do metadata.create_all.
        await conn.execute(text(F_RESULTADO_ENTREVISTA))
        # Os donos das fixtures existem em public.users — como no banco real, onde
        # `fk_personas_user_id` referencia essa tabela. É de lá que a escrita tira
        # o tenant quando o caminho não informa um (feature personas-tenant-na-escrita).
        for uid, tenant in (
            ("11111111-1111-1111-1111-111111111111", TENANT_DO_USER),
            ("22222222-2222-2222-2222-222222222222", TENANT_DO_OUTRO),
        ):
            await conn.execute(
                text(
                    "INSERT INTO public.users (id, email, tenant_id) "
                    "VALUES (CAST(:id AS uuid), :email, :tenant) "
                    "ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id"
                ),
                {"id": uid, "email": f"{uid}@exemplo.test", "tenant": tenant},
            )
    return engine


@pytest.fixture
def sessionmaker_(prepared_db):
    return async_sessionmaker(prepared_db, expire_on_commit=False)


@pytest.fixture
def uow(sessionmaker_):
    return SQLAlchemyUnitOfWork(sessionmaker_)


@pytest.fixture
def user_id() -> str:
    return "11111111-1111-1111-1111-111111111111"


@pytest.fixture
def other_user_id() -> str:
    return "22222222-2222-2222-2222-222222222222"

"""Integração (PG real): conexão async + SELECT 1.

Roda apenas quando há um Postgres acessível. Defina `PERSONAS_QUALI_TEST_DB`
(ou `DATABASE_URL`) apontando para o banco de teste; caso contrário, o teste é
pulado. Exclua da suíte rápida com `pytest -m "not pg"`.
"""

import os

import pytest
from sqlalchemy import text

from personas_sinteticas_quali.adapters.persistence.database import build_engine
from personas_sinteticas_quali.config import _with_driver

pytestmark = pytest.mark.pg


async def test_async_select_1():
    url = os.getenv("PERSONAS_QUALI_TEST_DB") or os.getenv("DATABASE_URL")
    if not url:
        pytest.skip("defina PERSONAS_QUALI_TEST_DB para rodar o teste de conexão PG")

    engine = build_engine(_with_driver(url, "asyncpg"))
    try:
        async with engine.connect() as conn:
            assert await conn.scalar(text("SELECT 1")) == 1
    finally:
        await engine.dispose()

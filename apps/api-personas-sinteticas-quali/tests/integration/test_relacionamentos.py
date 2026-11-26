"""Integração (PG real): navegação ORM via relationship() + ON DELETE RESTRICT.

- Navegação: usa o schema montado por `create_all` (fixtures do conftest) — as
  relações são `viewonly` e independem de FK física.
- RESTRICT: exige as FKs físicas, então aplica as migrations (head) num banco
  descartável, como em `test_migrations.py`. Marca `pg`.
"""

import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from personas_sinteticas_quali import config
from personas_sinteticas_quali.adapters.persistence.models import (
    Entrevista as E,
    EntrevistaPersonaStatus as S,
    GrupoPersona as G,
    Persona as P,
    RespostaEntrevista as R,
    SinteseEntrevista as SE,
)
from personas_sinteticas_quali.config import _with_driver

pytestmark = pytest.mark.pg

_PROJECT_ROOT = Path(__file__).resolve().parents[2]
_UID = "11111111-1111-1111-1111-111111111111"


async def test_orm_relationship_navigation(sessionmaker_):
    """Navega entrevista→filhos, persona→grupo/respostas/status e back-refs."""
    async with sessionmaker_() as s:
        s.add(G(id="g1", label="G", tipo="b2c", user_id=_UID, criado_em="2026-01-01"))
        s.add(P(id="p1", nome="P", grupo_id="g1", user_id=_UID))
        s.add(E(id="e1", nome="E", user_id=_UID))
        s.add(R(id="r1", entrevista_id="e1", persona_id="p1", resposta="ok"))
        s.add(S(id="s1", entrevista_id="e1", persona_id="p1", status="concluido"))
        s.add(SE(id="se1", entrevista_id="e1", sintese="x"))
        await s.commit()

    async with sessionmaker_() as s:
        e = (
            await s.execute(
                select(E)
                .options(
                    selectinload(E.respostas),
                    selectinload(E.sinteses),
                    selectinload(E.status_personas),
                )
                .where(E.id == "e1")
            )
        ).scalar_one()
        assert [r.id for r in e.respostas] == ["r1"]
        assert [x.id for x in e.sinteses] == ["se1"]
        assert [x.id for x in e.status_personas] == ["s1"]

        p = (
            await s.execute(
                select(P)
                .options(
                    selectinload(P.grupo_rel),
                    selectinload(P.respostas),
                    selectinload(P.status),
                )
                .where(P.id == "p1")
            )
        ).scalar_one()
        assert p.grupo_rel.id == "g1"
        assert [r.id for r in p.respostas] == ["r1"]
        assert [x.id for x in p.status] == ["s1"]

        g = (
            await s.execute(
                select(G).options(selectinload(G.personas)).where(G.id == "g1")
            )
        ).scalar_one()
        assert [x.id for x in g.personas] == ["p1"]

        r = (
            await s.execute(
                select(R)
                .options(selectinload(R.entrevista), selectinload(R.persona))
                .where(R.id == "r1")
            )
        ).scalar_one()
        assert r.entrevista.id == "e1"
        assert r.persona.id == "p1"


def _require_db() -> str:
    url = os.getenv("PERSONAS_QUALI_TEST_DB") or os.getenv("DATABASE_URL")
    if not url:
        pytest.skip("defina PERSONAS_QUALI_TEST_DB (banco descartável) para o teste")
    if "rds.amazonaws.com" in url:
        pytest.fail("PERSONAS_QUALI_TEST_DB aponta para um RDS — recusado (destrutivo).")
    return url


def test_restrict_blocks_persona_delete_with_respostas(monkeypatch):
    """Com as FKs reais aplicadas, apagar persona com resposta é bloqueado (RESTRICT)."""
    url = _require_db()
    sync_url = _with_driver(url, "psycopg2")

    test_settings = config.Settings(_env_file=None, database_url=sync_url)
    monkeypatch.setattr(config, "get_settings", lambda: test_settings)

    eng = create_engine(sync_url)
    try:
        with eng.begin() as conn:
            conn.execute(text("DROP SCHEMA IF EXISTS personas CASCADE"))
            conn.execute(text("CREATE SCHEMA IF NOT EXISTS public"))
            conn.execute(
                text(
                    "CREATE TABLE IF NOT EXISTS public.users ("
                    "id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "
                    "email text, keycloak_id text, tenant_id text)"
                )
            )

        command.upgrade(Config(str(_PROJECT_ROOT / "alembic.ini")), "head")

        # user_id/entrevista_id nulos: evita depender de linhas em public.users/entrevistas
        # (as FKs, embora NOT VALID, são impostas em escritas novas).
        with eng.begin() as conn:
            conn.execute(text("INSERT INTO personas.personas (id) VALUES ('p1')"))
            conn.execute(
                text(
                    "INSERT INTO personas.respostas_entrevista (id, persona_id) "
                    "VALUES ('r1', 'p1')"
                )
            )

        with pytest.raises(IntegrityError):
            with eng.begin() as conn:
                conn.execute(text("DELETE FROM personas.personas WHERE id = 'p1'"))
    finally:
        eng.dispose()

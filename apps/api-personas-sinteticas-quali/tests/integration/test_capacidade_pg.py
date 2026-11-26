"""Leitura da Capacidade em `public.tenants` e as contagens que ela limita (PG real).

`public.tenants` é do api-app; aqui ganha um dublê mínimo (só as duas colunas
JSONB que o adapter lê), como o conftest faz com `public.users`.
"""

import json

import pytest
from sqlalchemy import text

from personas_sinteticas_quali.adapters.persistence.tenant_capacidade import (
    SQLAlchemyCapacidadeTenant,
)
from personas_sinteticas_quali.domain import GrupoPersona, Persona
from personas_sinteticas_quali.domain.entities import Entrevista
from personas_sinteticas_quali.domain.capacidade import SEM_LIMITES, CapacidadeTenant

pytestmark = pytest.mark.pg

TENANT = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
OUTRO_TENANT = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
SEM_LINHA = "cccccccc-cccc-cccc-cccc-cccccccccccc"


@pytest.fixture
async def tenants(prepared_db):
    async with prepared_db.begin() as conn:
        await conn.execute(text("DROP TABLE IF EXISTS public.tenants"))
        await conn.execute(
            text(
                "CREATE TABLE public.tenants ("
                "id uuid PRIMARY KEY, tools_enabled jsonb, capacity_limits jsonb)"
            )
        )
        await conn.execute(
            text(
                "INSERT INTO public.tenants (id, tools_enabled, capacity_limits) VALUES "
                "(CAST(:t AS uuid), CAST(:tools AS jsonb), CAST(:cap AS jsonb)), "
                "(CAST(:o AS uuid), NULL, NULL)"
            ),
            {
                "t": TENANT,
                "o": OUTRO_TENANT,
                "tools": json.dumps({"personas_sinteticas": False}),
                "cap": json.dumps(
                    {"personas_grupos_max": 4, "personas_por_grupo_max": 12, "pesquisas_quali_max": None}
                ),
            },
        )
    yield
    async with prepared_db.begin() as conn:
        await conn.execute(text("DROP TABLE IF EXISTS public.tenants"))


def _reader(sessionmaker_):
    return SQLAlchemyCapacidadeTenant(lambda: sessionmaker_)


async def test_obter_le_tetos_e_tools(tenants, sessionmaker_):
    cap = await _reader(sessionmaker_).obter(TENANT)
    assert cap == CapacidadeTenant(personas_ligada=False, grupos_max=4, personas_por_grupo_max=12)


async def test_obter_colunas_nulas_vale_sem_limites(tenants, sessionmaker_):
    assert await _reader(sessionmaker_).obter(OUTRO_TENANT) == SEM_LIMITES


@pytest.mark.parametrize("tenant_id", [SEM_LINHA, "nao-e-uuid", ""])
async def test_obter_fail_open(tenants, sessionmaker_, tenant_id):
    assert await _reader(sessionmaker_).obter(tenant_id) == SEM_LIMITES


async def test_contagens(tenants, sessionmaker_, uow, user_id, other_user_id):
    async with uow as u:
        for gid, tenant in (("g1", TENANT), ("g2", TENANT), ("g3", OUTRO_TENANT)):
            await u.grupos.criar(
                GrupoPersona(id=gid, label=gid, tipo="b2c", user_id=user_id,
                             criado_em="2026-01-01", tenant_id=tenant)
            )
        # Personas de DOIS usuários no g1: o teto é do grupo, conta as duas.
        for pid, dono, gid in (("p1", user_id, "g1"), ("p2", other_user_id, "g1"), ("p3", user_id, "g2")):
            await u.personas.criar(
                Persona(id=pid, nome=pid, criado_em="2026-01-01", grupo_id=gid,
                        user_id=dono, tenant_id=TENANT)
            )
        await u.commit()

    reader = _reader(sessionmaker_)
    assert await reader.contar_grupos(TENANT) == 2
    assert await reader.contar_grupos(OUTRO_TENANT) == 1
    assert await reader.contar_personas_do_grupo("g1") == 2
    assert await reader.contar_personas_do_grupo("g-vazio") == 0


async def test_contar_pesquisas_um_por_lote(tenants, sessionmaker_, uow, user_id):
    linhas = [
        # Um clique com 3 grupos: conta 1.
        ("e1", "L1", "concluido", None),
        ("e2", "L1", "processando", None),
        ("e3", "L1", "rascunho", None),
        # Pesquisa antiga, sem lote: conta sozinha.
        ("e4", None, "concluido", None),
        # Rascunho de setup abandonado e pesquisa excluída: não contam.
        ("e5", "L2", "rascunho", None),
        ("e6", "L3", "concluido", "2026-01-02"),
    ]
    async with uow as u:
        for eid, lote, status, deletado in linhas:
            await u.entrevistas.criar(
                Entrevista(id=eid, status=status, criado_em="2026-01-01", user_id=user_id,
                           tenant_id=TENANT, lote_id=lote, deletado_em=deletado)
            )
        await u.entrevistas.criar(
            Entrevista(id="e7", status="concluido", criado_em="2026-01-01", user_id=user_id,
                       tenant_id=OUTRO_TENANT, lote_id="L9")
        )
        await u.commit()

    reader = _reader(sessionmaker_)
    assert await reader.contar_pesquisas(TENANT) == 2
    assert await reader.contar_pesquisas(OUTRO_TENANT) == 1
    # e3 é o rascunho do grupo restante de L1, já contado por e1/e2.
    assert await reader.lote_ja_contado(TENANT, "e3") is True
    # L2 não tem nenhuma linha iniciada; e4 não tem lote; e7 é de outro tenant.
    assert await reader.lote_ja_contado(TENANT, "e5") is False
    assert await reader.lote_ja_contado(TENANT, "e4") is False
    assert await reader.lote_ja_contado(TENANT, "e7") is False
    # L1 já começou (fechado); L2 só tem rascunho (aberto); L3 só tem excluída.
    assert await reader.lote_iniciado(TENANT, "L1") is True
    assert await reader.lote_iniciado(TENANT, "L2") is False
    assert await reader.lote_iniciado(TENANT, "L3") is False
    assert await reader.lote_iniciado(OUTRO_TENANT, "L1") is False

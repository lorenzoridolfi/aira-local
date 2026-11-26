"""Apoio dos testes `-m pg` dos participantes: semeadura de agentes e personas por SQL.

Não é módulo de teste (não começa com `test_`). Quem usa importa as funções e a fixture pelo
nome, como em `_v3_apoio.py`.

Os agentes entram por SQL, e não pela v3, porque a v3 só grava o acervo COMPARTILHADO: agente
de tenant (que é metade do que o escopo precisa provar) não tem rota de escrita. As personas
entram nos dublês de `personas.*` que o `conftest.prepared_db` cria.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import create_engine, text

from conftest import AI_CREW_SCHEMA

S = AI_CREW_SCHEMA
DONO = "9c3f0b2e-0000-4000-8000-0000000000a1"


@pytest.fixture
def conn(personas_doubles):
    """Conexão síncrona em AUTOCOMMIT: cada INSERT vale na hora para quem ler depois."""
    from config import _with_driver

    eng = create_engine(_with_driver(personas_doubles, ""))
    with eng.connect().execution_options(isolation_level="AUTOCOMMIT") as c:
        yield c
    eng.dispose()


def semear_agente(
    conn, slug, tenant=None, *, nome="Agente", versoes=(("published", "v1"),),
    grupo=None, archetype="expert",
):
    """Uma identidade e as versões pedidas, na ordem; a primeira `published` vira a corrente.

    Tudo no INSERT, e com `model`/`persona` preenchidos de propósito: versão publicada é
    imutável por trigger (INV-10), e o valor sensível presente é o que torna significativo
    um teste de "não vaza".
    """
    eid = conn.execute(
        text(f"INSERT INTO {S}.expert (slug, tenant_id) VALUES (:s, :t) RETURNING id"),
        {"s": slug, "t": tenant},
    ).scalar()
    publicada = None
    for n, (status, rotulo) in enumerate(versoes, start=1):
        vid = conn.execute(
            text(
                f"INSERT INTO {S}.expert_version (expert_id, version, status, content_hash, "
                f"name, archetype, description, model, persona, traits, group_label, "
                f"published_at) VALUES (:e, :n, :st, :h, :nome, :a, :d, 'gpt-secreto', "
                f"'prompt secreto', ARRAY['curioso'], :g, "
                f"CASE WHEN :st = 'published' THEN now() END) RETURNING id"
            ),
            {"e": eid, "n": n, "st": status, "h": f"h-{slug}-{tenant}-{n}",
             "nome": f"{nome} {rotulo}", "a": archetype, "d": f"desc {rotulo}", "g": grupo},
        ).scalar()
        if status == "published" and publicada is None:
            publicada = vid
    if publicada is not None:
        conn.execute(
            text(f"UPDATE {S}.expert SET published_version_id = :v WHERE id = :e"),
            {"v": publicada, "e": eid},
        )
    return eid


def semear_grupo(conn, tenant, label="Varejo"):
    gid = str(uuid.uuid4())
    conn.execute(
        text(
            "INSERT INTO personas.grupos_persona (id, label, description, tipo, user_id, "
            "tenant_id, criado_em) VALUES (:id, :l, 'um grupo', 'b2c', :u, :t, 'agora')"
        ),
        {"id": gid, "l": label, "u": DONO, "t": tenant},
    )
    return gid


def semear_persona(conn, grupo_id, *, nome="Maria", dados=None):
    pid = str(uuid.uuid4())
    conn.execute(
        text(
            "INSERT INTO personas.personas (id, nome, dados, grupo_id, user_id) "
            "VALUES (:id, :n, :d, :g, :u)"
        ),
        {"id": pid, "n": nome, "d": dados, "g": grupo_id, "u": DONO},
    )
    return pid

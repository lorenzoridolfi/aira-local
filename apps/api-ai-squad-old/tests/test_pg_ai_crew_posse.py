"""Posse por tenant: o slug é único DENTRO do dono, e aresta não cruza dono.

Duas garantias com donos distintos, e o teste as separa porque só uma delas é do banco:

- **slug por dono** é do BANCO, por dois índices PARCIAIS. A forma óbvia
  (`UNIQUE (tenant_id, slug)`) não serve, e o segundo teste aqui é o que prova por quê:
  em Postgres `NULL` é distinto de `NULL` num UNIQUE comum, então ela deixaria passar
  dois registros compartilhados com o mesmo slug.
- **INV-13** (aresta não cruza dono) é do VALIDADOR: compara `tenant_id` de duas tabelas,
  e as FKs destas associações são por `id` — nem FK nem `CHECK` alcançam.

O modelo: `tenant_id IS NULL` = acervo compartilhado da MJV, que todo cliente enxerga;
preenchido = daquele cliente, e só ele vê.
"""

from __future__ import annotations

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

S = AI_CREW_SCHEMA

# Tabelas de identidade que ganharam dono. `dossier_slice` não entra (herda do pai) e
# `visual_artifact` também não (é template de renderização, não conteúdo de cliente).
IDENTIDADES = ("squad", "expert", "method", "dossier")


@pytest.fixture
def conn(prepared_db):
    """Banco migrado e VAZIO — aqui não se ingere corpus.

    De propósito: estas invariantes são sobre a forma do schema, e semear o corpus real
    só acrescentaria linhas irrelevantes e tempo. Os testes que precisam do corpus
    ingerido vivem em `test_pg_ai_crew_ingest.py`.
    """
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    with eng.begin() as c:
        yield c
    eng.dispose()


@pytest.mark.parametrize("ent", IDENTIDADES)
def test_a_migration_nao_muda_o_dono_de_ninguem(conn, ent):
    """Toda linha pré-existente é do acervo compartilhado. Não há backfill."""
    com_dono = conn.execute(
        text(f"SELECT count(*) FROM {S}.{ent} WHERE tenant_id IS NOT NULL")
    ).scalar()
    assert com_dono == 0


@pytest.mark.parametrize("ent", IDENTIDADES)
def test_dois_tenants_podem_usar_o_mesmo_slug(conn, ent):
    """É a funcionalidade, não o acidente.

    Um cliente precisa poder criar `especialista-de-setor-financeiro` tendo a MJV um com
    o mesmo slug — é o que torna "personalizar um agente da MJV" possível sem renomear.
    """
    conn.execute(
        text(f"INSERT INTO {S}.{ent} (slug, tenant_id) VALUES ('mesmo-nome', 'tenant-A')")
    )
    conn.execute(
        text(f"INSERT INTO {S}.{ent} (slug, tenant_id) VALUES ('mesmo-nome', 'tenant-B')")
    )

    donos = conn.execute(
        text(f"SELECT count(*) FROM {S}.{ent} WHERE slug = 'mesmo-nome'")
    ).scalar()
    assert donos == 2


@pytest.mark.parametrize("ent", IDENTIDADES)
def test_dois_compartilhados_com_o_mesmo_slug_sao_recusados(conn, ent):
    """A garantia que o `uq_<ent>_slug` global dava ao corpus, preservada.

    É este teste que justifica os dois índices parciais: com um `UNIQUE (tenant_id, slug)`
    comum, os dois INSERTs abaixo passariam — `NULL` é distinto de `NULL`.
    """
    conn.execute(text(f"INSERT INTO {S}.{ent} (slug) VALUES ('so-um-desses')"))

    with pytest.raises(IntegrityError) as erro:
        conn.execute(text(f"INSERT INTO {S}.{ent} (slug) VALUES ('so-um-desses')"))

    assert f"uq_{ent}_slug_compartilhado" in str(erro.value)


def test_o_mesmo_slug_convive_entre_compartilhado_e_tenant(conn):
    """O cliente personaliza sem renomear; quem desempata na leitura é `scoping`."""
    conn.execute(text(f"INSERT INTO {S}.expert (slug) VALUES ('perito')"))
    conn.execute(text(f"INSERT INTO {S}.expert (slug, tenant_id) VALUES ('perito', 'tenant-A')"))

    linhas = conn.execute(
        text(f"SELECT tenant_id FROM {S}.expert WHERE slug = 'perito' ORDER BY tenant_id NULLS FIRST")
    ).scalars().all()
    assert linhas == [None, "tenant-A"]


# ── INV-13 ───────────────────────────────────────────────────────────────────


def _squad_com_versao(conn, slug: str, tenant: str | None) -> int:
    """Cria identidade + versão `draft` e devolve o id da VERSÃO."""
    conn.execute(
        text(f"INSERT INTO {S}.squad (slug, tenant_id) VALUES (:s, :t)"),
        {"s": slug, "t": tenant},
    )
    sid = conn.execute(
        text(f"SELECT id FROM {S}.squad WHERE slug = :s AND tenant_id IS NOT DISTINCT FROM :t"),
        {"s": slug, "t": tenant},
    ).scalar()
    return conn.execute(
        text(
            f"INSERT INTO {S}.squad_version "
            "(squad_id, version, status, content_hash, name, origin) "
            "VALUES (:s, 1, 'draft', :h, :n, 'panel') RETURNING id"
        ),
        {"s": sid, "h": f"hash-{slug}-{tenant}", "n": slug},
    ).scalar()


def _expert(conn, slug: str, tenant: str | None) -> int:
    conn.execute(
        text(f"INSERT INTO {S}.expert (slug, tenant_id) VALUES (:s, :t)"),
        {"s": slug, "t": tenant},
    )
    return conn.execute(
        text(f"SELECT id FROM {S}.expert WHERE slug = :s AND tenant_id IS NOT DISTINCT FROM :t"),
        {"s": slug, "t": tenant},
    ).scalar()


def _senta(conn, squad_version_id: int, expert_id: int) -> None:
    """Papel + assento. O papel existe porque `squad_expert` tem FK composta para ele."""
    conn.execute(
        text(
            f"INSERT INTO {S}.squad_role (squad_version_id, role_id, ordinal) "
            "VALUES (:v, 'analista', 0)"
        ),
        {"v": squad_version_id},
    )
    conn.execute(
        text(
            f"INSERT INTO {S}.squad_expert (squad_version_id, expert_id, role_id, ordinal) "
            "VALUES (:v, :e, 'analista', 0)"
        ),
        {"v": squad_version_id, "e": expert_id},
    )


def test_inv13_aceita_squad_de_um_cliente_sentando_expert_de_outro(conn):
    """Um agente pode ser usado em squad de um ou mais tenants (D-5 da
    `studio-suggest-experts-compose`). Até 24/09 isto era violação."""
    from ai_crew import validators

    sv = _squad_com_versao(conn, "squad-do-a", "tenant-A")
    _senta(conn, sv, _expert(conn, "perito-do-b", "tenant-B"))

    assert [v for v in validators.check(conn, S) if v.invariante == "INV-13"] == []


def test_inv13_aceita_expert_compartilhado_em_squad_de_cliente(conn):
    """O acervo da MJV serve a todos — é o caso NORMAL, não a exceção."""
    from ai_crew import validators

    sv = _squad_com_versao(conn, "squad-do-a", "tenant-A")
    _senta(conn, sv, _expert(conn, "perito-da-casa", None))

    assert [v for v in validators.check(conn, S) if v.invariante == "INV-13"] == []


def test_inv13_acusa_squad_compartilhado_sentando_expert_de_cliente(conn):
    """O sentido perigoso: o acervo da MJV passaria a depender do conteúdo de um cliente
    — e o mostraria a todos os outros."""
    from ai_crew import validators

    sv = _squad_com_versao(conn, "squad-da-casa", None)
    _senta(conn, sv, _expert(conn, "perito-do-a", "tenant-A"))

    violacoes = [v for v in validators.check(conn, S) if v.invariante == "INV-13"]

    assert len(violacoes) == 1, violacoes

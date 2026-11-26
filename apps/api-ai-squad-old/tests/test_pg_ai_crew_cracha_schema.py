"""A migration `b4d7f2e6c318`: avatar, grupo e traços na versão do agente.

O que só o banco prova: que as três colunas existem com a forma declarada, que `traits`
nasce `{}` e não `NULL` em quem já estava lá, e que o ciclo `downgrade → upgrade` não toca
nas linhas vizinhas.

⚠ **Desce para uma revisão NOMEADA, nunca `-1`.** É a lição que a linearização da cadeia
(`studio-agentes-sem-mock`, T1) cobrou de dois testes vizinhos: `-1` testa "a última
migration, seja qual for", e muda de assunto calado quando alguém insere uma revisão.
"""

from __future__ import annotations

import os

import pytest
from sqlalchemy import create_engine, text

from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

S = AI_CREW_SCHEMA
REVISAO = "b4d7f2e6c318"
ANTERIOR = "e3c6d9a15b28"
CRACHA = ("avatar_url", "group_label", "traits")


@pytest.fixture
def engine(prepared_db):
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    yield eng
    eng.dispose()


def _alembic_cfg():
    from alembic.config import Config

    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return Config(os.path.join(raiz, "alembic.ini"))


def _colunas(conn) -> set[str]:
    return set(
        conn.execute(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = :s AND table_name = 'expert_version'"
            ),
            {"s": S},
        ).scalars()
    )


def _versao(conn, slug: str, *, avatar=None, grupo=None, traits=None) -> int:
    """Uma identidade e uma versão publicada, no molde mínimo que o schema aceita.

    ⚠ O crachá entra no **INSERT**, nunca por `UPDATE` depois. O trigger de INV-10
    (`8b1e4c9a2d70`) recusa `UPDATE` em versão publicada — *"versao publicada e imutavel
    (INV-10)"*. E é assim que a v3 grava de verdade: editar o crachá cria uma versão nova,
    não reescreve a que está no ar.
    """
    eid = conn.execute(
        text(f"INSERT INTO {S}.expert (slug) VALUES (:s) RETURNING id"), {"s": slug}
    ).scalar_one()
    return conn.execute(
        text(
            f"INSERT INTO {S}.expert_version "
            "(expert_id, version, status, content_hash, published_at, name, archetype, "
            " source_path, avatar_url, group_label, traits) "
            "VALUES (:e, 1, 'published', 'hash', now(), 'Nome', 'expert', 'p.md', "
            " :a, :g, CAST(:t AS text[])) RETURNING id"
        ),
        {"e": eid, "a": avatar, "g": grupo, "t": traits or []},
    ).scalar_one()


def test_as_tres_colunas_existem(engine):
    with engine.connect() as c:
        assert set(CRACHA) <= _colunas(c)


def test_avatar_e_grupo_sao_anulaveis_e_traits_nao(engine):
    with engine.connect() as c:
        forma = {
            r[0]: (r[1], r[2])
            for r in c.execute(
                text(
                    "SELECT column_name, is_nullable, data_type "
                    "FROM information_schema.columns "
                    "WHERE table_schema = :s AND table_name = 'expert_version' "
                    "AND column_name = ANY(:cols)"
                ),
                {"s": S, "cols": list(CRACHA)},
            )
        }
    assert forma["avatar_url"] == ("YES", "text")
    assert forma["group_label"] == ("YES", "text")
    # `traits` é NOT NULL com default `{}` — a mesma forma de `tensions`.
    assert forma["traits"] == ("NO", "ARRAY")


def test_a_coluna_e_group_label_e_nao_a_palavra_reservada(engine):
    """TD-1: `GROUP` é reservada, e o `ai_crew` monta SQL por f-string a partir de
    `CAMPOS` — `SELECT v.group` seria erro de sintaxe. O contrato HTTP expõe `group`; o
    alias mora em `v3/schemas.py`, não aqui."""
    with engine.connect() as c:
        colunas = _colunas(c)
    assert "group_label" in colunas
    assert "group" not in colunas


def test_versao_sem_cracha_nasce_nula_e_com_lista_vazia(engine):
    """Sem backfill: quem não escolheu nada fica `NULL`/`NULL`/`{}` — e `{}`, não `NULL`,
    para que a leitura tenha uma só forma de dizer "sem traços"."""
    with engine.begin() as c:
        vid = _versao(c, "sem-cracha")
        estado = c.execute(
            text(f"SELECT avatar_url, group_label, traits FROM {S}.expert_version WHERE id = :v"),
            {"v": vid},
        ).one()
    assert estado.avatar_url is None
    assert estado.group_label is None
    assert estado.traits == []


def test_o_cracha_faz_round_trip(engine):
    with engine.begin() as c:
        vid = _versao(
            c,
            "com-cracha",
            avatar="/avatars/peep-07.svg",
            grupo="Inovação",
            traits=["curioso", "direto"],
        )
    with engine.connect() as c:
        estado = c.execute(
            text(f"SELECT avatar_url, group_label, traits FROM {S}.expert_version WHERE id = :v"),
            {"v": vid},
        ).one()
    assert estado.avatar_url == "/avatars/peep-07.svg"
    assert estado.group_label == "Inovação"
    assert estado.traits == ["curioso", "direto"]


def test_downgrade_e_upgrade_em_banco_populado_nao_perdem_a_linha(engine):
    """A outra metade do que `prepared_db` cobre — ele só prova "banco vazio → head".

    Aqui: com linha gravada, descer tira as três colunas e **preserva** a identidade e a
    versão publicada; subir de volta devolve as colunas. O crachá em si NÃO volta, e é o
    que o docstring de `downgrade()` declara — ali a perda é de dado, não só de informação.
    """
    from alembic import command

    with engine.begin() as c:
        vid = _versao(c, "sobrevive-ao-downgrade", grupo="Estratégia")

    cfg = _alembic_cfg()
    command.downgrade(cfg, ANTERIOR)
    with engine.connect() as c:
        assert set(CRACHA) & _colunas(c) == set()
        assert c.execute(
            text(f"SELECT status FROM {S}.expert_version WHERE id = :v"), {"v": vid}
        ).scalar_one() == "published"

    command.upgrade(cfg, "head")
    with engine.connect() as c:
        assert set(CRACHA) <= _colunas(c)
        estado = c.execute(
            text(f"SELECT group_label, traits FROM {S}.expert_version WHERE id = :v"), {"v": vid}
        ).one()
    # O dado autorado não volta — `drop_column` o levou. `traits` volta pelo server_default.
    assert estado.group_label is None
    assert estado.traits == []

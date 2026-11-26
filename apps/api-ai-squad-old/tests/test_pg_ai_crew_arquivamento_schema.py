"""A migration `a7c3e9f1b2d4`: arquivamento das quatro identidades com posse.

O que só o banco prova: que as colunas existem nas quatro (e não só em `expert`, como na
migration que esta substitui), que o índice dos ativos é PARCIAL, e que o ciclo
`downgrade → upgrade` não toca em linha.
"""

from __future__ import annotations

import os

import pytest
from sqlalchemy import create_engine, text

from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

S = AI_CREW_SCHEMA
IDENTIDADES = ("expert", "method", "dossier", "squad")
REVISAO = "a7c3e9f1b2d4"


@pytest.fixture
def engine(prepared_db):
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    yield eng
    eng.dispose()


def _colunas(conn, tabela: str) -> set[str]:
    return set(
        conn.execute(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = :s AND table_name = :t"
            ),
            {"s": S, "t": tabela},
        ).scalars()
    )


def _alembic_cfg():
    from alembic.config import Config

    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return Config(os.path.join(raiz, "alembic.ini"))


@pytest.mark.parametrize("tabela", IDENTIDADES)
def test_colunas_nas_quatro_identidades(engine, tabela):
    with engine.connect() as c:
        assert {"archived_at", "archived_by"} <= _colunas(c, tabela)


@pytest.mark.parametrize("tabela", IDENTIDADES)
def test_indice_parcial_de_ativos(engine, tabela):
    with engine.connect() as c:
        definicao = c.execute(
            text("SELECT indexdef FROM pg_indexes WHERE schemaname = :s AND indexname = :i"),
            {"s": S, "i": f"ix_{tabela}_ativo"},
        ).scalar_one()
    assert "archived_at IS NULL" in definicao
    assert "UNIQUE" not in definicao  # o slug do arquivado continua reservado pelos uq_*


def test_downgrade_remove_sem_tocar_linhas(engine):
    """⚠ **Desce para uma revisão NOMEADA, nunca `-1`.**

    Este teste usava `-1` e passou a falhar na linearização da cadeia
    (`studio-agentes-sem-mock`, T1), que inseriu `e3c6d9a15b28` ACIMA de `a7c3e9f1b2d4`:
    `-1` deixou de significar "desfaz o arquivamento das identidades" e passou a
    significar "desfaz o arquivamento da slice", sem avisar. O alvo é o que vem ANTES de
    `a7c3e9f1b2d4` — `c9f2a7d31b04` — e dizer isso por extenso é o que faz o teste
    continuar sendo sobre o que ele diz ser.

    É a mesma lição que `test_pg_ai_crew_schema.py` já trazia escrita no docstring de
    `test_o_downgrade_devolve_o_schema_e_preserva_o_dado`; aqui ela custou uma falha.
    """
    from alembic import command

    with engine.begin() as c:
        c.execute(text(f"INSERT INTO {S}.method (slug) VALUES ('metodo-que-sobrevive')"))

    cfg = _alembic_cfg()
    # A revisão ANTERIOR pelo id, e não `-1`: `-1` desfaz o head, que deixou de ser esta
    # migration quando `e2b7d4c1a9f3` entrou em cima dela (o mesmo tropeço de
    # `test_pg_corpus_schema.py`).
    command.downgrade(cfg, "c9f2a7d31b04")
    with engine.connect() as c:
        for tabela in IDENTIDADES:
            assert not {"archived_at", "archived_by"} & _colunas(c, tabela)
        assert c.execute(
            text(f"SELECT count(*) FROM {S}.method WHERE slug = 'metodo-que-sobrevive'")
        ).scalar_one() == 1

    command.upgrade(cfg, "head")
    with engine.connect() as c:
        assert c.execute(
            text(f"SELECT archived_at FROM {S}.method WHERE slug = 'metodo-que-sobrevive'")
        ).scalar_one() is None


@pytest.mark.parametrize("tabela", ("expert_version", "method_version", "dossier_version"))
def test_source_path_anulavel_nas_versoes(engine, tabela):
    with engine.connect() as c:
        anulavel = c.execute(
            text(
                "SELECT is_nullable FROM information_schema.columns "
                "WHERE table_schema = :s AND table_name = :t AND column_name = 'source_path'"
            ),
            {"s": S, "t": tabela},
        ).scalar_one()
    assert anulavel == "YES"

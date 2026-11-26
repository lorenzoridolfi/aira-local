"""Carga completa do corpus no schema `ai_crew`.

Os números aqui são MEDIDOS no disco, não escolhidos: quando o corpus mudar, este teste
quebra — e a quebra é a notificação. É a diferença entre um número num comentário (que
envelhece calado, como os "22 agentes" de `corpus/entities.py`) e um número num teste.
"""

from __future__ import annotations

import os
import sys

import pytest
from sqlalchemy import create_engine, text

from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

sys.path.insert(
    0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts")
)

IDENTIDADES = {
    "expert": 23, "method": 43, "dossier": 1, "dossier_slice": 26,
    "visual_artifact": 40, "squad": 12,
}
ARESTAS = {
    "squad_expert": 31, "expert_method": 105, "expert_dossier_slice": 53,
    "expert_dossier": 9, "method_visual_artifact": 31, "squad_method": 6,
    "squad_visual_artifact": 12,
}
FILHAS = {"squad_role": 38, "squad_phase": 62}


@pytest.fixture
def ingerido(prepared_db, monkeypatch):
    """Roda o ingestor de verdade contra o banco descartável e devolve a URL."""
    import ingest_ai_crew as ing
    from config import _with_driver

    url = _with_driver(prepared_db, "")
    monkeypatch.setattr(ing, "build_engine", lambda: create_engine(url))
    assert ing.main([]) == 0
    return url


@pytest.fixture
def conn(ingerido):
    eng = create_engine(ingerido)
    with eng.connect() as c:
        yield c
    eng.dispose()


def _n(conn, tabela: str) -> int:
    return conn.execute(text(f"SELECT count(*) FROM {AI_CREW_SCHEMA}.{tabela}")).scalar_one()


@pytest.mark.parametrize("tabela,esperado", sorted(IDENTIDADES.items()))
def test_identidades(conn, tabela, esperado):
    assert _n(conn, tabela) == esperado


@pytest.mark.parametrize("tabela,esperado", sorted(ARESTAS.items()))
def test_arestas(conn, tabela, esperado):
    assert _n(conn, tabela) == esperado


@pytest.mark.parametrize("tabela,esperado", sorted(FILHAS.items()))
def test_filhas_do_squad(conn, tabela, esperado):
    assert _n(conn, tabela) == esperado


def test_uma_versao_por_identidade_na_carga_inicial(conn):
    total = sum(
        _n(conn, f"{e}_version") for e in IDENTIDADES
    )
    assert total == sum(IDENTIDADES.values()) == 145
    assert all(
        conn.execute(
            text(f"SELECT bool_and(version = 1) FROM {AI_CREW_SCHEMA}.{e}_version")
        ).scalar_one()
        for e in IDENTIDADES
    )


def test_o_status_segue_a_procedencia(conn):
    linhas = dict(
        conn.execute(
            text(
                f"SELECT origin || '/' || status, count(*) FROM {AI_CREW_SCHEMA}.squad_version "
                "GROUP BY 1"
            )
        ).all()
    )
    assert linhas == {
        "squads/published": 2,
        "squads-inprogress/draft": 5,
        "recipe-template/draft": 5,
    }


def test_so_o_publicado_ganha_ponteiro(conn):
    """10 squads em rascunho ficam com `published_version_id` nulo — é o estado esperado."""
    sem_ponteiro = conn.execute(
        text(f"SELECT count(*) FROM {AI_CREW_SCHEMA}.squad WHERE published_version_id IS NULL")
    ).scalar_one()
    assert sem_ponteiro == 10
    for e in ("expert", "method", "dossier", "dossier_slice", "visual_artifact"):
        assert (
            conn.execute(
                text(f"SELECT count(*) FROM {AI_CREW_SCHEMA}.{e} WHERE published_version_id IS NULL")
            ).scalar_one()
            == 0
        )


def test_a_receita_absorvida_duplica_e_o_rastreio_registra(conn):
    """`crisis-committee` alimenta 4 squads; sem `recipe_origin` a duplicação some."""
    n = conn.execute(
        text(
            f"SELECT count(*) FROM {AI_CREW_SCHEMA}.squad_version "
            "WHERE recipe_origin = 'crisis-committee'"
        )
    ).scalar_one()
    assert n == 4


def test_as_invariantes_passam_no_corpus_real(conn):
    from ai_crew import validators

    assert validators.check(conn, AI_CREW_SCHEMA) == []


def test_rodar_duas_vezes_nao_cria_versao_nova(ingerido, monkeypatch):
    """INV-12 — sem o `content_hash`, cada execução inflaria o histórico em 145 linhas."""
    import ingest_ai_crew as ing

    eng = create_engine(ingerido)
    monkeypatch.setattr(ing, "build_engine", lambda: eng)
    with eng.connect() as c:
        antes = _n(c, "expert_version")
    assert ing.main([]) == 0
    with eng.connect() as c:
        assert _n(c, "expert_version") == antes
    eng.dispose()


def test_arquivo_alterado_cria_rascunho_sem_tocar_a_publicada(ingerido, monkeypatch, tmp_path):
    """A publicada é imutável: a mudança entra como `v2` `draft`, ao lado dela."""
    import shutil

    import ingest_ai_crew as ing

    corpus = tmp_path / "crew_data"
    shutil.copytree("crew_data", corpus)
    card = corpus / "library" / "agents" / "avaliador-critico.md"
    card.write_text(card.read_text(encoding="utf-8") + "\n<!-- byte a mais -->\n", encoding="utf-8")

    eng = create_engine(ingerido)
    monkeypatch.setattr(ing, "build_engine", lambda: eng)
    assert ing.main(
        [
            "--skill-dir", str(corpus),
            "--squads-dir", str(corpus / "squads"),
            "--inprogress-dir", str(corpus / "squads-inprogress"),
        ]
    ) == 0

    with eng.connect() as c:
        versoes = c.execute(
            text(
                f"SELECT v.version, v.status FROM {AI_CREW_SCHEMA}.expert_version v "
                f"JOIN {AI_CREW_SCHEMA}.expert e ON e.id = v.expert_id "
                "WHERE e.slug = 'avaliador-critico' ORDER BY v.version"
            )
        ).all()
        ponteiro_em = c.execute(
            text(
                f"SELECT v.version FROM {AI_CREW_SCHEMA}.expert e "
                f"JOIN {AI_CREW_SCHEMA}.expert_version v ON v.id = e.published_version_id "
                "WHERE e.slug = 'avaliador-critico'"
            )
        ).scalar_one()
    eng.dispose()

    assert [tuple(r) for r in versoes] == [(1, "published"), (2, "draft")]
    assert ponteiro_em == 1

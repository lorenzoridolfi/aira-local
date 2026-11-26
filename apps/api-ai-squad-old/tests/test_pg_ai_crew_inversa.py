"""A consulta inversa: `método → experts`, conferida contra o `SKILLS-MAP.md`.

Este é o teste de aceite da feature inteira. O problema que a spec abriu era não
conseguir perguntar "quais experts usam `swot-analysis`" sem varrer 23 arquivos; o
`SKILLS-MAP.md` responde isso hoje, mas é um índice invertido GERADO por um script que
não vive neste repositório (`kit/lint_library.py`).

O ponto do teste: o `SKILLS-MAP.md` é o **oráculo**, nunca a entrada. A ingestão lê os
cards; o arquivo só serve para comparar. Se um dia o gerador parar de rodar, o banco
continua certo e é o mapa que fica errado — e este teste acusa a diferença.
"""

from __future__ import annotations

import os
import re
import sys

import pytest
from sqlalchemy import create_engine, text

from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

sys.path.insert(
    0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts")
)

SKILLS_MAP = "crew_data/library/knowledge/SKILLS-MAP.md"


def _oraculo() -> dict[str, set[str]]:
    """`método → agentes` lido do SKILLS-MAP. Só para comparar."""
    texto = open(SKILLS_MAP, encoding="utf-8").read()
    secao = re.search(r"## Habilidade → agentes que a usam\n(.*?)(?=\n## |\Z)", texto, re.S)
    mapa: dict[str, set[str]] = {}
    for linha in secao.group(1).splitlines():
        m = re.match(r"^\|\s*`([^`]+)`\s*\|(.*)\|\s*$", linha)
        if not m:
            continue
        mapa[m.group(1)] = set(re.findall(r"`([^`]+)`", m.group(2)))
    return mapa


@pytest.fixture
def conn(prepared_db, monkeypatch):
    import ingest_ai_crew as ing
    from config import _with_driver

    url = _with_driver(prepared_db, "")
    monkeypatch.setattr(ing, "build_engine", lambda: create_engine(url))
    assert ing.main([]) == 0
    eng = create_engine(url)
    with eng.connect() as c:
        yield c
    eng.dispose()


def _do_banco(conn) -> dict[str, set[str]]:
    """Uma consulta, os dois sentidos. É o que a spec pediu que passasse a existir."""
    linhas = conn.execute(
        text(
            f"""
            SELECT m.slug, coalesce(e.slug, '') AS expert
              FROM {AI_CREW_SCHEMA}.method m
              LEFT JOIN {AI_CREW_SCHEMA}.expert_method em ON em.method_id = m.id
              LEFT JOIN {AI_CREW_SCHEMA}.expert_version ev ON ev.id = em.expert_version_id
              LEFT JOIN {AI_CREW_SCHEMA}.expert e
                     ON e.id = ev.expert_id AND e.published_version_id = ev.id
            """
        )
    ).all()
    mapa: dict[str, set[str]] = {}
    for metodo, expert in linhas:
        mapa.setdefault(metodo, set())
        if expert:
            mapa[metodo].add(expert)
    return mapa


def test_a_ingestao_nao_le_o_skills_map():
    """Se lesse, o teste seria circular: o mapa provaria a si mesmo.

    Sem fixture de propósito: é leitura de código-fonte, não precisa de banco.
    """
    import ingest_ai_crew

    fontes = [ingest_ai_crew.__file__]
    fontes += [
        os.path.join("src", "ai_crew", f)
        for f in (
            "loader.py",
            "absorb.py",
            "versioning.py",
            "validators.py",
            "models.py",
            # `writer.py` entrou em 23/09/2026 e NÃO é acréscimo de escopo: a mecânica de
            # ingestão saiu do `ingest_ai_crew.py` para cá, e sem esta linha a guarda
            # passaria a vigiar um arquivo que não grava mais nada — continuaria verde
            # exatamente quando parasse de provar alguma coisa.
            "writer.py",
            "scoping.py",
        )
    ]
    for f in fontes:
        assert "SKILLS-MAP" not in open(f, encoding="utf-8").read(), f


def test_metodo_para_experts_reproduz_o_skills_map(conn):
    banco, oraculo = _do_banco(conn), _oraculo()
    assert set(banco) == set(oraculo), "o conjunto de métodos difere"
    divergentes = {k: (oraculo[k], banco[k]) for k in oraculo if oraculo[k] != banco[k]}
    assert divergentes == {}


def test_swot_analysis_devolve_os_seis_agentes(conn):
    assert len(_do_banco(conn)["swot-analysis"]) == 6


def test_a_orfa_declarada_devolve_conjunto_vazio(conn):
    """`abstraction-laddering` é marcada '— órfã —' pelo próprio SKILLS-MAP."""
    assert _do_banco(conn)["abstraction-laddering"] == set()

"""Apoio dos testes `-m pg` da v3: cliente com lifespan, engine síncrona e corpos-base.

Não é módulo de teste (não começa com `test_`). Os arquivos que o usam importam as
fixtures pelo nome — é assim que o pytest as descobre fora do `conftest`.

O `ai_crew` do banco de teste nasce VAZIO (o `prepared_db` roda `upgrade head` sem carga),
então cada teste monta o acervo que precisa pela própria v3. Só o `visual_artifact` entra
por SQL: a v3 o referencia, não o escreve.
"""

from __future__ import annotations

import copy

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from conftest import AI_CREW_SCHEMA

S = AI_CREW_SCHEMA
SUB = "9c3f0b2e-0000-4000-8000-0000000000a1"
ADMIN = {"x-user-sub": SUB, "x-app-roles": "mjv-admin"}
LEITOR = {"x-user-sub": SUB, "x-app-roles": "client-user"}

READOUT = "readouts/comite.html"
VISUAL_DE_METODO = "methods/swot.html"

METODO = {
    "slug": "swot", "name": "SWOT", "kind": "framework", "description": "forças e fraquezas",
    "sources": ["Humphrey"], "modes": ["divergir"], "body": "Liste forças.",
}
RUBRICA = {"slug": "rubrica", "name": "Rubrica", "kind": "rubric"}
DOSSIE = {
    "slug": "setor", "name": "Setor financeiro", "sources": ["BCB"], "index_body": "índice",
    "slices": [
        {"filename": "a.md", "slice": "Crédito", "body": "sobre crédito", "ordinal": 0},
        {"filename": "b.md", "slice": "Pix", "body": "sobre pix", "ordinal": 1},
    ],
}
AGENTE = {
    "slug": "analista", "name": "Analista", "archetype": "expert",
    "description": "lê números", "persona": "Você é um analista cético.",
    "tensions": ["velocidade x rigor"], "uses_methods": True, "uses_dossiers": True,
    "methods": [{"method_slug": "swot", "purpose": "mapear", "modes": ["x"], "ordinal": 0}],
    "dossiers": [{"dossier_slug": "setor", "slices": [{"filename": "a.md", "purpose": "base"}]}],
}
SQUAD = {
    "slug": "comite", "name": "Comitê de crédito", "description": "decide limites",
    "orchestrator_title": "Facilitador", "posture": ["cético"], "backbone": "debate",
    "quality_gate_enabled": True, "objective_decision": "Aprovar a linha?",
    "roles": [{"role_id": "analista", "archetype": "expert", "hint": "números", "ordinal": 0}],
    "phases": [
        {"phase_id": "abertura", "name": "Abertura", "primitive": "frame-challenge",
         "participants": ["analista"], "tasks": {"analista": "abrir"}, "slots": {"s": "v"},
         "ordinal": 0},
    ],
    "members": [
        {"agent_slug": "analista", "role_id": "analista", "dossier_slug": "setor", "ordinal": 0}
    ],
    "quality_gate_rubric": "rubrica",
    "readout_template": READOUT,
    "synthesizer_fallback_agent_slug": "analista",
}


def corpo(base: dict, **mudancas) -> dict:
    """Cópia PROFUNDA do corpo-base com as mudanças — os testes nunca alteram a base."""
    return {**copy.deepcopy(base), **mudancas}


@pytest.fixture
def engine(prepared_db):
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    yield eng
    eng.dispose()


@pytest.fixture
def client(prepared_db):
    """`TestClient` com o LIFESPAN ativo (o `__enter__`).

    Sem ele o `TestClient` abre um event loop por request e o engine asyncpg cacheado
    morre no segundo com "attached to a different loop" — ver `test_pg_routes_studio.py`.
    """
    import main

    assert prepared_db
    c = TestClient(main.app)
    c.__enter__()
    try:
        yield c
    finally:
        c.__exit__(None, None, None)


def sql(engine, consulta: str, **params):
    with engine.begin() as c:
        resultado = c.execute(text(consulta), params)
        return resultado.all() if resultado.returns_rows else []


def artefato(engine, path: str, categoria: str) -> None:
    sql(engine, f"INSERT INTO {S}.visual_artifact (path, category) VALUES (:p, :c)",
        p=path, c=categoria)


def criar(client, rota: str, dados: dict) -> dict:
    r = client.post(f"/squad/v3/{rota}", json=dados, headers=ADMIN)
    assert r.status_code == 201, r.text
    return r.json()


@pytest.fixture
def acervo(client, engine):
    """Acervo mínimo com uma aresta de cada tipo: método, rubrica, dossiê, agente, squad."""
    artefato(engine, READOUT, "readout")
    artefato(engine, VISUAL_DE_METODO, "method")
    criar(client, "methods", corpo(METODO, visual_artifact_path=VISUAL_DE_METODO))
    criar(client, "methods", RUBRICA)
    criar(client, "dossiers", DOSSIE)
    criar(client, "agents", AGENTE)
    criar(client, "squads", SQUAD)
    return client


def versoes(engine, entidade: str, slug: str) -> list[tuple[int, str]]:
    """`[(version, status)]` de uma identidade compartilhada, em ordem."""
    return [
        tuple(linha)
        for linha in sql(
            engine,
            f"SELECT v.version, v.status FROM {S}.{entidade}_version v "
            f"JOIN {S}.{entidade} i ON i.id = v.{entidade}_id "
            "WHERE i.slug = :s AND i.tenant_id IS NULL ORDER BY v.version",
            s=slug,
        )
    ]

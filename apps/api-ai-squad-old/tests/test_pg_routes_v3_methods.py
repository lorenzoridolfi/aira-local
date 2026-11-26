"""`/squad/v3/methods` no banco: o essencial do roteiro comum e o que é próprio do método.

Próprio do método: o artefato visual (por `path`, categoria `method`) e o uso duplo — por
agente (`expert_method`) e por squad (`squad_method`, a rubrica do quality gate).
"""

from __future__ import annotations

import pytest

from _v3_apoio import (  # noqa: F401 — fixtures entram pelo nome
    ADMIN,
    AGENTE,
    LEITOR,
    METODO,
    READOUT,
    SQUAD,
    VISUAL_DE_METODO,
    S,
    acervo,
    client,
    corpo,
    criar,
    engine,
    sql,
    versoes,
)

pytestmark = pytest.mark.pg


def test_ficha_com_artefato_visual(acervo):
    r = acervo.get("/squad/v3/methods/swot", headers=LEITOR)
    assert r.status_code == 200, r.text
    ficha = r.json()
    assert ficha["visual_artifact_path"] == VISUAL_DE_METODO
    assert ficha["kind"] == "framework" and ficha["body"] == METODO["body"]


def test_lista_resumo(acervo):
    itens = {m["slug"]: m for m in acervo.get("/squad/v3/methods", headers=LEITOR).json()}
    assert set(itens) == {"swot", "rubrica"}
    assert itens["rubrica"]["kind"] == "rubric" and itens["rubrica"]["version"] == 1


def test_put_muda_e_igual(acervo, engine):
    atual = corpo(METODO, visual_artifact_path=VISUAL_DE_METODO)
    assert acervo.put("/squad/v3/methods/swot", json=atual,
                      headers=ADMIN).json()["acao"] == "inalterado"
    r = acervo.put("/squad/v3/methods/swot", json=corpo(atual, visual_artifact_path=None),
                   headers=ADMIN)
    assert r.json()["acao"] == "nova_versao", r.text
    assert versoes(engine, "method", "swot") == [(1, "published"), (2, "published")]
    assert acervo.get("/squad/v3/methods/swot", headers=LEITOR).json()[
        "visual_artifact_path"] is None


def test_visual_artifact_inexistente_422(client):
    r = client.post("/squad/v3/methods", json=corpo(METODO, visual_artifact_path="nao/ha.html"),
                    headers=ADMIN)
    assert r.status_code == 422, r.text
    assert client.get("/squad/v3/methods", headers=LEITOR).json() == []  # nada gravado


def test_visual_artifact_de_outra_categoria_422(acervo):
    r = acervo.post("/squad/v3/methods",
                    json=corpo(METODO, slug="outro", visual_artifact_path=READOUT), headers=ADMIN)
    assert r.status_code == 422, r.text


def test_kind_invalido_422(client):
    r = client.post("/squad/v3/methods", json=corpo(METODO, kind="receita"), headers=ADMIN)
    assert r.status_code == 422, r.text


def test_em_uso_por_agente_e_por_squad(acervo):
    r = acervo.delete("/squad/v3/methods/swot", headers=ADMIN)
    assert r.status_code == 409, r.text
    assert r.json()["referenciado_por"] == [
        {"entidade": "expert", "slug": "analista", "name": AGENTE["name"]}
    ]
    r = acervo.delete("/squad/v3/methods/rubrica", headers=ADMIN)
    assert r.status_code == 409, r.text
    assert r.json()["referenciado_por"] == [
        {"entidade": "squad", "slug": "comite", "name": SQUAD["name"]}
    ]


def test_referenciador_arquivado_nao_conta(acervo):
    """Arquivar o squad libera a rubrica que só ele usava."""
    assert acervo.delete("/squad/v3/squads/comite", headers=ADMIN).status_code == 204
    assert acervo.delete("/squad/v3/methods/rubrica", headers=ADMIN).status_code == 204
    assert acervo.post("/squad/v3/methods/rubrica/restore", headers=ADMIN).status_code == 200


def test_arquivado_e_restaurado(client, engine):
    criar(client, "methods", corpo(METODO, slug="solto"))
    assert client.delete("/squad/v3/methods/solto", headers=ADMIN).status_code == 204
    assert client.get("/squad/v3/methods/solto", headers=LEITOR).status_code == 404
    assert sql(engine, f"SELECT archived_at IS NOT NULL FROM {S}.method WHERE slug='solto'") == [
        (True,)
    ]
    r = client.post("/squad/v3/methods/solto/restore", headers=ADMIN)
    assert r.status_code == 200 and r.json()["name"] == METODO["name"]

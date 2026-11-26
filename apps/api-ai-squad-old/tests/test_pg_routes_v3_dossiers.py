"""`/squad/v3/dossiers` no banco: fatias compostas, versionadas uma a uma (P-4)."""

from __future__ import annotations

import pytest

from _v3_apoio import (  # noqa: F401 — fixtures entram pelo nome
    ADMIN,
    AGENTE,
    DOSSIE,
    LEITOR,
    SQUAD,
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

CAMINHO = "/squad/v3/dossiers/setor"


def _versoes_das_fatias(engine) -> dict[str, list[tuple[int, str]]]:
    linhas = sql(
        engine,
        f"SELECT s.filename, v.version, v.status FROM {S}.dossier_slice s "
        f"JOIN {S}.dossier_slice_version v ON v.dossier_slice_id = s.id "
        "ORDER BY s.filename, v.version",
    )
    saida: dict[str, list] = {}
    for filename, version, status in linhas:
        saida.setdefault(filename, []).append((version, status))
    return saida


def test_criar_grava_fatias_publicadas(acervo, engine):
    assert _versoes_das_fatias(engine) == {"a.md": [(1, "published")], "b.md": [(1, "published")]}
    ficha = acervo.get(CAMINHO, headers=LEITOR).json()
    # As fatias-base não mandam `sources`; a ficha devolve o default do contrato.
    assert ficha["slices"] == [{**f, "sources": []} for f in DOSSIE["slices"]]


def test_lista_conta_fatias(acervo):
    (item,) = acervo.get("/squad/v3/dossiers", headers=LEITOR).json()
    assert item["slices_count"] == 2


def test_put_igual_inalterado(acervo, engine):
    r = acervo.put(CAMINHO, json=DOSSIE, headers=ADMIN)
    assert r.json()["acao"] == "inalterado", r.text
    assert versoes(engine, "dossier", "setor") == [(1, "published")]


def test_editar_so_uma_fatia_nao_versiona_as_outras(acervo, engine):
    novo = corpo(DOSSIE)
    novo["slices"][1]["body"] = "pix mudou"
    r = acervo.put(CAMINHO, json=novo, headers=ADMIN)
    assert r.json() == {"slug": "setor", "version": 2, "status": "published",
                        "acao": "nova_versao"}, r.text
    assert _versoes_das_fatias(engine) == {
        "a.md": [(1, "published")],
        "b.md": [(1, "published"), (2, "published")],
    }
    fatias = {f["filename"]: f for f in acervo.get(CAMINHO, headers=LEITOR).json()["slices"]}
    assert fatias["b.md"]["body"] == "pix mudou"


def test_fatia_nova_entra(acervo, engine):
    novo = corpo(DOSSIE)
    novo["slices"].append({"filename": "c.md", "slice": "Open finance", "ordinal": 2})
    assert acervo.put(CAMINHO, json=novo, headers=ADMIN).status_code == 200
    assert _versoes_das_fatias(engine)["c.md"] == [(1, "published")]
    (item,) = acervo.get("/squad/v3/dossiers", headers=LEITOR).json()
    assert item["slices_count"] == 3


def test_fatia_omitida_422(acervo, engine):
    novo = corpo(DOSSIE)
    novo["slices"] = novo["slices"][:1]
    r = acervo.put(CAMINHO, json=novo, headers=ADMIN)
    assert r.status_code == 422, r.text
    assert "b.md" in r.text
    assert versoes(engine, "dossier", "setor") == [(1, "published")]


def test_fatia_repetida_422(client):
    novo = corpo(DOSSIE)
    novo["slices"].append(dict(novo["slices"][0]))
    assert client.post("/squad/v3/dossiers", json=novo, headers=ADMIN).status_code == 422


def test_em_uso_por_fatia_do_agente_e_por_assento(acervo):
    r = acervo.delete(CAMINHO, headers=ADMIN)
    assert r.status_code == 409, r.text
    assert r.json()["referenciado_por"] == [
        {"entidade": "expert", "slug": "analista", "name": AGENTE["name"]},
        {"entidade": "squad", "slug": "comite", "name": SQUAD["name"]},
    ]


def test_dossie_usado_so_via_fatia(acervo, engine):
    """Só a aresta de FATIA aponta o dossiê — ainda assim ele está em uso.

    A v3 sempre grava as duas arestas (`expert_dossier` e `expert_dossier_slice`); o
    arranjo apaga a de grupo para provar que a consulta por fatia existe por si.
    """
    criar(acervo, "dossiers", corpo(DOSSIE, slug="outro"))
    criar(acervo, "agents", corpo(AGENTE, slug="leitor", methods=[], dossiers=[
        {"dossier_slug": "outro", "slices": [{"filename": "b.md"}]},
    ]))
    sql(engine, f"DELETE FROM {S}.expert_dossier WHERE dossier_id = "
                f"(SELECT id FROM {S}.dossier WHERE slug = 'outro')")

    r = acervo.delete("/squad/v3/dossiers/outro", headers=ADMIN)
    assert r.status_code == 409, r.text
    assert r.json()["referenciado_por"] == [
        {"entidade": "expert", "slug": "leitor", "name": AGENTE["name"]}
    ]


def test_livre_arquiva(client):
    criar(client, "dossiers", DOSSIE)
    assert client.delete(CAMINHO, headers=ADMIN).status_code == 204
    assert client.get("/squad/v3/dossiers", headers=LEITOR).json() == []

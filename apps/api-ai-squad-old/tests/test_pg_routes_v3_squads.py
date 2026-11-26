"""`/squad/v3/squads` no banco: elenco, promoção do rascunho da carga, herança do juiz."""

from __future__ import annotations

import pytest

from _v3_apoio import (  # noqa: F401 — fixtures entram pelo nome
    ADMIN,
    LEITOR,
    READOUT,
    SQUAD,
    S,
    acervo,
    client,
    corpo,
    engine,
    sql,
    versoes,
)

pytestmark = pytest.mark.pg

CAMINHO = "/squad/v3/squads/comite"


def _rascunho_da_carga(engine, slug: str = "em-andamento") -> None:
    """Um squad como a carga de `squads-inprogress/` o deixa: só um rascunho, sem publicada."""
    (ident,) = sql(engine, f"INSERT INTO {S}.squad (slug) VALUES (:s) RETURNING id", s=slug)[0]
    sql(
        engine,
        f"INSERT INTO {S}.squad_version (squad_id, version, status, content_hash, name, origin, "
        "source_path, quality_gate_judge_model) "
        "VALUES (:i, 1, 'draft', 'hash-do-arquivo', 'Em andamento', 'squads-inprogress', "
        "'squads-inprogress/x.yaml', 'juiz-secreto')",
        i=ident,
    )


def test_ficha_completa_por_slug(acervo):
    ficha = acervo.get(CAMINHO, headers=LEITOR).json()
    assert ficha["members"] == SQUAD["members"]
    assert ficha["quality_gate_rubric"] == "rubrica"
    assert ficha["readout_template"] == READOUT
    assert ficha["synthesizer_fallback_agent_slug"] == "analista"
    assert ficha["phases"][0]["tasks"] == {"analista": "abrir"}
    assert ficha["phases"][0]["slots"] == {"s": "v"}
    assert ficha["roles"][0]["hint"] == "números"


def test_criar_nasce_panel(acervo, engine):
    assert sql(engine, f"SELECT origin, source_path FROM {S}.squad_version") == [("panel", None)]
    (item,) = acervo.get("/squad/v3/squads", headers=LEITOR).json()
    assert item["origin"] == "panel" and item["members_count"] == 1


def test_put_igual_inalterado(acervo, engine):
    assert acervo.put(CAMINHO, json=SQUAD, headers=ADMIN).json()["acao"] == "inalterado"
    assert versoes(engine, "squad", "comite") == [(1, "published")]


def test_put_novo_elenco_v2(acervo, engine):
    novo = corpo(SQUAD, roles=SQUAD["roles"] + [{"role_id": "juiz", "ordinal": 1}])
    r = acervo.put(CAMINHO, json=novo, headers=ADMIN)
    assert r.json()["acao"] == "nova_versao", r.text
    assert versoes(engine, "squad", "comite") == [(1, "published"), (2, "published")]
    # A v1 conserva o elenco dela.
    assert sql(
        engine,
        f"SELECT v.version, count(r.*) FROM {S}.squad_version v "
        f"JOIN {S}.squad_role r ON r.squad_version_id = v.id GROUP BY 1 ORDER BY 1",
    ) == [(1, 1), (2, 2)]


def test_agente_inexistente_422_nada_gravado(acervo, engine):
    novo = corpo(SQUAD, members=[{"agent_slug": "fantasma", "role_id": "analista", "ordinal": 0}])
    r = acervo.put(CAMINHO, json=novo, headers=ADMIN)
    assert r.status_code == 422 and "fantasma" in r.text
    assert versoes(engine, "squad", "comite") == [(1, "published")]


def test_readout_de_categoria_errada_422(acervo):
    r = acervo.put(CAMINHO, json=corpo(SQUAD, readout_template="methods/swot.html"),
                   headers=ADMIN)
    assert r.status_code == 422, r.text


def test_rascunho_da_carga_listado_e_reescrito_no_put(client, engine):
    """R8: o rascunho é reescrito no lugar; não nasce um segundo (INV-08). E, desde D-8
    (28/09/2026), NÃO é promovido: o PUT não muda status."""
    _rascunho_da_carga(engine)
    (item,) = client.get("/squad/v3/squads", headers=LEITOR).json()
    assert (item["status"], item["version"]) == ("draft", 1)

    ficha = client.get("/squad/v3/squads/em-andamento", headers=LEITOR).json()
    assert ficha["status"] == "draft"
    corpo_da_ficha = {k: v for k, v in ficha.items()
                      if k not in ("version", "status", "updated_at", "published_at")}

    # Igual, é `inalterado` também para rascunho; muda o nome para forçar a reescrita.
    assert client.put(
        "/squad/v3/squads/em-andamento", json=corpo_da_ficha, headers=ADMIN
    ).json()["acao"] == "inalterado"
    corpo_da_ficha["name"] = "Em andamento (revisto)"
    r = client.put("/squad/v3/squads/em-andamento", json=corpo_da_ficha, headers=ADMIN)
    assert r.json() == {"slug": "em-andamento", "version": 1, "status": "draft",
                        "acao": "salvar_rascunho"}, r.text
    assert versoes(engine, "squad", "em-andamento") == [(1, "draft")]
    linha = sql(
        engine,
        f"SELECT v.origin, v.quality_gate_judge_model, i.published_version_id IS NULL, "
        f"v.published_at IS NULL FROM {S}.squad i "
        f"JOIN {S}.squad_version v ON v.squad_id = i.id WHERE i.slug = 'em-andamento'",
    )
    # A procedência e o juiz sobrevivem à reescrita (P-2).
    assert linha == [("squads-inprogress", "juiz-secreto", True, True)]


def test_juiz_nunca_sai(client, engine):
    _rascunho_da_carga(engine)
    for r in (client.get("/squad/v3/squads", headers=LEITOR),
              client.get("/squad/v3/squads/em-andamento", headers=LEITOR)):
        assert r.status_code == 200
        assert "juiz-secreto" not in r.text and "judge" not in r.text


def test_squad_nunca_em_uso(acervo):
    assert acervo.delete(CAMINHO, headers=ADMIN).status_code == 204
    assert acervo.get("/squad/v3/squads", headers=LEITOR).json() == []
    r = acervo.post(f"{CAMINHO}/restore", headers=ADMIN)
    assert r.status_code == 200 and r.json()["members"] == SQUAD["members"]


def test_squad_do_cliente_invisivel(client, engine):
    """P-1: o squad que o Estúdio grava para um cliente não aparece na v3."""
    sql(engine, f"INSERT INTO {S}.squad (slug, tenant_id) VALUES ('comite', 'cliente-a')")
    assert client.get("/squad/v3/squads", headers=LEITOR).json() == []
    assert client.get(CAMINHO, headers=LEITOR).status_code == 404
    # E o mesmo slug no compartilhado continua livre para criar.
    r = client.post("/squad/v3/squads", json=corpo(SQUAD, members=[], quality_gate_rubric=None,
                                                    readout_template=None,
                                                    synthesizer_fallback_agent_slug=None),
                    headers=ADMIN)
    assert r.status_code == 201, r.text

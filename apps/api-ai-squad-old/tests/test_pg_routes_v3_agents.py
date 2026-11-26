"""`/squad/v3/agents` chegando ao banco: versão, herança de `model`, arquivamento.

A borda (401/403/422 de forma) está em `test_routes_v3_borda.py`, sem Postgres. Aqui é o
que só o banco prova. Como o agente é a entidade com mais arestas (método, dossiê,
fatia) e a única com campo sensível na versão (`model`, `persona`), é aqui que o roteiro
comum às quatro entidades é mais completo; os outros arquivos repetem o essencial e
cobrem o que é próprio de cada uma.
"""

from __future__ import annotations

import pytest

from _v3_apoio import (  # noqa: F401 — fixtures entram pelo nome
    ADMIN,
    AGENTE,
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

FICHA = "/squad/v3/agents/analista"


@pytest.mark.usefixtures("acervo")
def test_criar_v1_publicada(engine):
    linha = sql(
        engine,
        f"SELECT i.tenant_id, i.created_by, v.version, v.status, v.published_at IS NOT NULL, "
        f"i.published_version_id = v.id, v.source_path FROM {S}.expert i "
        f"JOIN {S}.expert_version v ON v.expert_id = i.id WHERE i.slug = 'analista'",
    )
    assert linha == [(None, ADMIN["x-user-sub"], 1, "published", True, True, None)]


def test_ficha_devolve_o_que_foi_gravado_com_arestas_por_slug(acervo):
    r = acervo.get(FICHA, headers=LEITOR)
    assert r.status_code == 200, r.text
    ficha = r.json()
    assert ficha["version"] == 1 and ficha["status"] == "published"
    assert ficha["methods"] == AGENTE["methods"]
    assert ficha["dossiers"] == AGENTE["dossiers"]
    assert ficha["persona"] == AGENTE["persona"]


def test_lista_sem_persona_e_sem_model(acervo):
    r = acervo.get("/squad/v3/agents", headers=LEITOR)
    assert r.status_code == 200, r.text
    (item,) = r.json()
    assert item["slug"] == "analista" and item["archetype"] == "expert"
    assert "persona" not in item and "model" not in item


def test_slug_tomado_409(acervo):
    r = acervo.post("/squad/v3/agents", json=AGENTE, headers=ADMIN)
    assert r.status_code == 409, r.text


def test_put_cria_v2_e_v1_intacta(acervo, engine):
    antes = sql(engine, f"SELECT name, persona FROM {S}.expert_version WHERE version = 1")
    r = acervo.put(FICHA, json=corpo(AGENTE, name="Analista sênior"), headers=ADMIN)
    assert r.status_code == 200, r.text
    assert r.json() == {"slug": "analista", "version": 2, "status": "published",
                        "acao": "nova_versao"}
    assert versoes(engine, "expert", "analista") == [(1, "published"), (2, "published")]
    # INV-10: a publicada anterior não foi reescrita.
    assert sql(engine, f"SELECT name, persona FROM {S}.expert_version WHERE version = 1") == antes
    assert acervo.get(FICHA, headers=LEITOR).json()["name"] == "Analista sênior"


def test_put_igual_inalterado(acervo, engine):
    r = acervo.put(FICHA, json=AGENTE, headers=ADMIN)
    assert r.status_code == 200, r.text
    assert r.json()["acao"] == "inalterado"
    assert versoes(engine, "expert", "analista") == [(1, "published")]


def test_put_igual_em_outra_ordem_inalterado(acervo):
    """A ordem das arestas no corpo não é conteúdo: vale o `ordinal`."""
    criar(acervo, "methods", {"slug": "cinco-porques", "name": "5 porquês", "kind": "technique"})
    dois = corpo(AGENTE, methods=[
        {"method_slug": "swot", "purpose": "mapear", "modes": ["x"], "ordinal": 0},
        {"method_slug": "cinco-porques", "purpose": None, "modes": [], "ordinal": 1},
    ])
    acervo.put(FICHA, json=dois, headers=ADMIN)
    invertido = corpo(dois, methods=list(reversed(dois["methods"])))

    r = acervo.put(FICHA, json=invertido, headers=ADMIN)
    assert r.json()["acao"] == "inalterado", r.text


def test_get_depois_put_da_ficha_inalterado(acervo):
    """O fluxo do front: GET → PUT sem editar. A ficha É o corpo mais metadados.

    ⚠ As asserções de PRESENÇA abaixo são a rede da F-2 (design). O `PUT` é substituição
    total e o pydantic preenche o que falta com o default, então todo campo que a ficha
    devolve mas o cliente não reenvia é ZERADO em silêncio. Enquanto a ficha trouxer estes
    campos e o front reenviar a ficha inteira, o round-trip é seguro; o dia em que um campo
    novo entrar no corpo sem entrar na ficha, é aqui que se descobre.
    """
    ficha = acervo.get(FICHA, headers=LEITOR).json()
    # Os quatro que o `StudioAgent` do front NÃO modela — é por eles que a F-2 existe.
    for chave in ("uses_methods", "uses_dossiers", "uses_datasets", "default_knowledge"):
        assert chave in ficha, f"{chave} sumiu da ficha: o PUT do front vai zerá-lo"
    # E os três do crachá, que entraram em `b4d7f2e6c318`.
    for chave in ("avatar_url", "group", "traits"):
        assert chave in ficha, f"{chave} sumiu da ficha"

    corpo_da_ficha = {k: v for k, v in ficha.items()
                      if k not in ("version", "status", "updated_at", "published_at")}
    r = acervo.put(FICHA, json=corpo_da_ficha, headers=ADMIN)
    assert r.status_code == 200, r.text
    assert r.json()["acao"] == "inalterado"


def test_put_que_omite_campo_nao_modelado_zera_o_campo(acervo):
    """A F-2 tornada executável: o perigo existe, e é assim que ele se manifesta.

    Este teste NÃO descreve um bug — descreve o contrato. `PUT` é substituição total, e
    omitir é dizer "vazio", não "não mexa". O `AGENTE` de apoio tem `uses_methods=True` e
    `uses_dossiers=True`; um corpo mínimo sem eles derruba os dois para o default.

    É exatamente por isso que o front guarda a ficha CRUA e monta o corpo a partir dela
    (TD-5), em vez de reconstruir o corpo do `StudioAgent` — que não modela estes campos.
    """
    antes = acervo.get(FICHA, headers=LEITOR).json()
    assert antes["uses_methods"] is True and antes["uses_dossiers"] is True

    minimo = {"slug": "analista", "name": antes["name"], "archetype": antes["archetype"]}
    r = acervo.put(FICHA, json=minimo, headers=ADMIN)
    assert r.status_code == 200, r.text

    depois = acervo.get(FICHA, headers=LEITOR).json()
    assert depois["uses_methods"] is False
    assert depois["uses_dossiers"] is False
    assert depois["default_knowledge"] == []
    assert depois["persona"] is None


def test_put_inexistente_404(acervo):
    r = acervo.put("/squad/v3/agents/fantasma", json=corpo(AGENTE, slug="fantasma"),
                   headers=ADMIN)
    assert r.status_code == 404, r.text


def test_get_inexistente_404(acervo):
    assert acervo.get("/squad/v3/agents/fantasma", headers=LEITOR).status_code == 404


def test_metodo_inexistente_422_nada_gravado(acervo, engine):
    r = acervo.put(FICHA, json=corpo(AGENTE, methods=[
        {"method_slug": "nao-existe", "ordinal": 0},
    ]), headers=ADMIN)
    assert r.status_code == 422, r.text
    assert "nao-existe" in r.text
    assert versoes(engine, "expert", "analista") == [(1, "published")]


def test_fatia_inexistente_422(acervo):
    r = acervo.put(FICHA, json=corpo(AGENTE, dossiers=[
        {"dossier_slug": "setor", "slices": [{"filename": "z.md"}]},
    ]), headers=ADMIN)
    assert r.status_code == 422, r.text
    assert "z.md" in r.text


def test_metodo_arquivado_422(acervo):
    criar(acervo, "methods", {"slug": "velho", "name": "Velho", "kind": "technique"})
    assert acervo.delete("/squad/v3/methods/velho", headers=ADMIN).status_code == 204
    r = acervo.put(FICHA, json=corpo(AGENTE, methods=[{"method_slug": "velho", "ordinal": 0}]),
                   headers=ADMIN)
    assert r.status_code == 422, r.text


def test_model_herdado_e_ausente_da_resposta(acervo, engine):
    """P-2: o `model` configurado no banco sobrevive à edição e nunca sai."""
    # O trigger de INV-10 recusa alterar a publicada; o arranjo o desliga só neste UPDATE,
    # que simula o `model` que o ingestor gravaria a partir do frontmatter do agente.
    with engine.begin() as c:
        c.exec_driver_sql(f"ALTER TABLE {S}.expert_version DISABLE TRIGGER USER")
        c.exec_driver_sql(f"UPDATE {S}.expert_version SET model = 'modelo-secreto'")
        c.exec_driver_sql(f"ALTER TABLE {S}.expert_version ENABLE TRIGGER USER")
    r = acervo.put(FICHA, json=corpo(AGENTE, description="outra"), headers=ADMIN)
    assert r.json()["version"] == 2
    assert sql(engine, f"SELECT model FROM {S}.expert_version WHERE version = 2") == [
        ("modelo-secreto",)
    ]
    for resposta in (acervo.get(FICHA, headers=LEITOR), acervo.get("/squad/v3/agents",
                                                                    headers=LEITOR)):
        assert "modelo-secreto" not in resposta.text
        assert '"model"' not in resposta.text


def test_delete_em_uso_409_lista(acervo, engine):
    r = acervo.delete(FICHA, headers=ADMIN)
    assert r.status_code == 409, r.text
    assert r.json()["referenciado_por"] == [
        {"entidade": "squad", "slug": "comite", "name": SQUAD["name"]}
    ]
    assert sql(engine, f"SELECT archived_at FROM {S}.expert WHERE slug = 'analista'") == [(None,)]


def test_delete_livre_204_some_da_lista_e_restore(acervo, engine):
    criar(acervo, "agents", corpo(AGENTE, slug="avulso", methods=[], dossiers=[]))
    assert acervo.delete("/squad/v3/agents/avulso", headers=ADMIN).status_code == 204

    slugs = [a["slug"] for a in acervo.get("/squad/v3/agents", headers=LEITOR).json()]
    assert "avulso" not in slugs
    assert acervo.get("/squad/v3/agents/avulso", headers=LEITOR).status_code == 404
    assert acervo.put("/squad/v3/agents/avulso", json=corpo(AGENTE, slug="avulso"),
                      headers=ADMIN).status_code == 404
    assert acervo.delete("/squad/v3/agents/avulso", headers=ADMIN).status_code == 404
    assert sql(engine, f"SELECT archived_by FROM {S}.expert WHERE slug = 'avulso'") == [
        (ADMIN["x-user-sub"],)
    ]
    # Versões intactas.
    assert versoes(engine, "expert", "avulso") == [(1, "published")]

    r = acervo.post("/squad/v3/agents", json=corpo(AGENTE, slug="avulso"), headers=ADMIN)
    assert r.status_code == 409 and "restaur" in r.text

    r = acervo.post("/squad/v3/agents/avulso/restore", headers=ADMIN)
    assert r.status_code == 200, r.text
    assert r.json()["slug"] == "avulso"
    assert acervo.post("/squad/v3/agents/avulso/restore", headers=ADMIN).status_code == 404


def test_agente_so_em_versao_antiga_de_squad_nao_conta(acervo):
    """P-5: tirar o agente do squad libera o arquivamento, mesmo com a v1 do squad apontando."""
    criar(acervo, "agents", corpo(AGENTE, slug="substituto", methods=[], dossiers=[]))
    novo = corpo(SQUAD, members=[{"agent_slug": "substituto", "role_id": "analista",
                                  "ordinal": 0}], synthesizer_fallback_agent_slug=None)
    assert acervo.put("/squad/v3/squads/comite", json=novo, headers=ADMIN).status_code == 200
    assert acervo.delete(FICHA, headers=ADMIN).status_code == 204


def test_fallback_do_sintetizador_conta_como_uso(acervo):
    criar(acervo, "agents", corpo(AGENTE, slug="substituto", methods=[], dossiers=[]))
    novo = corpo(SQUAD, members=[{"agent_slug": "substituto", "role_id": "analista",
                                  "ordinal": 0}])  # fallback continua sendo `analista`
    acervo.put("/squad/v3/squads/comite", json=novo, headers=ADMIN)
    assert acervo.delete(FICHA, headers=ADMIN).status_code == 409


def test_arquivado_some_da_sugestao_de_elenco(acervo, engine):
    """R18: `scoping` deixa de oferecer o arquivado."""
    from ai_crew import scoping

    criar(acervo, "agents", corpo(AGENTE, slug="avulso", methods=[], dossiers=[]))
    acervo.delete("/squad/v3/agents/avulso", headers=ADMIN)
    with engine.connect() as c:
        visiveis = {e.slug for e in scoping.experts_visiveis(c, S, "cliente-a")}
        do_acervo = {e.slug for e in scoping.experts_do_acervo(c, S, "cliente-a")}
    assert "analista" in visiveis and "avulso" not in visiveis
    assert "analista" in do_acervo and "avulso" not in do_acervo


def test_escrita_de_squad_do_cliente_nao_aparece(acervo, engine):
    """P-1: identidade com `tenant_id` fica fora da v3, mesmo com o mesmo slug."""
    sql(engine, f"INSERT INTO {S}.expert (slug, tenant_id) VALUES ('so-do-cliente', 'cliente-a')")
    assert acervo.get("/squad/v3/agents/so-do-cliente", headers=LEITOR).status_code == 404
    slugs = [a["slug"] for a in acervo.get("/squad/v3/agents", headers=LEITOR).json()]
    assert "so-do-cliente" not in slugs


# ── Crachá: avatar, grupo e traços (`b4d7f2e6c318`) ─────────────────────────────────────
#
# Os três campos que a tela do Estúdio mostra e edita. Antes vinham da vitrine
# `crew.experts`, que é derivada — a tela editava campos que ninguém gravava. Aqui é onde
# se prova que agora são autorados, versionados e que sobrevivem ao round-trip.

CRACHA = {"avatar_url": "/avatars/peep-12.svg", "group": "Inovação", "traits": ["cético", "direto"]}


def test_post_com_cracha_e_get_devolve_os_tres(acervo):
    criar(acervo, "agents", corpo(AGENTE, slug="com-cracha", **CRACHA))
    ficha = acervo.get("/squad/v3/agents/com-cracha", headers=LEITOR).json()
    assert ficha["avatar_url"] == CRACHA["avatar_url"]
    assert ficha["group"] == CRACHA["group"]
    assert ficha["traits"] == CRACHA["traits"]


def test_o_contrato_diz_group_e_nunca_group_label(acervo):
    """TD-1: a COLUNA é `group_label` (`GROUP` é reservada no SQL), o CONTRATO é `group`.

    Se `group_label` vazar para a resposta, o front quebra — e se o alias sumir, a tela
    passa a mandar uma chave que o `extra="forbid"` recusa com 422.
    """
    criar(acervo, "agents", corpo(AGENTE, slug="so-group", **CRACHA))
    ficha = acervo.get("/squad/v3/agents/so-group", headers=LEITOR).json()
    assert "group" in ficha
    assert "group_label" not in ficha


def test_put_do_cracha_cria_versao_e_a_anterior_fica_intacta(acervo, engine):
    criar(acervo, "agents", corpo(AGENTE, slug="edita-cracha", **CRACHA))
    novo = corpo(AGENTE, slug="edita-cracha", avatar_url="/avatars/peep-99.svg",
                 group="Estratégia", traits=["analítico"])
    r = acervo.put("/squad/v3/agents/edita-cracha", json=novo, headers=ADMIN)
    assert r.status_code == 200, r.text
    assert r.json()["acao"] != "inalterado"

    ficha = acervo.get("/squad/v3/agents/edita-cracha", headers=LEITOR).json()
    assert (ficha["avatar_url"], ficha["group"], ficha["traits"]) == (
        "/avatars/peep-99.svg", "Estratégia", ["analítico"],
    )
    # A versão anterior continua com o crachá dela — versionar é guardar, não sobrescrever.
    antigas = sql(
        engine,
        f"SELECT v.version, v.avatar_url, v.group_label, v.traits FROM {S}.expert_version v "
        f"JOIN {S}.expert i ON i.id = v.expert_id WHERE i.slug = 'edita-cracha' "
        "ORDER BY v.version",
    )
    assert len(antigas) >= 2
    assert (antigas[0][1], antigas[0][2], antigas[0][3]) == (
        CRACHA["avatar_url"], CRACHA["group"], CRACHA["traits"],
    )


def test_o_cracha_vem_na_lista_e_nao_so_na_ficha(acervo):
    """Sem isso o card da lista precisaria de uma chamada por agente."""
    criar(acervo, "agents", corpo(AGENTE, slug="na-lista", **CRACHA))
    lista = acervo.get("/squad/v3/agents", headers=LEITOR).json()
    item = next(a for a in lista if a["slug"] == "na-lista")
    assert item["avatar_url"] == CRACHA["avatar_url"]
    assert item["group"] == CRACHA["group"]
    assert item["traits"] == CRACHA["traits"]
    # `persona` continua fora do resumo (P-3): o crachá é público, o system prompt não.
    assert "persona" not in item


def test_agente_sem_cracha_nasce_nulo_e_com_lista_vazia(acervo):
    """Sem backfill: quem não escolheu fica `None`/`None`/`[]` — e `[]`, não `None`."""
    ficha = acervo.get(FICHA, headers=LEITOR).json()
    assert ficha["avatar_url"] is None
    assert ficha["group"] is None
    assert ficha["traits"] == []

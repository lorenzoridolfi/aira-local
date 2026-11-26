"""As rotas do acervo de dossiês chegando ao banco.

A borda (401/403/422) está em `test_routes_studio_dossiers.py`, sem Postgres. Aqui é o
que só o banco prova: que a listagem monta a forma que a tela espera, que o corpo sai um
documento por vez, e que o arquivado some das duas.

⚠ O `TestClient` precisa do LIFESPAN ativo (`__enter__`), senão ele abre e fecha um event
loop por request e o engine asyncpg cacheado entre eles morre com *"got Future attached to
a different loop"* na segunda chamada. Molde: `test_pg_routes_studio.py`.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

import tenant
from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

S = AI_CREW_SCHEMA
SUB, TENANT = "sub-do-autor", "cliente-a"
H = {"x-user-sub": SUB, "x-tenant-id": TENANT}
#: Ler NÃO exige o papel (D-7): estes headers são os de quem só consome.
H_SEM_PAPEL = {"x-user-sub": "sub-qualquer", "x-tenant-id": TENANT}
#: Escrever exige `mjv-admin` (D-3). Só a curadoria da MJV mexe no acervo.
H_ADMIN = {**H, "x-app-roles": "mjv-admin"}

ACERVO = "/squad/studio/dossiers"


class _DiretorioFalso:
    async def mjv_atribuido(self, _user_id, _customer_id):
        return False

    async def customer_default_mjv(self, _user_id):
        return None


@pytest.fixture
def client(prepared_db):
    import main

    assert prepared_db
    main.app.dependency_overrides[tenant.get_user_directory] = lambda: _DiretorioFalso()
    c = TestClient(main.app)
    c.__enter__()
    try:
        yield c
    finally:
        main.app.dependency_overrides.pop(tenant.get_user_directory, None)
        c.__exit__(None, None, None)


@pytest.fixture
def espia(prepared_db):
    """Conexão SÍNCRONA à parte, para montar o cenário e olhar o que a rota vê.

    ⚠ **`AUTOCOMMIT`, e não `eng.begin()`.** Aqui esta conexão ESCREVE o cenário antes de
    a rota ler, e a rota lê por OUTRA conexão (a do pool asyncpg do `db.py`). Dentro de um
    `begin()`, o `INSERT` só seria visível no commit — que acontece no teardown da
    fixture, depois do corpo do teste. O resultado é um 404 em cima de linha que existe, e
    que some quando se olha o banco à mão: o pior tipo de falha de teste.

    Diferente do `espia` de `test_pg_routes_studio.py`, que só LÊ depois de a rota gravar
    e por isso não precisa disto.
    """
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    with eng.connect().execution_options(isolation_level="AUTOCOMMIT") as c:
        yield c
    eng.dispose()


def _dossie(conn, slug: str, *, autor=None, nome="Setor financeiro", tenant=None) -> int:
    """`autor=None` é o dossiê do INGESTOR — `created_by` vazio marca a origem `files`."""
    did = conn.execute(
        text(f"INSERT INTO {S}.dossier (slug, tenant_id, created_by) "
             "VALUES (:s, :t, :c) RETURNING id"),
        {"s": slug, "t": tenant, "c": autor},
    ).scalar_one()
    vid = conn.execute(
        text(
            f"INSERT INTO {S}.dossier_version "
            "(dossier_id, version, status, content_hash, name, description, sources, "
            " index_body, source_path, published_at) "
            "VALUES (:d, 1, 'published', :h, :n, 'Panorama regulatório', :src, '', :sp, now()) "
            "RETURNING id"
        ),
        {"d": did, "h": f"{slug}-v1", "n": nome, "src": ["BCB", "Febraban"],
         "sp": None if autor else f"crew_data/library/knowledge/{slug}/INDEX.md"},
    ).scalar_one()
    conn.execute(
        text(f"UPDATE {S}.dossier SET published_version_id = :v WHERE id = :d"),
        {"v": vid, "d": did},
    )
    return did


def _fatia(conn, dossier_id: int, filename: str, *, ordinal: int, body: str = "# Pix\n") -> int:
    sid = conn.execute(
        text(f"INSERT INTO {S}.dossier_slice (dossier_id, filename) VALUES (:d, :f) "
             "RETURNING id"),
        {"d": dossier_id, "f": filename},
    ).scalar_one()
    vid = conn.execute(
        text(
            f"INSERT INTO {S}.dossier_slice_version "
            "(dossier_slice_id, version, status, content_hash, slice, sources, body, ordinal, "
            " published_at) "
            "VALUES (:s, 1, 'published', :h, :sl, :src, :b, :o, now()) RETURNING id"
        ),
        {"s": sid, "h": f"{filename}-v1", "sl": "Pix", "src": ["BCB Res. 1"],
         "b": body, "o": ordinal},
    ).scalar_one()
    conn.execute(
        text(f"UPDATE {S}.dossier_slice SET published_version_id = :v WHERE id = :s"),
        {"v": vid, "s": sid},
    )
    return sid


# ── GET /studio/dossiers ─────────────────────────────────────────────────────


def test_a_listagem_monta_a_forma_que_a_tela_espera(client, espia):
    did = _dossie(espia, "setor-financeiro")
    _fatia(espia, did, "03-pix.md", ordinal=3, body="# Pix\n\nArranjo instantâneo.")

    r = client.get(ACERVO, headers=H)

    assert r.status_code == 200, r.text
    (dossie,) = r.json()["dossiers"]
    assert dossie["slug"] == "setor-financeiro"
    assert dossie["name"] == "Setor financeiro"
    assert dossie["sources"] == ["BCB", "Febraban"]
    assert dossie["origin"] == "files"
    assert dossie["updatedAt"] is not None

    (fatia,) = dossie["slices"]
    assert fatia["filename"] == "03-pix.md"
    assert fatia["slice"] == "Pix"
    assert fatia["ordinal"] == 3
    assert fatia["sources"] == ["BCB Res. 1"]
    assert fatia["size"] == len("# Pix\n\nArranjo instantâneo.".encode())


def test_a_listagem_nunca_devolve_o_corpo(client, espia):
    """RF-1: 238,3 KB de corpo contra 8,9 KB de metadado, e a busca da tela nem olha o
    conteúdo. A asserção é da AUSÊNCIA da chave — não do valor."""
    did = _dossie(espia, "setor-financeiro")
    _fatia(espia, did, "03-pix.md", ordinal=3)

    corpo = r"%s" % client.get(ACERVO, headers=H).text

    (dossie,) = client.get(ACERVO, headers=H).json()["dossiers"]
    assert "body" not in dossie["slices"][0]
    assert "body" not in corpo, "nem no JSON cru, em nível nenhum"
    assert "indexBody" not in corpo


def test_a_listagem_responde_a_quem_nao_tem_o_papel(client, espia):
    """Ler o acervo é de todo mundo (D-7 / R18-AC3). Só escrever exige `mjv-admin`."""
    _dossie(espia, "setor-financeiro")

    assert client.get(ACERVO, headers=H_SEM_PAPEL).status_code == 200


def test_o_dossie_arquivado_nao_aparece(client, espia):
    _dossie(espia, "setor-financeiro")
    did = _dossie(espia, "aposentado", nome="Aposentado")
    espia.execute(
        text(f"UPDATE {S}.dossier SET archived_at = now() WHERE id = :d"), {"d": did}
    )

    slugs = [d["slug"] for d in client.get(ACERVO, headers=H).json()["dossiers"]]

    assert slugs == ["setor-financeiro"]


def test_a_slice_arquivada_nao_aparece_no_dossie_que_continua(client, espia):
    did = _dossie(espia, "setor-financeiro")
    _fatia(espia, did, "01-pix.md", ordinal=1)
    sid = _fatia(espia, did, "02-open-banking.md", ordinal=2)
    espia.execute(
        text(f"UPDATE {S}.dossier_slice SET archived_at = now() WHERE id = :s"), {"s": sid}
    )

    (dossie,) = client.get(ACERVO, headers=H).json()["dossiers"]

    assert [f["filename"] for f in dossie["slices"]] == ["01-pix.md"]


def test_a_origem_distingue_o_do_motor_do_escrito_na_tela(client, espia):
    _dossie(espia, "setor-financeiro", autor=None)
    _dossie(espia, "open-finance", autor=SUB, nome="Open Finance")

    por_slug = {d["slug"]: d for d in client.get(ACERVO, headers=H).json()["dossiers"]}

    assert por_slug["setor-financeiro"]["origin"] == "files"
    assert por_slug["open-finance"]["origin"] == "panel"


def test_a_listagem_sem_identidade_e_401(client):
    assert client.get(ACERVO).status_code == 401


# ── GET /studio/dossiers/{slug}/slices/{filename} ────────────────────────────


def _slice_url(slug: str, filename: str) -> str:
    return f"{ACERVO}/{slug}/slices/{filename}"


def test_a_rota_da_slice_devolve_o_corpo(client, espia):
    did = _dossie(espia, "setor-financeiro")
    _fatia(espia, did, "03-pix.md", ordinal=3, body="# Pix\n\nArranjo instantâneo.")

    r = client.get(_slice_url("setor-financeiro", "03-pix.md"), headers=H)

    assert r.status_code == 200, r.text
    assert r.json() == {
        "dossier": "setor-financeiro",
        "filename": "03-pix.md",
        "slice": "Pix",
        "body": "# Pix\n\nArranjo instantâneo.",
    }


def test_a_rota_da_slice_responde_a_quem_nao_tem_o_papel(client, espia):
    did = _dossie(espia, "setor-financeiro")
    _fatia(espia, did, "03-pix.md", ordinal=3)

    r = client.get(_slice_url("setor-financeiro", "03-pix.md"), headers=H_SEM_PAPEL)

    assert r.status_code == 200


@pytest.mark.parametrize(
    "slug,filename",
    [
        ("dossie-que-nao-existe", "03-pix.md"),
        ("setor-financeiro", "arquivo-que-nao-existe.md"),
    ],
    ids=["dossie-inexistente", "arquivo-inexistente"],
)
def test_as_duas_metades_do_404(client, espia, slug, filename):
    did = _dossie(espia, "setor-financeiro")
    _fatia(espia, did, "03-pix.md", ordinal=3)

    assert client.get(_slice_url(slug, filename), headers=H).status_code == 404


def test_a_slice_de_dossie_arquivado_e_404(client, espia):
    """404 e não 403 nem 410: para quem chama, ele não está no acervo. Distinguir
    "não existe" de "existe e saiu" entregaria a existência de algo que a listagem
    não mostra."""
    did = _dossie(espia, "setor-financeiro")
    _fatia(espia, did, "03-pix.md", ordinal=3)
    espia.execute(
        text(f"UPDATE {S}.dossier SET archived_at = now() WHERE id = :d"), {"d": did}
    )

    assert client.get(_slice_url("setor-financeiro", "03-pix.md"), headers=H).status_code == 404


def test_a_slice_arquivada_sozinha_e_404(client, espia):
    did = _dossie(espia, "setor-financeiro")
    sid = _fatia(espia, did, "03-pix.md", ordinal=3)
    espia.execute(
        text(f"UPDATE {S}.dossier_slice SET archived_at = now() WHERE id = :s"), {"s": sid}
    )

    assert client.get(_slice_url("setor-financeiro", "03-pix.md"), headers=H).status_code == 404


def test_o_filename_nao_vira_caminho_em_disco(client, espia):
    """A diferença desta rota para a `v2/knowledge`, que abre arquivo.

    `../` no nome não escapa de lugar nenhum porque não há lugar: o valor termina como
    parâmetro LIGADO de um `WHERE filename = :f`. O 404 aqui é o desfecho SEM graça, e é
    esse o ponto — se um dia alguém trocar a consulta por leitura de arquivo, este teste
    continuará passando e é o docstring do módulo que terá de segurar a decisão.
    """
    did = _dossie(espia, "setor-financeiro")
    _fatia(espia, did, "03-pix.md", ordinal=3)

    r = client.get(
        f"{ACERVO}/setor-financeiro/slices/..%2F..%2F..%2Fetc%2Fpasswd", headers=H
    )

    assert r.status_code == 404
    assert "passwd" not in r.text or "não encontrado" in r.text


def test_a_slice_sem_identidade_e_401(client):
    assert client.get(_slice_url("setor-financeiro", "03-pix.md")).status_code == 401


# ═══════════════ T8 · AS QUATRO ESCRITAS DO DOSSIÊ ═══════════════


def _expert_com_versao(conn, slug: str, nome: str) -> int:
    """Um agente com versão publicada. Devolve o id da VERSÃO — é nela que a aresta
    `expert_dossier` se pendura."""
    eid = conn.execute(
        text(f"INSERT INTO {S}.expert (slug) VALUES (:s) RETURNING id"), {"s": slug}
    ).scalar_one()
    return conn.execute(
        text(
            f"INSERT INTO {S}.expert_version "
            "(expert_id, version, status, content_hash, published_at, name, archetype, "
            " source_path) "
            "VALUES (:e, 1, 'published', 'h', now(), :n, 'expert', 'p.md') RETURNING id"
        ),
        {"e": eid, "n": nome},
    ).scalar_one()


CORPO = {
    "name": "Open Finance",
    "description": "O que muda com a portabilidade de dados.",
    "sources": ["BCB Res. 1"],
    "indexBody": "# Open Finance\n",
}
CORPO_NOVO = {"slug": "open-finance", **CORPO}


def _url(slug: str) -> str:
    return f"{ACERVO}/{slug}"


# ── POST ─────────────────────────────────────────────────────────────────────


def test_o_post_cria_a_pasta(client, espia):
    r = client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)

    assert r.status_code == 201, r.text
    assert r.json() == {"slug": "open-finance", "version": 1, "status": "published",
                        "acao": "criar_identidade"}

    linha = espia.execute(
        text(f"SELECT tenant_id, created_by FROM {S}.dossier WHERE slug = 'open-finance'")
    ).one()
    assert linha.tenant_id is None, "D-3: o acervo é um só, compartilhado"
    assert linha.created_by == SUB


def test_o_post_sobre_slug_ocupado_e_409_sem_gravar_versao(client, espia):
    """`gravar_dossier` é UPSERT: sem a checagem da rota, isto viraria uma edição."""
    client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)

    r = client.post(ACERVO, json={**CORPO_NOVO, "name": "Outro nome"}, headers=H_ADMIN)

    assert r.status_code == 409, r.text
    assert espia.execute(
        text(f"SELECT count(*) FROM {S}.dossier_version v JOIN {S}.dossier d "
             "ON d.id = v.dossier_id WHERE d.slug = 'open-finance'")
    ).scalar_one() == 1


def test_o_post_sobre_slug_arquivado_e_409_e_diz_para_restaurar(client, espia):
    """O slug do arquivado continua RESERVADO (`e3c6d9a15b28`) — a saída é restaurar."""
    client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)
    client.delete(_url("open-finance"), headers=H_ADMIN)

    r = client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)

    assert r.status_code == 409, r.text
    assert "arquivado" in r.json()["detail"]
    assert "restaure" in r.json()["detail"]


def test_o_post_sobre_dossie_do_motor_e_409(client, espia):
    _dossie(espia, "setor-financeiro")

    r = client.post(ACERVO, json={**CORPO, "slug": "setor-financeiro"}, headers=H_ADMIN)

    assert r.status_code == 409, r.text


def test_o_slug_vem_do_cliente_e_nao_do_nome(client, espia):
    """Derivar no servidor faria nome e endereço divergirem na primeira renomeação."""
    r = client.post(
        ACERVO, json={**CORPO, "slug": "of-2026", "name": "Open Finance"}, headers=H_ADMIN
    )

    assert r.status_code == 201
    assert r.json()["slug"] == "of-2026"


# ── PUT ──────────────────────────────────────────────────────────────────────


def test_o_put_renomeia_criando_a_versao_seguinte_e_o_endereco_nao_muda(client, espia):
    client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)

    r = client.put(_url("open-finance"), json={**CORPO, "name": "Open Finance BR"},
                   headers=H_ADMIN)

    assert r.status_code == 200, r.text
    assert r.json() == {"slug": "open-finance", "version": 2, "status": "published",
                        "acao": "criar_rascunho"}
    assert espia.execute(
        text(f"SELECT v.name FROM {S}.dossier d "
             f"JOIN {S}.dossier_version v ON v.id = d.published_version_id "
             "WHERE d.slug = 'open-finance'")
    ).scalar_one() == "Open Finance BR"


def test_salvar_sem_editar_nao_grava_versao(client, espia):
    client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)

    r = client.put(_url("open-finance"), json=CORPO, headers=H_ADMIN)

    assert r.status_code == 200
    assert r.json()["acao"] == "inalterado"
    assert espia.execute(
        text(f"SELECT count(*) FROM {S}.dossier_version v JOIN {S}.dossier d "
             "ON d.id = v.dossier_id WHERE d.slug = 'open-finance'")
    ).scalar_one() == 1


def test_o_put_em_dossie_inexistente_e_404_e_nao_cria(client, espia):
    """Sem a checagem da rota, o UPSERT criaria — e um `PUT` que cria em cima de um 404
    é surpresa pura."""
    r = client.put(_url("nao-existe"), json=CORPO, headers=H_ADMIN)

    assert r.status_code == 404, r.text
    assert espia.execute(
        text(f"SELECT count(*) FROM {S}.dossier WHERE slug = 'nao-existe'")
    ).scalar_one() == 0


def test_o_put_em_dossie_arquivado_e_404(client, espia):
    client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)
    client.delete(_url("open-finance"), headers=H_ADMIN)

    assert client.put(_url("open-finance"), json=CORPO, headers=H_ADMIN).status_code == 404


def test_o_put_em_dossie_do_motor_e_409(client, espia):
    _dossie(espia, "setor-financeiro")

    r = client.put(_url("setor-financeiro"), json=CORPO, headers=H_ADMIN)

    assert r.status_code == 409, r.text
    assert "motor" in r.json()["detail"]


# ── DELETE ───────────────────────────────────────────────────────────────────


def test_o_delete_arquiva_a_pasta_e_as_slices(client, espia):
    client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)
    did = espia.execute(
        text(f"SELECT id FROM {S}.dossier WHERE slug = 'open-finance'")
    ).scalar_one()
    _fatia(espia, did, "01-pix.md", ordinal=1)

    r = client.delete(_url("open-finance"), headers=H_ADMIN)

    assert r.status_code == 204, r.text
    assert espia.execute(
        text(f"SELECT archived_by FROM {S}.dossier WHERE id = :d"), {"d": did}
    ).scalar_one() == SUB
    assert espia.execute(
        text(f"SELECT count(*) FROM {S}.dossier_slice "
             "WHERE dossier_id = :d AND archived_at IS NULL"), {"d": did}
    ).scalar_one() == 0
    assert client.get(ACERVO, headers=H).json()["dossiers"] == []


def test_o_delete_do_que_esta_em_uso_e_409_nomeando_quem_bloqueia(client, espia):
    """R25: "está em uso por 3 agentes" não deixa ninguém resolver nada — a tela precisa
    do NOME. É o único erro desta família com corpo estruturado."""
    client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)
    did = espia.execute(
        text(f"SELECT id FROM {S}.dossier WHERE slug = 'open-finance'")
    ).scalar_one()
    ev = _expert_com_versao(espia, "analista-risco", "Analista de risco")
    espia.execute(
        text(f"INSERT INTO {S}.expert_dossier (expert_version_id, dossier_id) "
             "VALUES (:e, :d)"),
        {"e": ev, "d": did},
    )

    r = client.delete(_url("open-finance"), headers=H_ADMIN)

    assert r.status_code == 409, r.text
    assert r.json()["bloqueadores"] == [
        {"tipo": "expert", "slug": "analista-risco", "name": "Analista de risco"}
    ]
    assert espia.execute(
        text(f"SELECT archived_at FROM {S}.dossier WHERE id = :d"), {"d": did}
    ).scalar_one() is None, "a recusa não escreve nada"


def test_o_delete_de_dossie_do_motor_e_409(client, espia):
    _dossie(espia, "setor-financeiro")

    assert client.delete(_url("setor-financeiro"), headers=H_ADMIN).status_code == 409


def test_o_delete_de_dossie_inexistente_e_404(client):
    assert client.delete(_url("nao-existe"), headers=H_ADMIN).status_code == 404


# ── restore ──────────────────────────────────────────────────────────────────


def test_o_restore_devolve_a_pasta_ao_acervo(client, espia):
    client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)
    client.delete(_url("open-finance"), headers=H_ADMIN)

    r = client.post(f"{_url('open-finance')}/restore", headers=H_ADMIN)

    assert r.status_code == 200, r.text
    slugs = [d["slug"] for d in client.get(ACERVO, headers=H).json()["dossiers"]]
    assert slugs == ["open-finance"]


def test_o_restore_do_que_nao_esta_arquivado_e_404(client, espia):
    """404 e não 409: restaurar o que já está no acervo não é conflito, é pedido sem
    objeto."""
    client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)

    assert client.post(f"{_url('open-finance')}/restore", headers=H_ADMIN).status_code == 404


# ── A forma do corpo ─────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "corpo,porque",
    [
        ({**CORPO_NOVO, "tenant_id": "cliente-b"}, "escolher o próprio dono"),
        ({**CORPO_NOVO, "created_by": "outro"}, "escolher o próprio autor"),
        ({**CORPO_NOVO, "origin": "files"}, "mentir sobre a procedência"),
        ({**CORPO_NOVO, "campo_novo": 1}, "chave que o servidor não conhece"),
    ],
    ids=["tenant_id", "created_by", "origin", "desconhecida"],
)
def test_chave_desconhecida_no_corpo_e_422(client, corpo, porque):
    """`extra="forbid"` de `routes._contratos.Corpo`: sumir em silêncio seria pior."""
    assert client.post(ACERVO, json=corpo, headers=H_ADMIN).status_code == 422, porque


@pytest.mark.parametrize(
    "slug", ["", "   ", "com/barra", "com espaço"],
    ids=["vazio", "so-espacos", "barra", "espaco"],
)
def test_slug_que_nao_vira_url_e_422(client, slug):
    assert client.post(ACERVO, json={**CORPO, "slug": slug}, headers=H_ADMIN).status_code == 422


def test_nome_vazio_e_422(client):
    r = client.post(ACERVO, json={**CORPO_NOVO, "name": "   "}, headers=H_ADMIN)

    assert r.status_code == 422


# ── O portão de papel ────────────────────────────────────────────────────────


def test_escrever_sem_o_papel_e_403(client, espia):
    """Ler é de todo mundo; escrever é da curadoria (D-3/D-7)."""
    r = client.post(ACERVO, json=CORPO_NOVO, headers=H)

    assert r.status_code == 403, r.text
    assert espia.execute(
        text(f"SELECT count(*) FROM {S}.dossier WHERE slug = 'open-finance'")
    ).scalar_one() == 0


def test_o_403_vem_antes_da_forma(client):
    """Corpo inválido e sem papel responde 403, não 422: o FastAPI resolve as dependencies
    antes de validar o corpo. Portão antes da forma."""
    assert client.post(ACERVO, json={"lixo": 1}, headers=H).status_code == 403


def test_escrever_sem_identidade_e_401_e_nao_403(client):
    """401 é "entre de novo"; 403 é "você entrou, mas isto não é seu"."""
    assert client.post(ACERVO, json=CORPO_NOVO).status_code == 401


# ═══════════════ T9 · AS TRÊS ESCRITAS DA SLICE ═══════════════


DOC = {"slice": "Pix", "body": "# Pix\n\nArranjo de pagamentos instantâneos.",
       "sources": ["BCB Res. 1"]}


def _doc_url(slug: str, filename: str) -> str:
    return f"{ACERVO}/{slug}/slices/{filename}"


@pytest.fixture
def pasta(client):
    """Um dossiê do PAINEL, pronto para receber documentos."""
    client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)
    return "open-finance"


# ── PUT da slice ─────────────────────────────────────────────────────────────


def test_o_put_cria_o_documento_com_201(client, pasta, espia):
    r = client.put(_doc_url(pasta, "01-pix.md"), json=DOC, headers=H_ADMIN)

    assert r.status_code == 201, r.text
    assert r.json() == {"dossier": "open-finance", "filename": "01-pix.md",
                        "version": 1, "status": "published", "acao": "criar_identidade"}
    assert espia.execute(
        text(f"SELECT v.body FROM {S}.dossier_slice s "
             f"JOIN {S}.dossier_slice_version v ON v.id = s.published_version_id "
             "WHERE s.filename = '01-pix.md'")
    ).scalar_one().startswith("# Pix")


def test_o_put_sobre_documento_existente_e_200(client, pasta):
    """O status distingue os dois desfechos — é o que faz a tela saber se criou ou salvou."""
    client.put(_doc_url(pasta, "01-pix.md"), json=DOC, headers=H_ADMIN)

    r = client.put(_doc_url(pasta, "01-pix.md"),
                   json={**DOC, "body": "# Pix\n\nEditado."}, headers=H_ADMIN)

    assert r.status_code == 200, r.text
    assert (r.json()["version"], r.json()["acao"]) == (2, "criar_rascunho")


def test_salvar_documento_sem_editar_nao_grava_versao(client, pasta, espia):
    client.put(_doc_url(pasta, "01-pix.md"), json=DOC, headers=H_ADMIN)

    r = client.put(_doc_url(pasta, "01-pix.md"), json=DOC, headers=H_ADMIN)

    assert (r.status_code, r.json()["acao"]) == (200, "inalterado")
    assert espia.execute(
        text(f"SELECT count(*) FROM {S}.dossier_slice_version v "
             f"JOIN {S}.dossier_slice s ON s.id = v.dossier_slice_id "
             "WHERE s.filename = '01-pix.md'")
    ).scalar_one() == 1


def test_o_ordinal_e_do_servidor_e_o_corpo_que_o_manda_e_422(client, pasta):
    """A tela não tem gesto de reordenar; aceitar o campo abriria estado incorrigível."""
    r = client.put(_doc_url(pasta, "01-pix.md"), json={**DOC, "ordinal": 9}, headers=H_ADMIN)

    assert r.status_code == 422, r.text


def test_o_servidor_numera_na_ordem_de_criacao(client, pasta, espia):
    client.put(_doc_url(pasta, "01-pix.md"), json=DOC, headers=H_ADMIN)
    client.put(_doc_url(pasta, "02-open-banking.md"),
               json={**DOC, "slice": "Open Banking"}, headers=H_ADMIN)

    ordinais = [
        f["ordinal"]
        for f in client.get(ACERVO, headers=H).json()["dossiers"][0]["slices"]
    ]
    assert ordinais == [1, 2]


def test_documento_sem_conteudo_e_422(client, pasta):
    assert client.put(
        _doc_url(pasta, "01-pix.md"), json={**DOC, "body": "   "}, headers=H_ADMIN
    ).status_code == 422


def test_o_put_em_dossie_inexistente_e_404(client):
    assert client.put(
        _doc_url("nao-existe", "01-pix.md"), json=DOC, headers=H_ADMIN
    ).status_code == 404


def test_o_put_de_documento_em_dossie_do_motor_e_409(client, espia):
    _dossie(espia, "setor-financeiro")

    r = client.put(_doc_url("setor-financeiro", "01-pix.md"), json=DOC, headers=H_ADMIN)

    assert r.status_code == 409, r.text
    assert "motor" in r.json()["detail"]


# ── DELETE da slice ──────────────────────────────────────────────────────────


def test_o_delete_arquiva_so_o_documento(client, pasta, espia):
    client.put(_doc_url(pasta, "01-pix.md"), json=DOC, headers=H_ADMIN)
    client.put(_doc_url(pasta, "02-open-banking.md"),
               json={**DOC, "slice": "Open Banking"}, headers=H_ADMIN)

    r = client.delete(_doc_url(pasta, "01-pix.md"), headers=H_ADMIN)

    assert r.status_code == 204, r.text
    (dossie,) = client.get(ACERVO, headers=H).json()["dossiers"]
    assert [f["filename"] for f in dossie["slices"]] == ["02-open-banking.md"]
    assert espia.execute(
        text(f"SELECT archived_at FROM {S}.dossier WHERE slug = 'open-finance'")
    ).scalar_one() is None, "a pasta continua no acervo"


def test_o_delete_do_documento_citado_e_409_nomeando_quem_cita(client, pasta, espia):
    client.put(_doc_url(pasta, "01-pix.md"), json=DOC, headers=H_ADMIN)
    sid = espia.execute(
        text(f"SELECT id FROM {S}.dossier_slice WHERE filename = '01-pix.md'")
    ).scalar_one()
    ev = _expert_com_versao(espia, "analista-risco", "Analista de risco")
    espia.execute(
        text(f"INSERT INTO {S}.expert_dossier_slice (expert_version_id, dossier_slice_id) "
             "VALUES (:e, :s)"),
        {"e": ev, "s": sid},
    )

    r = client.delete(_doc_url(pasta, "01-pix.md"), headers=H_ADMIN)

    assert r.status_code == 409, r.text
    assert r.json()["bloqueadores"] == [
        {"tipo": "expert", "slug": "analista-risco", "name": "Analista de risco"}
    ]
    assert espia.execute(
        text(f"SELECT archived_at FROM {S}.dossier_slice WHERE id = :s"), {"s": sid}
    ).scalar_one() is None, "a recusa não escreve nada"


def test_o_delete_de_documento_inexistente_e_404(client, pasta):
    assert client.delete(_doc_url(pasta, "nao-existe.md"), headers=H_ADMIN).status_code == 404


def test_o_delete_de_documento_em_dossie_inexistente_e_404(client):
    assert client.delete(
        _doc_url("nao-existe", "01-pix.md"), headers=H_ADMIN
    ).status_code == 404


# ── move ─────────────────────────────────────────────────────────────────────


def _url_move(slug: str, filename: str) -> str:
    return f"{_doc_url(slug, filename)}/move"


@pytest.fixture
def duas_pastas(client):
    client.post(ACERVO, json=CORPO_NOVO, headers=H_ADMIN)
    client.post(ACERVO, json={**CORPO, "slug": "open-banking", "name": "Open Banking"},
                headers=H_ADMIN)
    return "open-finance", "open-banking"


def test_o_move_preserva_id_versoes_e_arestas(client, duas_pastas, espia):
    """É por isto que mover é gesto próprio, e não apagar + criar do outro lado."""
    origem, destino = duas_pastas
    client.put(_doc_url(origem, "01-pix.md"), json=DOC, headers=H_ADMIN)
    client.put(_doc_url(origem, "01-pix.md"),
               json={**DOC, "body": "# Pix v2"}, headers=H_ADMIN)
    sid = espia.execute(
        text(f"SELECT id FROM {S}.dossier_slice WHERE filename = '01-pix.md'")
    ).scalar_one()
    ev = _expert_com_versao(espia, "analista-risco", "Analista de risco")
    espia.execute(
        text(f"INSERT INTO {S}.expert_dossier_slice (expert_version_id, dossier_slice_id) "
             "VALUES (:e, :s)"),
        {"e": ev, "s": sid},
    )

    r = client.post(_url_move(origem, "01-pix.md"), json={"para": destino}, headers=H_ADMIN)

    assert r.status_code == 200, r.text
    por_slug = {d["slug"]: d for d in client.get(ACERVO, headers=H).json()["dossiers"]}
    assert [f["filename"] for f in por_slug[destino]["slices"]] == ["01-pix.md"]
    assert por_slug[origem]["slices"] == []
    assert espia.execute(
        text(f"SELECT count(*) FROM {S}.dossier_slice_version WHERE dossier_slice_id = :s"),
        {"s": sid},
    ).scalar_one() == 2, "as duas versões continuam na MESMA identidade"
    assert espia.execute(
        text(f"SELECT count(*) FROM {S}.expert_dossier_slice WHERE dossier_slice_id = :s"),
        {"s": sid},
    ).scalar_one() == 1, "a aresta do agente sobreviveu à mudança de pasta"


def test_o_move_para_destino_que_ja_tem_o_nome_e_409(client, duas_pastas, espia):
    origem, destino = duas_pastas
    client.put(_doc_url(origem, "01-pix.md"), json=DOC, headers=H_ADMIN)
    client.put(_doc_url(destino, "01-pix.md"), json=DOC, headers=H_ADMIN)

    r = client.post(_url_move(origem, "01-pix.md"), json={"para": destino}, headers=H_ADMIN)

    assert r.status_code == 409, r.text
    assert espia.execute(
        text(f"SELECT count(*) FROM {S}.dossier_slice s JOIN {S}.dossier d "
             "ON d.id = s.dossier_id WHERE d.slug = :p"), {"p": destino}
    ).scalar_one() == 1, "nada foi escrito"


def test_o_move_para_destino_inexistente_e_404(client, pasta):
    client.put(_doc_url(pasta, "01-pix.md"), json=DOC, headers=H_ADMIN)

    r = client.post(_url_move(pasta, "01-pix.md"), json={"para": "nao-existe"},
                    headers=H_ADMIN)

    assert r.status_code == 404, r.text


def test_o_move_de_documento_inexistente_e_404(client, duas_pastas):
    origem, destino = duas_pastas

    assert client.post(
        _url_move(origem, "nao-existe.md"), json={"para": destino}, headers=H_ADMIN
    ).status_code == 404


def test_o_move_para_dossie_do_motor_e_409(client, pasta, espia):
    """Entrar num dossiê do repositório o altera tanto quanto sair de um."""
    _dossie(espia, "setor-financeiro")
    client.put(_doc_url(pasta, "01-pix.md"), json=DOC, headers=H_ADMIN)

    r = client.post(_url_move(pasta, "01-pix.md"), json={"para": "setor-financeiro"},
                    headers=H_ADMIN)

    assert r.status_code == 409, r.text


def test_o_corpo_do_move_nao_aceita_chave_desconhecida(client, duas_pastas):
    origem, destino = duas_pastas

    assert client.post(
        _url_move(origem, "01-pix.md"), json={"para": destino, "forcar": True},
        headers=H_ADMIN,
    ).status_code == 422


# ── O portão de papel nas três ───────────────────────────────────────────────


@pytest.mark.parametrize(
    "metodo,caminho,corpo",
    [
        ("put", f"{ACERVO}/open-finance/slices/01-pix.md", DOC),
        ("delete", f"{ACERVO}/open-finance/slices/01-pix.md", None),
        ("post", f"{ACERVO}/open-finance/slices/01-pix.md/move", {"para": "outro"}),
    ],
    ids=["put", "delete", "move"],
)
def test_as_tres_escritas_da_slice_exigem_o_papel(client, pasta, metodo, caminho, corpo):
    r = getattr(client, metodo)(caminho, **({"json": corpo} if corpo else {}), headers=H)

    assert r.status_code == 403, r.text

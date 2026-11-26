"""`POST /squad/studio/methods` chegando ao banco.

A borda (401/403/422 e que a criação não carrega tenant) está em
`test_routes_studio_methods.py`, sem Postgres. Aqui é o que só o banco prova: o dono gravado
(o acervo compartilhado, D-13), a `v1` publicada, as colisões de slug, que o método criado
chega ao catálogo da v3 e que os métodos de tenant já gravados seguem isolados na estante.
"""

from __future__ import annotations

import pytest

import tenant
from _v3_apoio import (  # noqa: F401 — fixtures entram pelo nome
    ADMIN as ADMIN_V3,
    AGENTE,
    LEITOR,
    METODO,
    S,
    VISUAL_DE_METODO,
    acervo,
    artefato,
    corpo,
    engine,
    sql,
)

pytestmark = pytest.mark.pg

ROTA = "/squad/studio/methods"
SUB = "sub-do-admin"
TENANT_MJV, CLIENTE_A, CLIENTE_B = "tenant-mjv", "cliente-a", "cliente-b"
ADMIN = {"x-user-sub": SUB, "x-tenant-id": TENANT_MJV, "x-app-roles": "mjv-admin"}
NOVO = {"slug": "mapa-de-tensoes", "name": "Mapa de tensões", "kind": "technique",
        "description": "Cruza as forças que puxam a decisão.", "modes": ["divergir"],
        "body": "# Mapa de tensões"}


def _no(cliente: str) -> dict:
    return {**ADMIN, "x-customer-id": cliente}


class _DiretorioFalso:
    async def mjv_atribuido(self, _user_id, _customer_id):
        return False

    async def customer_default_mjv(self, _user_id):
        return None


@pytest.fixture
def client(prepared_db):
    """Lifespan ativo (ver `_v3_apoio.client`) e diretório sem customer padrão."""
    from fastapi.testclient import TestClient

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


def _metodos(engine, slug: str):
    return sql(
        engine,
        f"SELECT i.tenant_id, i.created_by, v.version, v.status, v.name, v.modes, v.body, "
        f"       v.source_path, (i.published_version_id = v.id) AS vigente "
        f"  FROM {S}.method i JOIN {S}.method_version v ON v.method_id = i.id "
        " WHERE i.slug = :s ORDER BY i.tenant_id",
        s=slug,
    )


def _do_tenant(client, engine, dono: str, dados: dict = NOVO) -> None:
    """Um método DE TENANT, como os gravados enquanto a D-12 regia a criação.

    A rota não cria mais assim (D-13): cria no acervo compartilhado e o dono é trocado à
    mão — é o estado que as leituras, o uso e o arquivar por tenant continuam servindo.
    """
    assert client.post(ROTA, json=dados, headers=ADMIN).status_code == 201
    sql(engine, f"UPDATE {S}.method SET tenant_id = :t WHERE slug = :s AND tenant_id IS NULL",
        t=dono, s=dados["slug"])


@pytest.mark.parametrize("headers", [ADMIN, _no(CLIENTE_A)], ids=["sem-cliente", "com-cliente"])
def test_nasce_no_acervo_compartilhado(client, engine, headers):
    r = client.post(ROTA, json=NOVO, headers=headers)
    assert r.status_code == 201, r.text
    assert r.json() == {"slug": "mapa-de-tensoes", "version": 1, "status": "published",
                        "acao": "criar_identidade"}
    [m] = _metodos(engine, "mapa-de-tensoes")
    assert (m.tenant_id, m.created_by) == (None, SUB)
    assert (m.version, m.status, m.vigente) == (1, "published", True)
    assert (m.name, m.modes, m.body, m.source_path) == (
        "Mapa de tensões", ["divergir"], "# Mapa de tensões", None)


def test_chega_ao_catalogo_da_ficha_do_agente(client):
    """O motivo da D-13: o seletor da ficha lê `GET /squad/v3/methods`."""
    assert client.post(ROTA, json=NOVO, headers=_no(CLIENTE_A)).status_code == 201
    slugs = [m["slug"] for m in client.get("/squad/v3/methods", headers=LEITOR).json()]
    assert slugs == ["mapa-de-tensoes"]


def test_slug_repetido_409(client, engine):
    assert client.post(ROTA, json=NOVO, headers=ADMIN).status_code == 201
    r = client.post(ROTA, json=corpo(NOVO, name="Outro"), headers=_no(CLIENTE_A))
    assert r.status_code == 409, r.text
    assert len(_metodos(engine, "mapa-de-tensoes")) == 1


def test_slug_de_metodo_de_cliente_409(client, engine):
    _do_tenant(client, engine, CLIENTE_A)
    r = client.post(ROTA, json=NOVO, headers=ADMIN)
    assert r.status_code == 409, r.text
    assert "cliente" in r.json()["detail"]
    assert [m.tenant_id for m in _metodos(engine, "mapa-de-tensoes")] == [CLIENTE_A]


def test_slug_do_acervo_compartilhado_409(client, engine):
    assert client.post("/squad/v3/methods", json=METODO, headers=ADMIN_V3).status_code == 201
    r = client.post(ROTA, json=corpo(METODO), headers=_no(CLIENTE_A))
    assert r.status_code == 409, r.text
    assert "compartilhado" in r.json()["detail"]
    assert [m.tenant_id for m in _metodos(engine, "swot")] == [None]


def test_slug_de_arquivado_409(client, engine):
    assert client.post(ROTA, json=NOVO, headers=ADMIN).status_code == 201
    sql(engine, f"UPDATE {S}.method SET archived_at = now() WHERE slug = 'mapa-de-tensoes'")
    r = client.post(ROTA, json=NOVO, headers=ADMIN)
    assert r.status_code == 409, r.text
    assert "ARQUIVADO" in r.json()["detail"]


def test_artefato_visual(client, engine):
    artefato(engine, VISUAL_DE_METODO, "method")
    r = client.post(ROTA, json=corpo(NOVO, visual_artifact_path=VISUAL_DE_METODO),
                    headers=_no(CLIENTE_A))
    assert r.status_code == 201, r.text
    [(path,)] = sql(
        engine,
        f"SELECT a.path FROM {S}.method_visual_artifact mva "
        f"  JOIN {S}.visual_artifact a ON a.id = mva.visual_artifact_id "
        f"  JOIN {S}.method_version v ON v.id = mva.method_version_id "
        f"  JOIN {S}.method i ON i.id = v.method_id WHERE i.slug = 'mapa-de-tensoes'",
    )
    assert path == VISUAL_DE_METODO


def test_artefato_visual_inexistente_422_e_nada_gravado(client, engine):
    r = client.post(ROTA, json=corpo(NOVO, visual_artifact_path="nao/ha.html"),
                    headers=_no(CLIENTE_A))
    assert r.status_code == 422, r.text
    assert _metodos(engine, "mapa-de-tensoes") == []


# ── Leituras ─────────────────────────────────────────────────────────────────

LEITOR_A = {"x-user-sub": "sub-leitor", "x-tenant-id": CLIENTE_A, "x-app-roles": "client-user"}
LEITOR_B = {"x-user-sub": "sub-leitor", "x-tenant-id": CLIENTE_B, "x-app-roles": "client-user"}


def _slugs(client, headers) -> list[tuple[str, bool]]:
    r = client.get(ROTA, headers=headers)
    assert r.status_code == 200, r.text
    return [(m["slug"], m["shared"]) for m in r.json()["methods"]]


def test_estante_mostra_o_do_tenant_e_o_compartilhado(client, engine):
    assert client.post("/squad/v3/methods", json=METODO, headers=ADMIN_V3).status_code == 201
    _do_tenant(client, engine, CLIENTE_A)
    assert _slugs(client, LEITOR_A) == [("mapa-de-tensoes", False), ("swot", True)]
    assert _slugs(client, LEITOR_B) == [("swot", True)]


def test_admin_sem_cliente_ve_o_do_tenant_mjv(client, engine):
    _do_tenant(client, engine, TENANT_MJV)
    assert _slugs(client, ADMIN) == [("mapa-de-tensoes", False)]
    assert _slugs(client, LEITOR_A) == []


def test_estante_sem_body_e_com_tamanho(client, engine):
    _do_tenant(client, engine, CLIENTE_A)
    [m] = client.get(ROTA, headers=LEITOR_A).json()["methods"]
    assert "body" not in m
    assert m["size"] == len(NOVO["body"].encode())
    assert (m["version"], m["status"], m["modes"]) == (1, "published", ["divergir"])


def test_ficha_com_body(client, engine):
    _do_tenant(client, engine, CLIENTE_A)
    r = client.get(f"{ROTA}/mapa-de-tensoes", headers=LEITOR_A)
    assert r.status_code == 200, r.text
    assert r.json()["body"] == NOVO["body"] and r.json()["shared"] is False


def test_ficha_de_outro_tenant_404(client, engine):
    _do_tenant(client, engine, CLIENTE_A)
    assert client.get(f"{ROTA}/mapa-de-tensoes", headers=LEITOR_B).status_code == 404


def test_arquivado_some_da_estante_e_da_ficha(client, engine):
    _do_tenant(client, engine, CLIENTE_A)
    sql(engine, f"UPDATE {S}.method SET archived_at = now() WHERE slug = 'mapa-de-tensoes'")
    assert _slugs(client, LEITOR_A) == []
    assert client.get(f"{ROTA}/mapa-de-tensoes", headers=LEITOR_A).status_code == 404


def test_o_do_tenant_vence_o_compartilhado(client, engine):
    # A criação do Estúdio recusa essa colisão; a v3 não olha o tenant, então ela existe.
    _do_tenant(client, engine, CLIENTE_A, corpo(METODO, name="SWOT do A"))
    assert client.post("/squad/v3/methods", json=METODO, headers=ADMIN_V3).status_code == 201
    assert _slugs(client, LEITOR_A) == [("swot", False)]
    assert client.get(f"{ROTA}/swot", headers=LEITOR_A).json()["name"] == "SWOT do A"
    assert client.get(f"{ROTA}/swot", headers=LEITOR_B).json()["name"] == "SWOT"


# ── Arquivar (soft delete) e o aviso de uso ──────────────────────────────────


def test_arquivar_livre_204_e_some(client, engine):
    _do_tenant(client, engine, CLIENTE_A)
    r = client.get(f"{ROTA}/mapa-de-tensoes/usage", headers=_no(CLIENTE_A))
    assert r.status_code == 200, r.text
    assert r.json() == {"referenciado_por": []}

    r = client.delete(f"{ROTA}/mapa-de-tensoes", headers=_no(CLIENTE_A))
    assert r.status_code == 204, r.text
    assert _slugs(client, LEITOR_A) == []
    assert client.get(f"{ROTA}/mapa-de-tensoes", headers=LEITOR_A).status_code == 404
    # Soft: a identidade e a versão continuam no banco, só arquivadas.
    [(arquivado_por, versoes)] = sql(
        engine,
        f"SELECT i.archived_by, count(v.id) FROM {S}.method i "
        f"  JOIN {S}.method_version v ON v.method_id = i.id "
        " WHERE i.slug = 'mapa-de-tensoes' GROUP BY i.archived_by",
    )
    assert (arquivado_por, versoes) == (SUB, 1)
    assert client.delete(f"{ROTA}/mapa-de-tensoes", headers=_no(CLIENTE_A)).status_code == 404


def test_em_uso_avisa_e_bloqueia(acervo):
    r = acervo.get(f"{ROTA}/swot/usage", headers=ADMIN)
    assert r.status_code == 200, r.text
    esperado = [{"entidade": "expert", "slug": "analista", "name": AGENTE["name"]}]
    assert r.json() == {"referenciado_por": esperado}

    r = acervo.delete(f"{ROTA}/swot", headers=ADMIN)
    assert r.status_code == 409, r.text
    assert r.json()["referenciado_por"] == esperado
    assert ("swot", True) in _slugs(acervo, ADMIN)


def test_arquivar_de_outro_tenant_404(client, engine):
    _do_tenant(client, engine, CLIENTE_A)
    assert client.delete(f"{ROTA}/mapa-de-tensoes", headers=_no(CLIENTE_B)).status_code == 404
    assert client.get(f"{ROTA}/mapa-de-tensoes/usage", headers=_no(CLIENTE_B)).status_code == 404
    assert _slugs(client, LEITOR_A) == [("mapa-de-tensoes", False)]

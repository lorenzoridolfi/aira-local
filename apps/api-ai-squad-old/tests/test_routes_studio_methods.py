"""A BORDA de `POST /squad/studio/methods`, sem Postgres.

Os portões (401 → 403 → 422) e — o que é próprio desta rota — que a criação NÃO carrega
tenant: o método vai para o acervo compartilhado com ou sem cliente na tela (D-13). O
escritor é substituído por um dublê que registra a chamada; o que ele faz no banco está em
`test_pg_routes_studio_methods.py`.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import routes.studio_methods as rota
import tenant
from ai_crew import escrita, scoping

ROTA = "/squad/studio/methods"
SUB = "9c3f0b2e-0000-4000-8000-0000000000a1"
TENANT_MJV = "tenant-mjv"
CLIENTE = "cliente-a"
ADMIN = {"x-user-sub": SUB, "x-tenant-id": TENANT_MJV, "x-app-roles": "mjv-admin"}
MEMBRO = {"x-user-sub": SUB, "x-tenant-id": TENANT_MJV, "x-app-roles": "mjv-member"}
CORPO = {"slug": "mapa-de-tensoes", "name": "Mapa de tensões", "kind": "technique"}


class _DiretorioFalso:
    """Ninguém atribuído e sem customer padrão: o MJV sem cliente cai no tenant do token."""

    async def mjv_atribuido(self, _user_id, _customer_id):
        return False

    async def customer_default_mjv(self, _user_id):
        return None


@pytest.fixture
def client():
    import main

    main.app.dependency_overrides[tenant.get_user_directory] = lambda: _DiretorioFalso()
    try:
        yield TestClient(main.app)
    finally:
        main.app.dependency_overrides.pop(tenant.get_user_directory, None)


@pytest.fixture
def escritor(monkeypatch):
    """Dublê do escritor. Devolve a lista dos `(corpo, sub)` que chegaram a ele."""
    chamadas: list[tuple[dict, str]] = []

    def _criar(_conn, corpo, *, sub):
        chamadas.append((corpo, sub))
        return escrita.Resultado(corpo["slug"], 1, "published", "criar_identidade")

    async def _escrever(fn):
        return fn(None)

    monkeypatch.setattr(escrita, "criar_metodo_compartilhado", _criar)
    monkeypatch.setattr(rota, "_escrever", _escrever)
    return chamadas


def test_sem_sub_401(client, escritor):
    r = client.post(ROTA, json=CORPO, headers={"x-app-roles": "mjv-admin"})
    assert r.status_code == 401, r.text
    assert escritor == []


def test_sem_sub_e_corpo_invalido_ainda_401(client, escritor):
    r = client.post(ROTA, json={"slug": "Com Espaço"}, headers={"x-app-roles": "mjv-admin"})
    assert r.status_code == 401, r.text
    assert escritor == []


def test_nao_admin_403(client, escritor):
    r = client.post(ROTA, json=CORPO, headers=MEMBRO)
    assert r.status_code == 403, r.text
    assert escritor == []


def test_nao_admin_com_corpo_invalido_ainda_403(client, escritor):
    r = client.post(ROTA, json={"slug": ""}, headers=MEMBRO)
    assert r.status_code == 403, r.text
    assert escritor == []


@pytest.mark.parametrize(
    "mudanca",
    [{"slug": "Com Espaço"}, {"slug": "a/b"}, {"name": "  "}, {"kind": "receita"},
     {"tenant_id": "outro"}, {"created_by": "outro"}],
    ids=["slug-espaco", "slug-barra", "nome-vazio", "kind-fora-do-check",
         "tenant-no-corpo", "autor-no-corpo"],
)
def test_corpo_invalido_422(client, escritor, mudanca):
    r = client.post(ROTA, json={**CORPO, **mudanca}, headers=ADMIN)
    assert r.status_code == 422, r.text
    assert escritor == []


@pytest.mark.parametrize(
    "extra", [{}, {"x-customer-id": CLIENTE}], ids=["sem-cliente", "com-cliente"]
)
def test_cria_no_acervo_compartilhado_com_ou_sem_cliente(client, escritor, extra):
    r = client.post(ROTA, json=CORPO, headers={**ADMIN, **extra})
    assert r.status_code == 201, r.text
    assert r.json() == {"slug": "mapa-de-tensoes", "version": 1, "status": "published",
                        "acao": "criar_identidade"}
    [(corpo, sub)] = escritor
    assert sub == SUB
    assert corpo["slug"] == "mapa-de-tensoes" and corpo["modes"] == []


@pytest.mark.parametrize(
    ("erro", "status"),
    [(escrita.SlugTomado("x"), 409), (escrita.SlugArquivado("x"), 409),
     (escrita.ReferenciaInvalida("x"), 422)],
    ids=["slug-tomado", "slug-arquivado", "visual-inexistente"],
)
def test_recusa_do_escritor_vira_status(client, monkeypatch, erro, status):
    def _recusa(*_args, **_kwargs):
        raise erro

    async def _escrever(fn):
        return fn(None)

    monkeypatch.setattr(escrita, "criar_metodo_compartilhado", _recusa)
    monkeypatch.setattr(rota, "_escrever", _escrever)
    r = client.post(ROTA, json=CORPO, headers=ADMIN)
    assert r.status_code == status, r.text
    assert r.json()["detail"] == "x"


# ── Leituras ─────────────────────────────────────────────────────────────────

LEITOR = {"x-user-sub": SUB, "x-tenant-id": CLIENTE, "x-app-roles": "client-user"}


def _visivel(slug: str, tenant_id: str | None, body: str | None = None):
    from datetime import datetime, timezone

    from ai_crew.scoping import MethodVisivel

    agora = datetime(2026, 10, 1, tzinfo=timezone.utc)
    return MethodVisivel(
        slug=slug, name=slug.upper(), kind="technique", description=None, sources=("BCB",),
        modes=("divergir",), visual_artifact_path=None, version=1, status="published",
        updated_at=agora, published_at=agora, size=12, tenant_id=tenant_id, body=body,
    )


@pytest.fixture
def leitor(monkeypatch):
    """Dublês do `scoping`. Devolve a lista dos tenants com que cada leitura foi feita."""
    chamadas: list[tuple[str, str]] = []

    def _lista(_conn, _schema, tenant_id):
        chamadas.append(("lista", tenant_id))
        return [_visivel("swot", None), _visivel("mapa", tenant_id)]

    def _ficha(_conn, _schema, slug, tenant_id):
        chamadas.append(("ficha", tenant_id))
        return _visivel(slug, tenant_id, body="# Mapa") if slug == "mapa" else None

    async def _ler(fn):
        return fn(None)

    monkeypatch.setattr(scoping, "methods_visiveis", _lista)
    monkeypatch.setattr(scoping, "method_visivel", _ficha)
    monkeypatch.setattr(rota, "_ler", _ler)
    return chamadas


@pytest.mark.parametrize("caminho", [ROTA, f"{ROTA}/mapa"], ids=["lista", "ficha"])
def test_leitura_sem_sub_401(client, leitor, caminho):
    r = client.get(caminho, headers={"x-tenant-id": CLIENTE})
    assert r.status_code == 401, r.text
    assert leitor == []


@pytest.mark.parametrize("caminho", [ROTA, f"{ROTA}/mapa"], ids=["lista", "ficha"])
def test_leitura_nao_exige_mjv_admin(client, leitor, caminho):
    r = client.get(caminho, headers=LEITOR)
    assert r.status_code == 200, r.text
    assert [t for _, t in leitor] == [CLIENTE]


@pytest.mark.usefixtures("leitor")
def test_lista_sem_body_e_com_dono(client):
    metodos = client.get(ROTA, headers=LEITOR).json()["methods"]
    assert [(m["slug"], m["shared"]) for m in metodos] == [("swot", True), ("mapa", False)]
    assert all("body" not in m for m in metodos)
    assert metodos[0]["size"] == 12 and metodos[0]["modes"] == ["divergir"]


@pytest.mark.usefixtures("leitor")
def test_ficha_com_body(client):
    ficha = client.get(f"{ROTA}/mapa", headers=LEITOR).json()
    assert ficha["body"] == "# Mapa" and ficha["shared"] is False


@pytest.mark.usefixtures("leitor")
def test_ficha_inexistente_404(client):
    assert client.get(f"{ROTA}/nao-ha", headers=LEITOR).status_code == 404


def test_admin_com_cliente_le_o_cliente(client, leitor):
    assert client.get(ROTA, headers={**ADMIN, "x-customer-id": CLIENTE}).status_code == 200
    assert leitor == [("lista", CLIENTE)]


def test_admin_sem_cliente_le_o_tenant_do_token(client, leitor):
    assert client.get(ROTA, headers=ADMIN).status_code == 200
    assert leitor == [("lista", TENANT_MJV)]


# ── Arquivar e o aviso de uso ────────────────────────────────────────────────

REFS = [{"entidade": "expert", "slug": "facilitador", "name": "Facilitador"}]


@pytest.fixture
def arquivador(monkeypatch):
    """Dublês de `uso_do_metodo_do_tenant` e `arquivar_metodo_do_tenant`.

    `estado["refs"]` decide se o método está em uso; `estado["existe"]`, se há linha.
    """
    estado = {"refs": [], "existe": True, "chamadas": []}

    def _uso(_conn, slug, *, tenant_id):
        estado["chamadas"].append(("uso", slug, tenant_id))
        if not estado["existe"]:
            raise escrita.NaoEncontrado(f"método '{slug}' não encontrado")
        return estado["refs"]

    def _arquivar(_conn, slug, *, tenant_id, sub):
        estado["chamadas"].append(("arquivar", slug, tenant_id, sub))
        if not estado["existe"]:
            raise escrita.NaoEncontrado(f"método '{slug}' não encontrado")
        if estado["refs"]:
            raise escrita.EmUso("método", slug, estado["refs"])

    async def _direto(fn):
        return fn(None)

    monkeypatch.setattr(escrita, "uso_do_metodo_do_tenant", _uso)
    monkeypatch.setattr(escrita, "arquivar_metodo_do_tenant", _arquivar)
    monkeypatch.setattr(rota, "_escrever", _direto)
    monkeypatch.setattr(rota, "_ler", _direto)
    return estado


@pytest.mark.parametrize(
    ("metodo", "caminho"),
    [("get", f"{ROTA}/mapa/usage"), ("delete", f"{ROTA}/mapa")],
    ids=["usage", "delete"],
)
def test_arquivar_sem_sub_401_e_sem_admin_403(client, arquivador, metodo, caminho):
    r = client.request(metodo, caminho, headers={"x-app-roles": "mjv-admin"})
    assert r.status_code == 401, r.text
    r = client.request(metodo, caminho, headers=MEMBRO)
    assert r.status_code == 403, r.text
    assert arquivador["chamadas"] == []


def test_usage_livre_lista_vazia(client, arquivador):
    r = client.get(f"{ROTA}/mapa/usage", headers={**ADMIN, "x-customer-id": CLIENTE})
    assert r.status_code == 200, r.text
    assert r.json() == {"referenciado_por": []}
    assert arquivador["chamadas"] == [("uso", "mapa", CLIENTE)]


def test_usage_em_uso_nomeia_quem_usa(client, arquivador):
    arquivador["refs"] = REFS
    r = client.get(f"{ROTA}/mapa/usage", headers=ADMIN)
    assert r.status_code == 200, r.text
    assert r.json() == {"referenciado_por": REFS}


def test_delete_livre_204(client, arquivador):
    r = client.delete(f"{ROTA}/mapa", headers={**ADMIN, "x-customer-id": CLIENTE})
    assert r.status_code == 204, r.text
    assert arquivador["chamadas"] == [("arquivar", "mapa", CLIENTE, SUB)]


def test_delete_em_uso_409_com_referencias(client, arquivador):
    arquivador["refs"] = REFS
    r = client.delete(f"{ROTA}/mapa", headers=ADMIN)
    assert r.status_code == 409, r.text
    assert r.json()["referenciado_por"] == REFS
    assert "em uso" in r.json()["detail"]


@pytest.mark.parametrize("metodo,caminho", [("get", f"{ROTA}/x/usage"), ("delete", f"{ROTA}/x")])
def test_inexistente_404(client, arquivador, metodo, caminho):
    arquivador["existe"] = False
    r = client.request(metodo, caminho, headers=ADMIN)
    assert r.status_code == 404, r.text

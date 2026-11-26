"""E2E das dependências de auth (gateway trust) com UserDirectory fake — sem PG.

Cobre get_current_user, get_current_user_id (identidade do `x-user-sub`),
get_resolved_tenant_id (tenant/MJV admin/member/403/503) e verify_internal_token.
"""

import pytest
from fastapi import Depends, FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.exc import OperationalError

from personas_sinteticas_quali.adapters.http import auth


class FakeDirectory:
    def __init__(
        self,
        *,
        assigned=False,
        default_customer=None,
        raise_on: set[str] | None = None,
    ):
        self.assigned = assigned
        self.default_customer = default_customer
        self.raise_on = raise_on or set()
        self.calls: dict[str, int] = {}

    def _hit(self, name):
        self.calls[name] = self.calls.get(name, 0) + 1
        if name in self.raise_on:
            raise OperationalError("SELECT 1", {}, Exception("db down"))

    async def mjv_atribuido(self, sub, customer_id):
        self._hit("mjv_atribuido")
        return self.assigned

    async def customer_default_mjv(self, sub):
        self._hit("customer_default_mjv")
        return self.default_customer


def build_app(directory: FakeDirectory) -> FastAPI:
    app = FastAPI()
    app.dependency_overrides[auth.get_user_directory] = lambda: directory

    @app.get("/me")
    async def me(cu=Depends(auth.get_current_user)):
        return {"sub": cu.sub, "email": cu.email, "name": cu.name, "tenant_id": cu.tenant_id}

    @app.get("/uid")
    async def uid(user_id: str = Depends(auth.get_current_user_id)):
        return {"user_id": user_id}

    @app.get("/tenant")
    async def tenant(t: str = Depends(auth.get_resolved_tenant_id)):
        return {"tenant": t}

    @app.get("/internal", dependencies=[Depends(auth.verify_internal_token)])
    async def internal():
        return {"ok": True}

    return app


def client(app) -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


# --- get_current_user --------------------------------------------------------

async def test_current_user_401_without_sub():
    async with client(build_app(FakeDirectory())) as c:
        r = await c.get("/me")
    assert r.status_code == 401


async def test_current_user_populates_resolved_tenant_id():
    async with client(build_app(FakeDirectory())) as c:
        r = await c.get("/me", headers={"x-user-sub": "s1", "x-tenant-id": "tenant-x"})
    assert r.status_code == 200
    assert r.json()["tenant_id"] == "tenant-x"


# --- get_current_user_id -----------------------------------------------------

async def test_user_id_vem_do_sub_sem_tocar_o_diretorio():
    # O `sub` JÁ é o public.users.id (a api-auth assina `sub = user.id`): nenhuma
    # consulta a public.users no caminho quente. O dublê conta as chamadas, então
    # um retorno ao lookup por e-mail faz este teste falhar.
    d = FakeDirectory()
    async with client(build_app(d)) as c:
        r = await c.get("/uid", headers={"x-user-sub": "uid-1", "x-user-email": "user@x.com"})
    assert r.json() == {"user_id": "uid-1"}
    assert d.calls == {}


async def test_user_id_ignora_o_email_como_identidade():
    # E-mail presente mas sub ausente ⇒ 401. O e-mail deixou de ser identidade.
    async with client(build_app(FakeDirectory())) as c:
        r = await c.get("/uid", headers={"x-user-email": "user@x.com"})
    assert r.status_code == 401


async def test_user_id_401_without_sub():
    async with client(build_app(FakeDirectory())) as c:
        r = await c.get("/uid")
    assert r.status_code == 401


async def test_user_id_401_when_sub_is_blank():
    async with client(build_app(FakeDirectory())) as c:
        r = await c.get("/uid", headers={"x-user-sub": "   "})
    assert r.status_code == 401


# --- get_resolved_tenant_id --------------------------------------------------

async def test_tenant_401_without_sub():
    async with client(build_app(FakeDirectory())) as c:
        r = await c.get("/tenant")
    assert r.status_code == 401


async def test_tenant_nao_mjv_vem_do_header_sem_tocar_o_diretorio():
    # Caminho quente: o tenant é o claim do token, propagado pelo gateway em
    # `x-tenant-id`. Nenhuma consulta a public.users (o dublê conta chamadas).
    d = FakeDirectory()
    async with client(build_app(d)) as c:
        r = await c.get("/tenant", headers={"x-user-sub": "s", "x-tenant-id": "tenant-x"})
    assert r.json() == {"tenant": "tenant-x"}
    assert d.calls == {}


async def test_tenant_nao_mjv_sem_x_tenant_id_401():
    # Antes caía no tenant de dev em silêncio; agora é 401 determinístico.
    async with client(build_app(FakeDirectory())) as c:
        r = await c.get("/tenant", headers={"x-user-sub": "s"})
    assert r.status_code == 401


async def test_tenant_nao_mjv_com_x_tenant_id_em_branco_401():
    async with client(build_app(FakeDirectory())) as c:
        r = await c.get("/tenant", headers={"x-user-sub": "s", "x-tenant-id": "  "})
    assert r.status_code == 401


async def test_tenant_nao_mjv_ignora_x_customer_id():
    # `x-customer-id` é header de cliente (o gateway NÃO o apaga). Sem role MJV
    # ele não pode trocar o tenant — senão qualquer usuário leria outro cliente.
    d = FakeDirectory(assigned=True)
    async with client(build_app(d)) as c:
        r = await c.get(
            "/tenant",
            headers={"x-user-sub": "s", "x-tenant-id": "tenant-x", "x-customer-id": "cust-9"},
        )
    assert r.json() == {"tenant": "tenant-x"}
    assert d.calls == {}


async def test_tenant_mjv_admin_honors_customer_without_validation():
    d = FakeDirectory(assigned=False)
    async with client(build_app(d)) as c:
        r = await c.get(
            "/tenant",
            headers={"x-user-sub": "s", "x-app-roles": "mjv-admin", "x-customer-id": "cust-9"},
        )
    assert r.json() == {"tenant": "cust-9"}
    assert "mjv_atribuido" not in d.calls  # admin não valida atribuição


async def test_tenant_mjv_member_assigned():
    async with client(build_app(FakeDirectory(assigned=True))) as c:
        r = await c.get(
            "/tenant",
            headers={"x-user-sub": "s", "x-app-roles": "mjv-member", "x-customer-id": "cust-9"},
        )
    assert r.json() == {"tenant": "cust-9"}


async def test_tenant_mjv_member_not_assigned_403():
    async with client(build_app(FakeDirectory(assigned=False))) as c:
        r = await c.get(
            "/tenant",
            headers={"x-user-sub": "s", "x-app-roles": "mjv-member", "x-customer-id": "cust-9"},
        )
    assert r.status_code == 403


async def test_tenant_mjv_no_customer_uses_default_customer():
    async with client(build_app(FakeDirectory(default_customer="cust-default"))) as c:
        r = await c.get("/tenant", headers={"x-user-sub": "s", "x-app-roles": "mjv-member"})
    assert r.json() == {"tenant": "cust-default"}


async def test_tenant_mjv_sem_customer_usa_o_proprio_tenant():
    # Sem cliente selecionado E sem atribuição, o MJV opera no PRÓPRIO tenant.
    # Em dev `mjv_customer_assignments` está vazia e 100% dos grupos pertencem a
    # usuários MJV: sem este degrau, a tela responderia 401 para todo mundo.
    async with client(build_app(FakeDirectory(default_customer=None))) as c:
        r = await c.get(
            "/tenant",
            headers={"x-user-sub": "s", "x-app-roles": "mjv-admin", "x-tenant-id": "tenant-mjv"},
        )
    assert r.json() == {"tenant": "tenant-mjv"}


async def test_tenant_mjv_customer_selecionado_vence_o_proprio_tenant():
    # A ordem importa: com cliente selecionado, o claim NÃO pode vencer — senão a
    # troca de cliente do MJV vira decoração.
    async with client(build_app(FakeDirectory(assigned=True))) as c:
        r = await c.get(
            "/tenant",
            headers={
                "x-user-sub": "s",
                "x-app-roles": "mjv-member",
                "x-customer-id": "cust-9",
                "x-tenant-id": "tenant-mjv",
            },
        )
    assert r.json() == {"tenant": "cust-9"}


async def test_tenant_mjv_default_customer_vence_o_proprio_tenant():
    async with client(build_app(FakeDirectory(default_customer="cust-default"))) as c:
        r = await c.get(
            "/tenant",
            headers={"x-user-sub": "s", "x-app-roles": "mjv-member", "x-tenant-id": "tenant-mjv"},
        )
    assert r.json() == {"tenant": "cust-default"}


async def test_tenant_mjv_sem_customer_e_sem_x_tenant_id_401():
    async with client(build_app(FakeDirectory(default_customer=None))) as c:
        r = await c.get("/tenant", headers={"x-user-sub": "s", "x-app-roles": "mjv-admin"})
    assert r.status_code == 401


async def test_tenant_503_on_operational_error():
    d = FakeDirectory(raise_on={"customer_default_mjv"})
    async with client(build_app(d)) as c:
        r = await c.get("/tenant", headers={"x-user-sub": "s", "x-app-roles": "mjv-member"})
    assert r.status_code == 503


# --- verify_internal_token ---------------------------------------------------

@pytest.fixture
def _internal_token(monkeypatch):
    # Hermético: patcha o get_settings usado pelo auth (o .env resolveria o secret).
    from personas_sinteticas_quali.config import Settings

    test_settings = Settings(
        _env_file=None,
        database_url="postgresql://u:p@h:5432/db",
        internal_orchestration_token="s3cr3t",
        api_app_internal_url="http://api-app.test:3001",
    )
    monkeypatch.setattr(auth, "get_settings", lambda: test_settings)
    yield


async def test_internal_token_missing_401(_internal_token):
    async with client(build_app(FakeDirectory())) as c:
        r = await c.get("/internal")
    assert r.status_code == 401


async def test_internal_token_wrong_401(_internal_token):
    async with client(build_app(FakeDirectory())) as c:
        r = await c.get("/internal", headers={"x-internal-token": "errado"})
    assert r.status_code == 401


async def test_internal_token_ok(_internal_token):
    async with client(build_app(FakeDirectory())) as c:
        r = await c.get("/internal", headers={"x-internal-token": "s3cr3t"})
    assert r.status_code == 200

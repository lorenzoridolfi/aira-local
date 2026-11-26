"""O recorte de LEITURA (`tenant.get_escopo_de_leitura`), sem banco.

É a dependency de `GET /squad/v3/participants` (`.specs/features/squad-studio-participants`,
D-3). Um ramo só é novo — `mjv-admin` sem cliente vê "tudo" —; os outros são a máquina de
`_resolve_tenant_id`, e estão aqui para provar que ela continua sendo QUEM decide, não para
retestá-la (isso é de `test_tenant_resolucao.py`).

Mesmo molde daquele arquivo: dublê do `UserDirectory` via `dependency_overrides` e uma app
mínima com uma rota que devolve o escopo resolvido.
"""

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

import tenant

SUB = "9c3f0b2e-0000-4000-8000-0000000000a1"
CLIENTE = "11111111-1111-4111-8111-111111111111"
OUTRO = "22222222-2222-4222-8222-222222222222"
DO_TOKEN = "33333333-3333-4333-8333-333333333333"


class FakeDirectory:
    """Responde o que o caso pediu e conta as chamadas; `erra_em` simula o `public.*` fora."""

    def __init__(self, *, atribuido=False, customer_default=None, erra_em=()):
        self.atribuido = atribuido
        self.customer_default = customer_default
        self.erra_em = set(erra_em)
        self.chamadas: dict[str, int] = {}

    def _registra(self, nome: str) -> None:
        self.chamadas[nome] = self.chamadas.get(nome, 0) + 1
        if nome in self.erra_em:
            raise OperationalError("SELECT 1", {}, Exception("banco fora"))

    async def mjv_atribuido(self, user_id, customer_id):
        self._registra("mjv_atribuido")
        return self.atribuido

    async def customer_default_mjv(self, user_id):
        self._registra("customer_default_mjv")
        return self.customer_default


def _get(directory: FakeDirectory, **headers):
    app = FastAPI()
    app.dependency_overrides[tenant.get_user_directory] = lambda: directory

    @app.get("/escopo")
    async def _rota(escopo: tenant.EscopoDeLeitura = Depends(tenant.get_escopo_de_leitura)):
        return {"todos": escopo.todos, "tenant_id": escopo.tenant_id}

    return TestClient(app).get("/escopo", headers=headers)


def _h(roles="", customer=None, tenant_do_token=DO_TOKEN, sub=SUB):
    headers = {"x-user-sub": sub, "x-app-roles": roles, "x-tenant-id": tenant_do_token}
    if customer is not None:
        headers["x-customer-id"] = customer
    return headers


# ── O ramo novo: "tudo" ──────────────────────────────────────────────────────


def test_mjv_admin_sem_cliente_ve_tudo_sem_consultar_o_banco():
    d = FakeDirectory(customer_default=CLIENTE)
    r = _get(d, **_h(roles="mjv-admin"))
    assert r.status_code == 200
    assert r.json() == {"todos": True, "tenant_id": None}
    # O customer padrão existe e é IGNORADO: é exatamente onde esta rota diverge das sessões.
    assert d.chamadas == {}


def test_mjv_admin_com_cliente_vazio_tambem_ve_tudo():
    """`x-customer-id: ""` é "sem cliente" — o front nunca manda vazio, mas o ALB pode."""
    r = _get(FakeDirectory(), **_h(roles="mjv-admin", customer="  "))
    assert r.json() == {"todos": True, "tenant_id": None}


def test_papel_admin_no_meio_do_csv_conta():
    r = _get(FakeDirectory(), **_h(roles="mjv-member, mjv-admin"))
    assert r.json()["todos"] is True


# ── O resto é `_resolve_tenant_id` ───────────────────────────────────────────


def test_mjv_admin_com_cliente_ve_o_cliente_sem_validar_atribuicao():
    d = FakeDirectory(atribuido=False)
    r = _get(d, **_h(roles="mjv-admin", customer=CLIENTE))
    assert r.json() == {"todos": False, "tenant_id": CLIENTE}
    assert "mjv_atribuido" not in d.chamadas


def test_mjv_member_atribuido_ve_o_cliente():
    r = _get(FakeDirectory(atribuido=True), **_h(roles="mjv-member", customer=CLIENTE))
    assert r.json() == {"todos": False, "tenant_id": CLIENTE}


def test_mjv_member_nao_atribuido_e_403():
    r = _get(FakeDirectory(atribuido=False), **_h(roles="mjv-member", customer=CLIENTE))
    assert r.status_code == 403


def test_mjv_member_sem_cliente_nunca_ve_tudo():
    """O "tudo" é só do admin. O member sem cliente cai no customer padrão, como nas sessões."""
    r = _get(FakeDirectory(customer_default=CLIENTE), **_h(roles="mjv-member"))
    assert r.json() == {"todos": False, "tenant_id": CLIENTE}


def test_usuario_de_cliente_ignora_o_x_customer_id():
    r = _get(FakeDirectory(), **_h(roles="customer-admin", customer=OUTRO))
    assert r.json() == {"todos": False, "tenant_id": DO_TOKEN}


def test_usuario_de_cliente_sem_papel_nenhum_nunca_ve_tudo():
    r = _get(FakeDirectory(), **_h(roles=""))
    assert r.json() == {"todos": False, "tenant_id": DO_TOKEN}


@pytest.mark.parametrize("roles", ["mjv-admin", "mjv-member", ""])
def test_sem_x_user_sub_e_401_antes_de_tudo(roles):
    d = FakeDirectory()
    r = _get(d, **_h(roles=roles, sub=""))
    assert r.status_code == 401
    assert d.chamadas == {}


def test_public_fora_do_ar_e_503():
    d = FakeDirectory(erra_em={"mjv_atribuido"})
    r = _get(d, **_h(roles="mjv-member", customer=CLIENTE))
    assert r.status_code == 503
    assert r.json()["detail"] == tenant.MSG_SERVICO_INDISPONIVEL


# ── O tipo ───────────────────────────────────────────────────────────────────


def test_tenant_vazio_nao_vira_tudo_por_acidente():
    with pytest.raises(ValueError):
        tenant.EscopoDeLeitura("   ")


def test_tudo_so_pelo_nome():
    assert tenant.EscopoDeLeitura.todos_os_tenants().todos is True
    assert tenant.EscopoDeLeitura(CLIENTE).todos is False

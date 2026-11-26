"""A máquina de decisão do TENANT EFETIVO, sem banco.

Os ramos de `tenant.get_resolved_tenant_id` (401 sem identidade, mjv-admin, mjv-member
atribuído, mjv-member recusado, default do MJV, MJV sem cliente algum, não-MJV pelo claim,
401 sem claim, 401 no tenant de bypass, 503) são afirmados contra um dublê do
`UserDirectory` — nenhum Postgres, nenhuma tabela `public.*`.

POR QUE SEM BANCO, e não em `-m pg`: o que se verifica aqui é a DECISÃO, não o SQL. O SQL
tem os seus próprios casos em `test_pg_user_directory.py`, com as tabelas de verdade. Estes
casos vão para o gate DEFAULT de propósito — é onde uma regressão da borda de auth fica
visível em ~1 s, em qualquer máquina, sem container nenhum.

O dublê é instalado por `dependency_overrides[tenant.get_user_directory]`, o mesmo seam que
o personas usa (`tests/e2e/test_auth.py:56`). A app é montada aqui, mínima, com uma única
rota que devolve o tenant resolvido: assim o caso mede a dependency, e não o comportamento
de nenhuma rota de sessão (essas têm os seus testes em `test_routes_sessions_tenant.py`).

⚠ MUDANÇA DE CONTRATO nesta suíte (feature `squad-sessoes-tenant-real-do-token`): o tenant
do chamador não-MJV vem do header `x-tenant-id` (claim do token), não mais de um SELECT em
`public.users`. Os dois casos que FIXAVAM o tenant de dev como desfecho legítimo foram
removidos: hoje esse valor é motivo de 401, não de 200.
"""

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

import tenant

BYPASS = tenant.TENANT_DE_BYPASS


class FakeDirectory:
    """Dublê do `UserDirectory`: responde o que o caso pediu e conta as chamadas.

    `erra_em` recebe nomes de método que devem levantar `OperationalError` — é como o caso
    do 503 reproduz "o `public.*` não responde" sem derrubar banco nenhum.
    """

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


def _client(directory: FakeDirectory) -> TestClient:
    app = FastAPI()
    app.dependency_overrides[tenant.get_user_directory] = lambda: directory

    @app.get("/tenant-efetivo")
    async def _rota(tenant_id: str = Depends(tenant.get_resolved_tenant_id)):
        return {"tenant_id": tenant_id}

    return TestClient(app)


def _get(directory: FakeDirectory, **headers):
    return _client(directory).get("/tenant-efetivo", headers=headers)


# ── 401: ausência de identidade (é o que fecha a entrada direta pelo ALB) ────

def test_sem_x_user_sub_e_401_sem_consultar_o_banco():
    """Decisão C-3, fail-closed. E o banco não é tocado: o 401 sai antes de qualquer SELECT
    — é o que impede que a porta do ALB custe round-trip por requisição."""
    d = FakeDirectory()
    r = _get(d, **{"x-tenant-id": "tenant-a"})

    assert r.status_code == 401
    assert "x-user-sub" in r.json()["detail"]
    assert d.chamadas == {}, "o 401 não deve consultar public.*"


# ── MJV: as quatro combinações de role × x-customer-id ──────────────────────

def test_mjv_admin_com_customer_id_honra_sem_validar_atribuicao():
    """`mjv-admin` é a role que pode atender qualquer cliente: o customer selecionado vale
    como veio, e `mjv_customer_assignments` não é nem consultada."""
    d = FakeDirectory(atribuido=False)
    r = _get(d, **{"x-user-sub": "sub-mjv", "x-app-roles": "mjv-admin", "x-customer-id": "cliente-x"})

    assert r.status_code == 200
    assert r.json()["tenant_id"] == "cliente-x"
    assert "mjv_atribuido" not in d.chamadas


def test_mjv_member_atribuido_honra_o_customer():
    d = FakeDirectory(atribuido=True)
    r = _get(d, **{"x-user-sub": "sub-mjv", "x-app-roles": "mjv-member", "x-customer-id": "cliente-x"})

    assert r.status_code == 200
    assert r.json()["tenant_id"] == "cliente-x"
    assert d.chamadas["mjv_atribuido"] == 1, "member exige a checagem de atribuição"


def test_mjv_member_nao_atribuido_e_403():
    """403 e NÃO 404: aqui a resposta não esconde existência de recurso nenhum — o pedido é
    "assuma este customer", e a recusa é de autorização. O 404 (que evita enumerar sessão)
    é o padrão das ROTAS de sessão, não da resolução de tenant."""
    d = FakeDirectory(atribuido=False)
    r = _get(d, **{"x-user-sub": "sub-mjv", "x-app-roles": "mjv-member", "x-customer-id": "cliente-x"})

    assert r.status_code == 403
    assert "não atribuído" in r.json()["detail"]


def test_mjv_sem_customer_id_usa_o_default_mais_recente():
    """Sem seletor na interface, o MJV cai no customer atribuído mais recentemente. Quem
    garante o "mais recente" (o `ORDER BY assigned_at DESC`) é o adapter, em `-m pg`.

    O `x-tenant-id` vai junto de propósito: o caso prova que o customer default VENCE o
    claim, e não que ele funciona só na ausência dele."""
    d = FakeDirectory(customer_default="cliente-recente")
    r = _get(d, **{
        "x-user-sub": "sub-mjv",
        "x-app-roles": "mjv-admin",
        "x-tenant-id": "tenant-de-origem-mjv",
    })

    assert r.status_code == 200
    assert r.json()["tenant_id"] == "cliente-recente"


def test_mjv_sem_customer_e_sem_atribuicao_cai_no_proprio_tenant_do_token():
    """Terceiro degrau do ramo MJV — decisão D-2, paridade com o personas (`f6e45c1f`).

    Não é conveniência: `public.mjv_customer_assignments` está VAZIA em dev e 8 dos 13
    usuários são MJV. Sem este degrau, a tela responderia 401 para a maioria de quem a usa.
    """
    d = FakeDirectory(customer_default=None)
    r = _get(d, **{
        "x-user-sub": "sub-mjv",
        "x-app-roles": "mjv-member",
        "x-tenant-id": "tenant-de-origem-mjv",
    })

    assert r.status_code == 200
    assert r.json()["tenant_id"] == "tenant-de-origem-mjv"
    assert d.chamadas["customer_default_mjv"] == 1, "o degrau só vale depois de tentar o default"


# ── Usuário de tenant: o claim, e nada de banco ─────────────────────────────

def test_usuario_de_tenant_resolve_pelo_claim_sem_tocar_o_banco():
    """SQTR-01. O `chamadas == {}` é a asserção que importa: antes desta feature este ramo
    fazia 1 SELECT por requisição — um SELECT cujo `WHERE keycloak_id = :sub` nunca casava.
    """
    d = FakeDirectory()
    r = _get(d, **{"x-user-sub": "sub-cliente", "x-tenant-id": "tenant-do-cliente"})

    assert r.status_code == 200
    assert r.json()["tenant_id"] == "tenant-do-cliente"
    assert d.chamadas == {}, "o ramo não-MJV não consulta public.*"


def test_sem_x_tenant_id_e_401():
    """SQTR-05. Nada de tenant default: o que sobra é identidade real do token, ou erro."""
    d = FakeDirectory()
    r = _get(d, **{"x-user-sub": "sub-cliente"})

    assert r.status_code == 401
    assert r.json()["detail"] == "Tenant não determinado"


def test_x_tenant_id_no_tenant_de_bypass_e_401():
    """SQTR-05, e é a divergência DELIBERADA em relação ao personas (que só checa vazio).

    O gateway ainda tem `claims.tenant_id ?? DEFAULT_DEV_TENANT_ID`
    (`auth.helpers.ts:163`): um token sem o claim chega aqui carimbado com o tenant de
    bypass. Aceitá-lo reabriria o balde compartilhado que esta borda existe para fechar.
    Medido no RDS dev: nenhum dos 13 usuários vive nesse tenant."""
    d = FakeDirectory()
    r = _get(d, **{"x-user-sub": "sub-cliente", "x-tenant-id": BYPASS})

    assert r.status_code == 401
    assert r.json()["detail"] == "Tenant não determinado"


@pytest.mark.parametrize(
    ("headers", "directory"),
    [
        ({"x-user-sub": "s"}, FakeDirectory()),
        ({"x-user-sub": "s", "x-tenant-id": BYPASS}, FakeDirectory()),
        ({"x-user-sub": "s", "x-app-roles": "mjv-admin"}, FakeDirectory()),
        ({"x-user-sub": "s", "x-app-roles": "mjv-member", "x-tenant-id": BYPASS}, FakeDirectory()),
        ({"x-user-sub": "s", "x-app-roles": "mjv-admin", "x-customer-id": "c"}, FakeDirectory()),
        ({"x-user-sub": "s", "x-tenant-id": "t-real"}, FakeDirectory()),
    ],
    ids=["sem-claim", "claim-bypass", "mjv-sem-nada", "mjv-claim-bypass", "mjv-customer", "claim-real"],
)
def test_nenhum_ramo_devolve_o_tenant_de_bypass(headers, directory):
    """SQTR-04 — a varredura. O valor `00000000-…` deixou de ser um desfecho possível da
    resolução: ou a resposta é um tenant vindo do request, ou é erro."""
    r = _get(directory, **headers)

    if r.status_code == 200:
        assert r.json()["tenant_id"] != BYPASS


# ── 503: o diretório não responde ───────────────────────────────────────────

@pytest.mark.parametrize(
    ("headers", "metodo"),
    [
        ({"x-user-sub": "sub-mjv", "x-app-roles": "mjv-member", "x-customer-id": "c-x"}, "mjv_atribuido"),
        ({"x-user-sub": "sub-mjv", "x-app-roles": "mjv-admin"}, "customer_default_mjv"),
    ],
    ids=["mjv-member", "mjv-default"],
)
def test_operational_error_em_qualquer_ramo_e_503_com_mensagem_opaca(headers, metodo):
    """503 (não 500), e com `detail` que NÃO entrega topologia de banco.

    A asserção negativa é o ponto: a rota é alcançável direto pelo ALB, então o corpo do
    erro é reconhecimento de graça para quem chamar. Nem o schema, nem a tabela, nem o
    verbo da query podem aparecer.

    ⚠ O ramo não-MJV saiu desta parametrização porque não consulta mais o banco — não há
    `OperationalError` possível nele. É ganho, não cobertura perdida."""
    d = FakeDirectory(erra_em=[metodo])
    r = _get(d, **headers)

    assert r.status_code == 503
    detail = r.json()["detail"]
    assert detail == tenant.MSG_SERVICO_INDISPONIVEL
    for vazamento in ("public", "users", "SELECT", "crew", "mjv_customer_assignments"):
        assert vazamento not in detail, f"o 503 não pode citar `{vazamento}`"


# ═══════════════ T6 · O GATE DE PAPEL DAS ROTAS DE ESCRITA ═══════════════
#
# `require_mjv_admin` responde outra pergunta que `get_resolved_tenant_id`: não "de qual
# tenant este chamador é", mas "ele pode CURAR a biblioteca". Ler o acervo é de todo
# mundo; escrever é de quem tem o papel (D-3 e D-7 de `studio-dossies-crud`).
#
# Sem banco, pelo mesmo motivo do resto do arquivo: o que se verifica é a DECISÃO.
# `require_mjv_admin` nem sequer tem `UserDirectory` na assinatura — ela lê um header e
# decide. Um teste que precisasse de Postgres para isso estaria testando outra coisa.


def _client_admin() -> TestClient:
    app = FastAPI()

    @app.get("/so-curadoria")
    async def _rota(sub: str = Depends(tenant.require_mjv_admin)):
        return {"sub": sub}

    return TestClient(app)


def _admin(**headers):
    return _client_admin().get("/so-curadoria", headers=headers)


def test_mjv_admin_passa_e_recebe_o_proprio_sub_de_volta():
    r = _admin(**{"x-user-sub": "sub-1", "x-app-roles": "mjv-admin"})

    assert r.status_code == 200
    assert r.json() == {"sub": "sub-1"}


def test_o_papel_e_achado_no_meio_da_lista():
    """O header é CSV e a ordem não é nossa: `in` sobre o conjunto, nunca `==`."""
    r = _admin(**{"x-user-sub": "sub-1", "x-app-roles": " squad-user , mjv-admin ,outro "})

    assert r.status_code == 200


@pytest.mark.parametrize(
    "roles",
    [
        "mjv-member",          # é da MJV, mas não cura a biblioteca
        "squad-user",
        "",                    # header presente e vazio
        "mjv-admin-junior",    # prefixo não basta
        "MJV-ADMIN",           # e o papel é sensível a caixa
    ],
    ids=["mjv-member", "squad-user", "vazio", "prefixo", "caixa-alta"],
)
def test_quem_nao_tem_o_papel_e_403(roles):
    r = _admin(**{"x-user-sub": "sub-1", "x-app-roles": roles})

    assert r.status_code == 403


def test_sem_o_header_de_papeis_e_403():
    """Fail-closed: a ausência do header não é "sem restrição", é "não tem o papel"."""
    r = _admin(**{"x-user-sub": "sub-1"})

    assert r.status_code == 403


def test_o_403_nao_diz_quais_papeis_existem():
    """Opaco como o 503 de `MSG_SERVICO_INDISPONIVEL`: quem tem o papel não precisa da
    lista, e quem não tem, menos ainda."""
    detalhe = _admin(**{"x-user-sub": "sub-1", "x-app-roles": "squad-user"}).json()["detail"]

    assert "mjv-admin" not in detalhe
    assert "mjv-member" not in detalhe


def test_sem_identidade_e_401_e_nao_403():
    """Portão antes da forma, e nesta ordem: `get_current_user_id` é dependency de
    `require_mjv_admin`, então quem não se identificou nem chega à checagem de papel.

    A distinção importa para quem consome: 401 é "entre de novo", 403 é "você entrou, mas
    isto não é seu". Responder 403 a quem não se identificou mandaria a pessoa pedir
    permissão quando o que falta é login.
    """
    r = _admin(**{"x-app-roles": "mjv-admin"})

    assert r.status_code == 401
    assert r.json()["detail"] == "identidade ausente (x-user-sub)"


def test_o_gate_de_papel_nao_toca_o_diretorio_de_usuarios():
    """Nenhum round-trip: a decisão está no header, e o 403 sai antes de qualquer SELECT.

    É a mesma economia do 401 de `_resolve_tenant_id`, e pelo mesmo motivo — porta do ALB
    não pode custar consulta a banco por requisição.
    """
    directory = FakeDirectory(atribuido=True, customer_default="cliente-X")
    app = FastAPI()
    app.dependency_overrides[tenant.get_user_directory] = lambda: directory

    @app.get("/so-curadoria")
    async def _rota(sub: str = Depends(tenant.require_mjv_admin)):
        return {"sub": sub}

    TestClient(app).get("/so-curadoria", headers={"x-user-sub": "s", "x-app-roles": "x"})

    assert directory.chamadas == {}


# ── O contrato de corpo compartilhado ────────────────────────────────────────


def test_o_corpo_compartilhado_recusa_chave_desconhecida():
    """`routes/_contratos.Corpo` é a base que `studio.py` usava privada.

    Um campo que o servidor não conhece tem de QUEBRAR o pedido, não sumir em silêncio —
    sumir em silêncio é como um front que já manda `archived` acha que arquivou algo.
    """
    import pydantic

    from routes._contratos import Corpo

    class Exemplo(Corpo):
        nome: str

    assert Exemplo(nome="ok").nome == "ok"
    with pytest.raises(pydantic.ValidationError):
        Exemplo(nome="ok", tenant_id="quem-mandou-escolheu-o-dono")


def test_studio_usa_a_base_compartilhada_e_nao_uma_copia():
    """Duas bases com a mesma regra divergem no primeiro ajuste — o ponto de subir o
    `_Corpo` para `_contratos.py` era não ter a segunda."""
    from routes._contratos import Corpo
    from routes.studio import SquadDoPainel

    assert issubclass(SquadDoPainel, Corpo)

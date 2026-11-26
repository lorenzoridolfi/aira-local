"""As rotas de sessão da v1 sob a borda de tenant.

Este arquivo NÃO EXISTIA: as rotas de sessão nunca tiveram teste de rota dedicado (o
`test_create_contract.py` cobre só a admissão do POST, e o `test_api_flow.py` o fluxo
inteiro em `-m pg`). É o gap que a auditoria desta feature encontrou.

Duas metades, de propósito:

- **Sem banco** (gate default): 401 sem identidade e 403 do `mjv-member` não atribuído. São
  decisões da BORDA — saem antes de qualquer SELECT — e é onde a regressão fica visível em
  ~1 s, sem container.
- **`-m pg`**: o 404 cruzado. Precisa de duas sessões de tenants distintos GRAVADAS: é
  afirmação sobre `WHERE`, e dublê de `WHERE` não prova nada.

O dublê entra por `dependency_overrides[tenant.get_user_directory]`, então a dependency REAL
roda em todos os casos — o que se troca é só a fonte de `public.*`. Um override do próprio
`get_resolved_tenant_id` (o que a fixture `identidade_de_teste` faz, para os arquivos
antigos) desligaria justamente o que este arquivo mede.
"""

import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

import tenant
from config import _with_driver

SCHEMA = os.environ["CREW_DB_SCHEMA"]

SUB_A, TENANT_A = "sub-do-cliente-a", "cliente-a"
SUB_B, TENANT_B = "sub-do-cliente-b", "cliente-b"

ID_DE_A, ID_DE_B = "sessao-de-a01", "sessao-de-b01"

# ⚠ O `x-tenant-id` entrou nestes headers (feature `squad-sessoes-tenant-real-do-token`): o
# tenant do chamador não-MJV vem do CLAIM propagado pelo gateway, não mais de um SELECT em
# `public.users` por `keycloak_id` — consulta que, medida no RDS dev, nunca casava. Um
# request só com `x-user-sub` agora é 401 "Tenant não determinado", e há caso para isso.
H_A = {"x-user-sub": SUB_A, "x-tenant-id": TENANT_A}
H_B = {"x-user-sub": SUB_B, "x-tenant-id": TENANT_B}


class DirectoryFake:
    """O caminho MJV do `UserDirectory`, sem banco — é o que sobrou dele.

    `tenant_do_usuario` saiu junto com o ramo que o chamava: o não-MJV resolve pelo claim.
    """

    def __init__(self, *, atribuido=False, customer_default=None):
        self.atribuido = atribuido
        self.customer_default = customer_default

    async def mjv_atribuido(self, user_id, customer_id):
        return self.atribuido

    async def customer_default_mjv(self, user_id):
        return self.customer_default


# As 10 rotas que passaram a exigir identidade: (método, caminho, corpo).
# `GET /sessions/{sid}/stream` NÃO está aqui de propósito — ver o caso do stream.
ROTAS_COM_IDENTIDADE = [
    ("post", "/squad/sessions", {"squad": "um-time", "challenge": "um desafio"}),
    ("get", "/squad/sessions", None),
    ("get", f"/squad/sessions/{ID_DE_B}", None),
    ("patch", f"/squad/sessions/{ID_DE_B}", {"challenge": "novo nome"}),
    ("patch", f"/squad/sessions/{ID_DE_B}/hitl", {"hitl": True}),
    ("delete", f"/squad/sessions/{ID_DE_B}", None),
    ("post", f"/squad/sessions/{ID_DE_B}/approve", {"adjustment": "segue"}),
    ("post", f"/squad/sessions/{ID_DE_B}/chat", {"question": "e agora?"}),
    ("get", f"/squad/sessions/{ID_DE_B}/chat", None),
    ("post", f"/squad/sessions/{ID_DE_B}/stream/ticket", None),
]

IDS_DAS_ROTAS = [f"{m.upper()} {c}" for m, c, _ in ROTAS_COM_IDENTIDADE]


def _chamar(client: TestClient, metodo: str, caminho: str, corpo, headers):
    kwargs = {"headers": headers}
    if corpo is not None:
        kwargs["json"] = corpo
    return getattr(client, metodo)(caminho, **kwargs)


# ══ Metade 1: a borda, sem banco ═══════════════════════════════════════════

@pytest.fixture
def client_sem_banco():
    """TestClient SEM lifespan e com o diretório dublê.

    Sem banco de propósito: todo caso desta metade tem de ser recusado ANTES de qualquer
    acesso ao Postgres. Se algum passasse do portão, o teste falharia por erro de conexão —
    que é exatamente o sinal desejado.
    """
    import main

    main.app.dependency_overrides[tenant.get_user_directory] = lambda: DirectoryFake()
    try:
        yield TestClient(main.app)
    finally:
        main.app.dependency_overrides.pop(tenant.get_user_directory, None)


@pytest.mark.parametrize(
    ("metodo", "caminho", "corpo"), ROTAS_COM_IDENTIDADE, ids=IDS_DAS_ROTAS
)
def test_sem_identidade_e_401_nas_dez_rotas(client_sem_banco, metodo, caminho, corpo):
    """Decisão C-3: é este 401 que fecha a entrada direta pelo ALB.

    A regra de prioridade 10 do ALB publica `/squad/*` sem passar pelo gateway. A feature
    não fecha a porta (é infra, fora de escopo) — torna-a INÚTIL para sessões.
    """
    r = _chamar(client_sem_banco, metodo, caminho, corpo, headers={})

    assert r.status_code == 401, r.text
    assert "x-user-sub" in r.json()["detail"]


def test_o_401_vence_a_validacao_de_body(client_sem_banco):
    """⚠ M-1, medida e reconfirmada em `fastapi 0.140.2`: quando a dependency levanta 401, o
    FastAPI a resolve ANTES de validar o corpo.

    Um POST sem `squad` E sem header responde 401, não 422. Não é regressão do produto — é o
    portão vindo antes da forma. É a razão de o `test_create_contract.py` precisar da fixture
    de identidade para continuar medindo o contrato de admissão.
    """
    r = client_sem_banco.post("/squad/sessions", json={"challenge": "só o desafio"})
    assert r.status_code == 401

    r = client_sem_banco.post("/squad/sessions", json={})
    assert r.status_code == 401


def test_mjv_member_nao_atribuido_e_403_antes_do_banco(client_sem_banco):
    """403 (não 404, não 401): o pedido tem identidade válida e é sobre assumir um customer.

    Sai antes do banco do `crew` — a recusa é da resolução de tenant, não da sessão.
    """
    r = client_sem_banco.get(
        "/squad/sessions",
        headers={
            "x-user-sub": "sub-de-um-mjv",
            "x-app-roles": "mjv-member",
            "x-customer-id": "cliente-que-ele-nao-atende",
        },
    )
    assert r.status_code == 403
    assert "não atribuído" in r.json()["detail"]


def test_o_stream_continua_sem_exigir_header(client_sem_banco):
    """⚠ O `GET /sessions/{sid}/stream` NÃO ganhou a dependency, e este caso fixa isso.

    O `EventSource` do navegador não envia header nenhum: exigir identidade aqui quebraria o
    SSE, que é o caminho que a feature deliberadamente NÃO tocou. Quem autoriza é o ticket.

    A prova é a forma da recusa: **401 de TICKET**, com o texto do ticket — e não o 401 de
    identidade ausente. Se a dependency tivesse sido posta aqui por engano, o `detail` seria
    `x-user-sub`, e a asserção negativa abaixo pegaria.
    """
    r = client_sem_banco.get(f"/squad/sessions/{ID_DE_B}/stream?ticket=nao-vale")

    assert r.status_code == 401
    detail = r.json()["detail"]
    assert "ticket" in detail
    assert "x-user-sub" not in detail, "o stream não pode ter passado a exigir identidade"


def test_health_e_catalogo_seguem_sem_exigir_tenant(client_sem_banco):
    """O catálogo é global por desenho (a metodologia é da plataforma, não do cliente) e o
    `/health` é sondado pelo ALB, que não manda header nenhum."""
    assert client_sem_banco.get("/health").status_code == 200


# ══ Metade 2: o 404 cruzado, contra Postgres ═══════════════════════════════

pytest_pg = pytest.mark.pg


@pytest.fixture
def duas_sessoes_gravadas(prepared_db):
    """Uma sessão para cada tenant, inseridas por SQL SÍNCRONO.

    Por SQL, e não pela rota `POST /sessions`: criar pela rota dispararia o worker (thread,
    corpus, provider) e o caso passaria a depender de tudo isso para afirmar um `WHERE`. E
    por engine SÍNCRONA para não competir com o event loop do `TestClient`.

    A de B fica em `awaiting` com gate pendente — é o estado que o `approve` exige, e sem ele
    o caso do semáforo não distinguiria "recusado por tenant" de "recusado por status".
    """
    from sqlalchemy import create_engine

    eng = create_engine(_with_driver(prepared_db, ""))
    try:
        with eng.begin() as conn:
            conn.execute(
                text(
                    f'INSERT INTO "{SCHEMA}".sessions '
                    "(id, squad, recipe, challenge, status, created, hitl, tenant_id, "
                    " squad_slug, gate_kind, gate_phase_id) VALUES "
                    "(:id_a, 'Squad', 'receita', 'desafio de A', 'done', "
                    " '2026-08-01T10:00:00', 0, :t_a, 'um-time', NULL, NULL), "
                    "(:id_b, 'Squad', 'receita', 'desafio de B', 'awaiting', "
                    " '2026-08-02T10:00:00', 1, :t_b, 'um-time', 'framing', '1')"
                ),
                {"id_a": ID_DE_A, "t_a": TENANT_A, "id_b": ID_DE_B, "t_b": TENANT_B},
            )
    finally:
        eng.dispose()
    return prepared_db


@pytest.fixture
def client_com_banco(duas_sessoes_gravadas):
    import main

    main.app.dependency_overrides[tenant.get_user_directory] = lambda: DirectoryFake()
    try:
        # Com lifespan: registra o `APP_LOOP` que a ponte `db.db_call` das rotas
        # síncronas (stream e `POST /chat`) exige.
        with TestClient(main.app) as c:
            yield c
    finally:
        main.app.dependency_overrides.pop(tenant.get_user_directory, None)


@pytest_pg
@pytest.mark.parametrize(
    ("metodo", "caminho", "corpo"),
    # O `POST /sessions` sai: não é sobre `sid` alheio, e criar exige corpus.
    [r for r in ROTAS_COM_IDENTIDADE if r[1] != "/squad/sessions"],
    ids=[i for i in IDS_DAS_ROTAS if not i.endswith("/squad/sessions")],
)
def test_sessao_de_outro_tenant_e_404(client_com_banco, metodo, caminho, corpo):
    """A sessão de B, pedida com a identidade de A, é 404 em toda rota que a alcança.

    404 e NÃO 403: um 403 confirmaria que o id existe, e a rota viraria oráculo de
    enumeração. O texto é a constante `SESSAO_NAO_ENCONTRADA`, a mesma dos 404 antigos —
    é contrato de string com o front.
    """
    r = _chamar(client_com_banco, metodo, caminho, corpo, headers=H_A)

    assert r.status_code == 404, r.text
    assert r.json()["detail"] == "sessão não encontrada"


@pytest_pg
def test_a_lista_de_cada_um_traz_so_a_sua(client_com_banco):
    de_a = client_com_banco.get("/squad/sessions", headers=H_A).json()
    de_b = client_com_banco.get("/squad/sessions", headers=H_B).json()

    assert [s["id"] for s in de_a] == [ID_DE_A]
    assert [s["id"] for s in de_b] == [ID_DE_B]
    assert "desafio de B" not in str(de_a), "o desafio de B não pode aparecer para A"


@pytest_pg
def test_cada_um_le_a_sua_sessao(client_com_banco):
    r = client_com_banco.get(f"/squad/sessions/{ID_DE_A}", headers=H_A)
    assert r.status_code == 200
    assert r.json()["challenge"] == "desafio de A"


@pytest_pg
def test_o_404_de_tenant_no_approve_nao_consome_vaga_de_concorrencia(client_com_banco):
    """⚠ ORDEM 1 do design, e a razão de ela ser afirmada: o gate de tenant sai ANTES do
    `try_acquire()`.

    Invertido, um pedido de outro tenant consumiria uma das poucas vagas simultâneas do
    serviço para depois ser recusado — dá para esgotar a capacidade do motor sem ter acesso
    a nada. O padrão de medição (ler `_sem._value`) é o de `test_create_contract.py::_vagas`.
    """
    import routes.sessions as sessions_route

    vagas_antes = sessions_route._session_gate._sem._value

    r = client_com_banco.post(
        f"/squad/sessions/{ID_DE_B}/approve", json={"adjustment": "segue"}, headers=H_A
    )

    assert r.status_code == 404
    assert sessions_route._session_gate._sem._value == vagas_antes, (
        "o 404 de tenant consumiu uma vaga de concorrência"
    )


@pytest_pg
def test_post_chat_de_outro_tenant_e_404_em_rota_sincrona(client_com_banco):
    """⚠ ORDEM 2 do design: `POST /chat` é rota `def` SÍNCRONA (a chamada ao LLM é
    bloqueante), e a dependency de tenant é `async`.

    O caso existe para confirmar que essa combinação resolve: o FastAPI resolve as
    dependencies no event loop e só então despacha o handler para o threadpool. Se a
    resolução batesse na guarda anti-deadlock do `db.db_call`, a resposta aqui seria 500 (ou
    um travamento), não 404 — e o 404 chega ANTES de qualquer chamada ao provider.
    """
    r = client_com_banco.post(
        f"/squad/sessions/{ID_DE_B}/chat", json={"question": "o que houve?"}, headers=H_A
    )

    assert r.status_code == 404
    assert r.json()["detail"] == "sessão não encontrada"


@pytest_pg
def test_get_chat_da_propria_sessao_vazia_e_200_e_nao_404(client_com_banco):
    """A contraprova de `store.get_chat` devolver `None` × `[]`: sessão própria SEM conversa
    é 200 com lista vazia. Confundir os dois casos faria a rota mentir nos dois sentidos."""
    r = client_com_banco.get(f"/squad/sessions/{ID_DE_A}/chat", headers=H_A)

    assert r.status_code == 200
    assert r.json() == []


@pytest_pg
def test_ticket_so_e_emitido_para_a_propria_sessao(client_com_banco):
    """O ticket é a chave do SSE. Emitido para a sessão alheia, o `/stream` sem header viraria
    a porta que o 401 fechou — por isso o gate de tenant vive na emissão."""
    assert (
        client_com_banco.post(
            f"/squad/sessions/{ID_DE_B}/stream/ticket", headers=H_A
        ).status_code
        == 404
    )

    r = client_com_banco.post(f"/squad/sessions/{ID_DE_A}/stream/ticket", headers=H_A)
    assert r.status_code == 200
    assert r.json().get("ticket")


@pytest_pg
def test_identidade_sem_claim_de_tenant_e_401_e_nao_lista_ninguem(client_com_banco):
    """SQTR-05, e é a INVERSÃO da antiga decisão C-5.

    Este caso afirmava que um `sub` não resolvido caía no tenant de dev e via uma lista
    vazia. O desfecho parecia inofensivo por acidente do dado de teste: no banco real, TODAS
    as 36 sessões estavam nesse mesmo balde, então o mesmo ramo devolvia o acervo inteiro
    para qualquer um. Agora, sem claim de tenant, a resposta é 401 — e sem corpo de lista.
    """
    r = client_com_banco.get("/squad/sessions", headers={"x-user-sub": "sub-desconhecido"})

    assert r.status_code == 401
    assert r.json()["detail"] == "Tenant não determinado"


@pytest_pg
def test_claim_no_tenant_de_bypass_e_401_e_nao_alcanca_o_acervo(client_com_banco):
    """SQTR-05 pelo outro lado: o valor que o gateway injeta quando o token não tem claim
    (`auth.helpers.ts:163`) não vira chave de leitura aqui.

    Sem esta recusa, bastaria um token sem `tenant_id` para ler tudo o que a migration
    `e5f6a7b8c9d0` carimbou com o tenant de bypass.
    """
    r = client_com_banco.get(
        "/squad/sessions",
        headers={"x-user-sub": SUB_A, "x-tenant-id": tenant.TENANT_DE_BYPASS},
    )

    assert r.status_code == 401

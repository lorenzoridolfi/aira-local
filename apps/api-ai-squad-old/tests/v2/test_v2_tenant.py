"""A v2 sob a borda de tenant — e a prova de que a tabela compartilhada não abre brecha.

A v2 grava nas MESMAS tabelas da v1 e importa a infra dela sem alterá-la
(`v2/routes/sessions.py:52-59`). É o que fez a feature do motor novo custar três rotas em vez
de dezesseis — e é exatamente por isso que o escopo de tenant tinha de atravessar junto: uma
sessão criada pela v2 sem carimbo apareceria na biblioteca de quem estivesse no tenant de dev.

O caso central deste arquivo é cruzado de propósito: a sessão nasce pela **v2** e é pedida
pelas rotas de leitura da **v1** com a identidade do outro cliente.
"""

import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

import tenant
from config import _with_driver

SCHEMA = os.environ["CREW_DB_SCHEMA"]

SUB_A, TENANT_A = "sub-a-da-v2", "cliente-a-da-v2"
SUB_B, TENANT_B = "sub-b-da-v2", "cliente-b-da-v2"

# ⚠ O `x-tenant-id` entrou aqui pelo mesmo motivo do `test_routes_sessions_tenant.py`: o
# tenant do não-MJV passou a vir do claim propagado pelo gateway.
H_A = {"x-user-sub": SUB_A, "x-tenant-id": TENANT_A}
H_B = {"x-user-sub": SUB_B, "x-tenant-id": TENANT_B}

SQUAD_DO_DEMO = "opportunity-committee"


class DirectoryFake:
    """Só o caminho MJV — `tenant_do_usuario` saiu do Protocol junto com o ramo que o usava."""

    async def mjv_atribuido(self, user_id, customer_id):
        return False

    async def customer_default_mjv(self, user_id):
        return None


# ── Sem banco: identidade exigida nas duas rotas, e o stream isento ────────

@pytest.fixture
def client_sem_banco():
    import main

    main.app.dependency_overrides[tenant.get_user_directory] = lambda: DirectoryFake()
    try:
        yield TestClient(main.app)
    finally:
        main.app.dependency_overrides.pop(tenant.get_user_directory, None)


@pytest.mark.parametrize(
    ("metodo", "caminho", "corpo"),
    [
        ("post", "/squad/v2/sessions", {"squad": SQUAD_DO_DEMO, "challenge": "um desafio"}),
        ("post", "/squad/v2/sessions/qualquer-sid/stream/ticket", None),
        # `squad-v2-cancelar-sessao` (RN-2): parar a sessão de outro tenant seria negação
        # de serviço cruzada — a rota mais barata de abusar de todo o serviço.
        ("post", "/squad/v2/sessions/qualquer-sid/cancel", None),
    ],
    ids=[
        "POST /v2/sessions",
        "POST /v2/sessions/{sid}/stream/ticket",
        "POST /v2/sessions/{sid}/cancel",
    ],
)
def test_sem_identidade_e_401(client_sem_banco, metodo, caminho, corpo):
    kwargs = {"json": corpo} if corpo is not None else {}
    r = getattr(client_sem_banco, metodo)(caminho, **kwargs)

    assert r.status_code == 401
    assert "x-user-sub" in r.json()["detail"]


def test_o_stream_da_v2_continua_sem_exigir_header(client_sem_banco):
    """Mesma decisão da v1: o `EventSource` não manda header, e quem autoriza é o ticket.

    A recusa tem de ser a de TICKET — se a dependency tivesse entrado aqui, o `detail` diria
    `x-user-sub`."""
    r = client_sem_banco.get("/squad/v2/sessions/algum-sid/stream?ticket=nao-vale")

    assert r.status_code == 401
    detail = r.json()["detail"]
    assert "ticket" in detail
    assert "x-user-sub" not in detail


# ── `-m pg`: o cruzamento v2 → v1 ─────────────────────────────────────────

@pytest.fixture
def client_com_banco(prepared_db):
    import main

    main.app.dependency_overrides[tenant.get_user_directory] = lambda: DirectoryFake()
    try:
        with TestClient(main.app) as c:
            yield c
    finally:
        main.app.dependency_overrides.pop(tenant.get_user_directory, None)


def _sessao_gravada(url: str, sid: str, tenant_id: str, challenge: str) -> None:
    """Insere uma sessão já terminada, por SQL síncrono.

    `done` de propósito: o caso é sobre LEITURA cruzada, e uma sessão viva deixaria uma
    thread de worker pendurada só para afirmar um `WHERE`.
    """
    eng = create_engine(_with_driver(url, ""))
    try:
        with eng.begin() as conn:
            conn.execute(
                text(
                    f'INSERT INTO "{SCHEMA}".sessions '
                    "(id, squad, recipe, challenge, status, created, hitl, tenant_id, squad_slug) "
                    "VALUES (:sid, 'Comitê', 'receita', :challenge, 'done', "
                    "'2026-08-05T10:00:00', 0, :tenant, :slug)"
                ),
                {"sid": sid, "challenge": challenge, "tenant": tenant_id, "slug": SQUAD_DO_DEMO},
            )
    finally:
        eng.dispose()


@pytest.mark.pg
def test_sessao_criada_pela_v2_e_404_para_o_outro_tenant_nas_rotas_da_v1(
    client_com_banco, prepared_db
):
    """⚠ O caso que prova que a tabela compartilhada não é brecha.

    A sessão é de A; B a pede pelas rotas de LEITURA DA V1 — que são as que servem as sessões
    da v2, já que o motor novo não tem rotas próprias de leitura. Se o carimbo de tenant não
    atravessasse a fronteira v2→v1, este é o teste que ficaria vermelho.
    """
    _sessao_gravada(prepared_db, "v2-de-a-0001", TENANT_A, "desafio da v2 de A")

    assert client_com_banco.get("/squad/sessions/v2-de-a-0001", headers=H_A).status_code == 200
    assert client_com_banco.get("/squad/sessions/v2-de-a-0001", headers=H_B).status_code == 404
    assert client_com_banco.get(
        "/squad/sessions/v2-de-a-0001/chat", headers=H_B
    ).status_code == 404
    assert client_com_banco.delete(
        "/squad/sessions/v2-de-a-0001", headers=H_B
    ).status_code == 404

    lista_de_b = client_com_banco.get("/squad/sessions", headers=H_B).json()
    assert lista_de_b == [], "a sessão da v2 de A não pode aparecer para B"


@pytest.mark.pg
def test_o_ticket_da_v2_nao_e_emitido_para_sessao_de_outro_tenant(client_com_banco, prepared_db):
    _sessao_gravada(prepared_db, "v2-de-a-0002", TENANT_A, "outro desafio de A")

    assert client_com_banco.post(
        "/squad/v2/sessions/v2-de-a-0002/stream/ticket", headers=H_B
    ).status_code == 404

    r = client_com_banco.post(
        "/squad/v2/sessions/v2-de-a-0002/stream/ticket", headers=H_A
    )
    assert r.status_code == 200
    assert r.json().get("ticket")


@pytest.mark.pg
def test_client_key_da_v2_e_escopado(client_com_banco, prepared_db):
    """A idempotência da v2 usa a MESMA chamada de store da v1, então herda o predicado.

    O caso afirma pelo comportamento observável: a sessão VIVA de A com uma `client_key` não
    é devolvida a B — que recebe uma sessão nova, com `session_id` próprio e sem `reused`.
    """
    chave = f"{SQUAD_DO_DEMO}::mesmo desafio nos dois clientes"

    eng = create_engine(_with_driver(prepared_db, ""))
    try:
        with eng.begin() as conn:
            conn.execute(
                text(
                    f'INSERT INTO "{SCHEMA}".sessions '
                    "(id, squad, recipe, challenge, status, created, hitl, tenant_id, "
                    " squad_slug, client_key) VALUES "
                    "(:sid, 'Comitê', 'receita', :ch, 'awaiting', '2026-08-05T10:00:00', 0, "
                    " :tenant, :slug, :chave)"
                ),
                {
                    "sid": "v2-viva-de-a",
                    "ch": "mesmo desafio nos dois clientes",
                    "tenant": TENANT_A,
                    "slug": SQUAD_DO_DEMO,
                    "chave": chave,
                },
            )
    finally:
        eng.dispose()

    # A, com a mesma chave, recebe a SUA sessão viva de volta (reuso preservado).
    r_a = client_com_banco.post(
        "/squad/v2/sessions",
        json={
            "squad": SQUAD_DO_DEMO,
            "challenge": "mesmo desafio nos dois clientes",
            "client_key": chave,
        },
        headers=H_A,
    )
    assert r_a.status_code == 200
    assert r_a.json() == {"session_id": "v2-viva-de-a", "status": "awaiting", "reused": True}

    # B, com a chave IDÊNTICA, não pode receber a sessão de A.
    #
    # ⚠ A prova é por 429, e é DELIBERADO: no `POST /v2/sessions` o teto de concorrência é
    # checado IMEDIATAMENTE APÓS a consulta por `client_key`. Com as vagas esgotadas, um 429
    # só pode ter saído de um caminho que passou pela consulta SEM encontrar sessão — se o
    # predicado de tenant não existisse, a resposta teria sido 200 com `reused: true` e a
    # sessão de A, porque o reuso retorna ANTES do teto.
    #
    # Medir assim evita que o caso dispare um worker de verdade (thread + motor do demo) só
    # para afirmar um `WHERE`: a thread sobreviveria ao fim do teste e o loop do `TestClient`
    # fecharia debaixo dela, deixando `RuntimeError: Event loop is closed` no relatório.
    from routes.sessions import _session_gate

    vagas = []
    while _session_gate.try_acquire():
        vagas.append(1)
    try:
        r_b = client_com_banco.post(
            "/squad/v2/sessions",
            json={
                "squad": SQUAD_DO_DEMO,
                "challenge": "mesmo desafio nos dois clientes",
                "client_key": chave,
            },
            headers=H_B,
        )
    finally:
        for _ in vagas:
            _session_gate.release()

    assert r_b.status_code == 429, (
        "B recebeu resposta de reuso: a sessão de A atravessou a fronteira de tenant"
    )
    assert "v2-viva-de-a" not in r_b.text

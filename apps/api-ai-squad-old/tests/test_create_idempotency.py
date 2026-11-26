"""
Idempotência do POST /sessions via client_key (provider stub, offline).

O front manda client_key = "squad::desafio". Um reload no meio do fluxo cancela
o fetch com o POST já em processamento: a sessão nasce no motor, a resposta não
chega e o cliente reposta — sem a chave, cada reposte virava OUTRA sessão viva
(o vazamento que saturou o teto de concorrência na demo).
"""

import time

import pytest

import config

pytestmark = pytest.mark.pg

_OPEN: list = []


@pytest.fixture(autouse=True)
def _env(corpus_ingerido, identidade_de_teste):
    """Provider stub + corpus INGERIDO (`corpus_ingerido` embute o `prepared_db`); fecha
    os clients no teardown. Sem o corpus, a criação de sessão devolve 404: a existência
    de um time é fato de banco desde a migração do corpus.

    `identidade_de_teste`: as rotas de sessão exigem identidade. Os casos de reuso abaixo
    rodam todos no MESMO tenant — que é a condição em que a idempotência deve funcionar. O
    caso de tenants DISTINTOS (a colisão de `client_key`) está no fim do arquivo e monta a
    sua própria identidade, porque é justamente a fixture que ele não pode usar."""
    config.LLM_PROVIDER = "stub"
    _OPEN.clear()
    yield
    for c in _OPEN:
        try:
            c.__exit__(None, None, None)
        except Exception:
            pass
    _OPEN.clear()


def _client():
    """TestClient com lifespan ATIVO (set_app_loop + reconcile)."""
    from fastapi.testclient import TestClient
    import main
    c = TestClient(main.app)
    c.__enter__()
    _OPEN.append(c)
    return c


def _wait_status(c, sid, want, tries=150):
    s = None
    for _ in range(tries):
        s = c.get(f"/squad/sessions/{sid}").json()
        if s["status"] == want:
            return s
        if s["status"] == "error":
            raise AssertionError(f"sessão deu erro: {s.get('error')}")
        time.sleep(0.1)
    raise AssertionError(f"status '{want}' não chegou; último={s['status'] if s else '?'}")


def test_same_client_key_reuses_alive_session():
    """Sessão pausada num gate (viva) + repost com a mesma chave → MESMA sessão,
    marcada como reused; nenhuma sessão nova nasce."""
    c = _client()
    body = {
        "challenge": "Reduzir filas no caixa",
        "squad": "innovation-crew-v3",
        "hitl": True,
        "client_key": "innovation-crew-v3::Reduzir filas no caixa",
    }
    sid = c.post("/squad/sessions", json=body).json()["session_id"]
    _wait_status(c, sid, "awaiting")  # viva e estável (pausada no gate framing)

    r2 = c.post("/squad/sessions", json=body)
    assert r2.status_code == 200, r2.text
    assert r2.json()["session_id"] == sid
    assert r2.json()["reused"] is True

    before = len(c.get("/squad/sessions").json())
    r3 = c.post("/squad/sessions", json=body)
    assert r3.json()["session_id"] == sid
    assert len(c.get("/squad/sessions").json()) == before


def test_same_key_after_done_creates_new_session():
    """Sessão terminada não bloqueia a chave: repetir o pedido depois do done é
    intenção legítima de rodar de novo → sessão NOVA."""
    c = _client()
    body = {
        "challenge": "Reduzir o desperdício de alimentos",
        "squad": "innovation-crew-v3",
        "client_key": "innovation-crew-v3::Reduzir o desperdício de alimentos",
    }
    sid1 = c.post("/squad/sessions", json=body).json()["session_id"]
    _wait_status(c, sid1, "done")

    r2 = c.post("/squad/sessions", json=body)
    assert r2.json()["session_id"] != sid1
    assert "reused" not in r2.json()


def test_without_client_key_behavior_unchanged():
    """Sem a chave, o contrato antigo vale: cada POST cria sessão própria."""
    c = _client()
    body = {"challenge": "Reduzir filas no caixa", "squad": "innovation-crew-v3"}
    sid1 = c.post("/squad/sessions", json=body).json()["session_id"]
    sid2 = c.post("/squad/sessions", json=body).json()["session_id"]
    assert sid1 != sid2
    # Deixa os workers terminarem antes do teardown (o Windows não deleta o DB
    # com conexão aberta).
    _wait_status(c, sid1, "done")
    _wait_status(c, sid2, "done")


# ── SQTEN-09: a chave NÃO atravessa tenant ──────────────────────────────────

def test_mesma_chave_em_tenants_distintos_gera_sessoes_distintas(monkeypatch):
    """⚠ O caso que fecha o único vetor ATIVO desta feature.

    Todos os casos acima rodam no mesmo tenant, onde o reuso é o comportamento DESEJADO. Este
    roda em dois — e é o oposto: reusar aqui seria entregar a sessão de um cliente a outro.

    Por que é ativo: não depende de o atacante conhecer id nenhum. A chave é
    `"${squad}::${challenge}"`, montada no front (`squad-engine.ts:658`). Dois clientes que
    rodem o mesmo time com o mesmo texto de desafio — e desafio de mercado se repete, é para
    isso que o catálogo existe — chegam com a chave IDÊNTICA. Antes, o segundo recebia a
    sessão viva do primeiro, com o desafio e o entregável dentro.

    A identidade é trocada por `monkeypatch` na própria dependency, e não pela fixture do
    módulo: aqui são DUAS identidades no mesmo teste, e é a diferença entre elas que está
    sob medição.
    """
    import main
    import tenant

    tenant_atual = {"valor": "cliente-a"}
    # `setitem` (e não atribuição direta): restaura o override da fixture do módulo no
    # teardown, em vez de deixar este lambda de duas identidades valendo para o resto da
    # sessão de testes.
    monkeypatch.setitem(
        main.app.dependency_overrides,
        tenant.get_resolved_tenant_id,
        lambda: tenant_atual["valor"],
    )

    c = _client()
    # ⚠ `opportunity-committee`, e não `innovation-crew-v3` como os casos acima: o commit
    # 8064037f moveu 5 manifestos para `crew_data/squads-inprogress/`, e o ingestor não os
    # encontra — é o que deixa os outros casos deste arquivo vermelhos no baseline desta
    # branch. Um caso novo que nascesse vermelho por isso não provaria nada.
    body = {
        "challenge": "Monetizar o Open Finance",
        "squad": "opportunity-committee",
        "client_key": "opportunity-committee::Monetizar o Open Finance",
    }

    sid_de_a = c.post("/squad/sessions", json=body).json()["session_id"]

    tenant_atual["valor"] = "cliente-b"
    resposta_de_b = c.post("/squad/sessions", json=body).json()

    assert resposta_de_b["session_id"] != sid_de_a, (
        "B recebeu a sessão de A por colisão de client_key"
    )
    assert "reused" not in resposta_de_b

    # E cada um só vê a sua na biblioteca.
    assert [s["id"] for s in c.get("/squad/sessions").json()] == [
        resposta_de_b["session_id"]
    ]
    tenant_atual["valor"] = "cliente-a"
    assert [s["id"] for s in c.get("/squad/sessions").json()] == [sid_de_a]

    # Deixa os dois workers terminarem antes do teardown (Windows não derruba o schema
    # com conexão aberta).
    _wait_status(c, sid_de_a, "done")
    tenant_atual["valor"] = "cliente-b"
    _wait_status(c, resposta_de_b["session_id"], "done")

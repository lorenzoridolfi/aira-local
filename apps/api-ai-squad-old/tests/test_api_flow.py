"""
Teste de integração do fluxo assíncrono + SSE contra Postgres real (marcado `pg`),
usando o provider stub (offline, determinístico) — não chama o Ollama.

O banco é o descartável do `prepared_db` (schema recriado por Alembic a cada teste);
o `client` sobe o app COM lifespan (`with TestClient`) para o boot registrar o event
loop (a ponte `db.db_call` do worker/SSE precisa dele).
"""

import time

import pytest

import config
import db

pytestmark = pytest.mark.pg

# TestClients abertos no teste (lifespan entrado manualmente) — fechados no teardown.
_OPEN: list = []


@pytest.fixture(autouse=True)
def _env(corpus_ingerido, identidade_de_teste):
    """Cada teste roda com provider stub e o corpus INGERIDO (`corpus_ingerido` embute o
    `prepared_db`). O corpus virou pré-requisito quando o motor deixou de ler
    `crew_data/`: só com o schema vazio, `POST /sessions` responde 404 e o módulo inteiro
    vira `KeyError: session_id`.

    Fecha no fim os clients abertos por `_client()` (sai do lifespan → dispose do pool
    asyncpg).

    `identidade_de_teste` (opt-in, aqui embutida no autouse do MÓDULO): as rotas de sessão
    passaram a exigir identidade. As 46 chamadas deste arquivo não mudaram de URL nem de
    corpo — o que mudou é o chamador ter identidade, e é o fluxo (criação → fases → SSE →
    gate → retomada) que segue sendo o objeto do teste. O portão em si tem cobertura própria
    em `test_routes_sessions_tenant.py` e `test_create_contract.py`."""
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
    """TestClient com o lifespan ATIVO (`__enter__` dispara set_app_loop + reconcile).
    Sem o lifespan a ponte `db.db_call` do worker/SSE não teria APP_LOOP."""
    from fastapi.testclient import TestClient
    import main
    c = TestClient(main.app)
    c.__enter__()
    _OPEN.append(c)
    return c


def test_async_session_flow_and_sse():
    c = _client()

    # 1) cria sessão (assíncrona)
    r = c.post("/squad/sessions", json={"challenge": "Reduzir filas no caixa do supermercado"})
    assert r.status_code == 200, r.text
    sid = r.json()["session_id"]
    assert r.json()["status"] == "running"

    # 2) espera a thread terminar (stub é rápido)
    s = None
    for _ in range(100):
        s = c.get(f"/squad/sessions/{sid}").json()
        if s["status"] in ("done", "error"):
            break
        time.sleep(0.1)
    assert s is not None and s["status"] == "done", s

    # 3) artefatos persistidos: pipeline inteiro (>= 6 fases) + readout
    assert len(s["artifacts"]) >= 6
    assert s["readout"].strip()
    assert s["artifacts"][-1]["primitive"] == "synthesis"

    # 3b) entregável estruturado: o JSON da síntese sobrevive ao round-trip do
    # store e chega ao GET — é o que a UI consome pra montar o entregável nativo.
    assert s["readout_format"] == "html"
    assert s["deliverable"] is not None
    assert isinstance(s["deliverable"]["data"], dict)
    assert "meta" in s["deliverable"]["data"]

    # 4) SSE (sessão já concluída) replica as fases + evento de término (com data)
    body = c.get(f"/squad/sessions/{sid}/stream").text
    assert "event: phase" in body
    assert "event: ended" in body


def test_v3_quality_gate_verdict_in_api_payload():
    """O time Inovação v3 (innovation-crew-v3) roda fim-a-fim pelo HTTP e o veredito
    da verificação independente sobrevive ao round-trip do store, chegando ao GET em
    deliverable.data['verificacao'] — o contrato que a UI consome pra renderizar o selo."""
    c = _client()
    sid = c.post(
        "/squad/sessions",
        json={"challenge": "Reduzir o desperdício de alimentos", "squad": "innovation-crew-v3"},
    ).json()["session_id"]
    s = _wait_status(c, sid, "done")
    assert s["artifacts"][-1]["primitive"] == "synthesis"
    data = s["deliverable"]["data"]
    assert isinstance(data, dict) and "verificacao" in data, list(data.keys())
    verif = data["verificacao"]
    assert {"veredito", "dimensoes", "itens", "ok"} <= set(verif.keys())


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


def test_hitl_two_gates_flow():
    """create(hitl) → pausa no gate framing → approve → pausa no winner → approve → done."""
    c = _client()
    r = c.post(
        "/squad/sessions",
        json={"challenge": "Reduzir filas no caixa", "squad": "innovation-crew-v3", "hitl": True},
    )
    assert r.status_code == 200, r.text
    sid = r.json()["session_id"]

    s = _wait_status(c, sid, "awaiting")
    assert s["paused_gate"]["kind"] == "framing"
    assert s["paused_gate"]["phase_id"] == "1"

    a = c.post(f"/squad/sessions/{sid}/approve", json={"adjustment": "critérios validados"})
    assert a.status_code == 200, a.text

    s = _wait_status(c, sid, "awaiting")
    assert s["paused_gate"]["kind"] == "winner"

    b = c.post(f"/squad/sessions/{sid}/approve", json={"winner": "Conceito A"})
    assert b.status_code == 200, b.text

    s = _wait_status(c, sid, "done")
    assert s["artifacts"][-1]["primitive"] == "synthesis"


def test_patch_hitl_toggles_mode():
    """PATCH /sessions/{sid}/hitl grava o novo modo (o runner re-lê por fase);
    não reinicia thread nenhuma. Sessão desconhecida → 404."""
    import store

    c = _client()
    sid = c.post("/squad/sessions", json={"challenge": "x"}).json()["session_id"]

    r = c.patch(f"/squad/sessions/{sid}/hitl", json={"hitl": True})
    assert r.status_code == 200, r.text
    assert r.json() == {"session_id": sid, "hitl": True}
    assert db.db_call(store.get_hitl(sid)) is True

    r = c.patch(f"/squad/sessions/{sid}/hitl", json={"hitl": False})
    assert r.status_code == 200, r.text
    assert db.db_call(store.get_hitl(sid)) is False

    assert c.patch("/squad/sessions/nao-existe/hitl", json={"hitl": True}).status_code == 404
    # drena o worker (Windows segura o arquivo do DB se a thread ainda roda).
    # Corrida legítima: o worker pode pausar num gate na janela em que o hitl
    # esteve True — e sessão parada num gate não retoma ao virar auto (semântica
    # do PATCH). O dreno aprova qualquer gate pendente até o done.
    s = None
    for _ in range(150):
        s = c.get(f"/squad/sessions/{sid}").json()
        if s["status"] == "done":
            break
        if s["status"] == "awaiting":
            c.post(f"/squad/sessions/{sid}/approve", json={})
        time.sleep(0.1)
    else:
        raise AssertionError(f"sessão não drenou; último={s['status'] if s else '?'}")


def test_create_threads_run_mode_to_runner(monkeypatch):
    """O modo da sessão (hitl do store) chega ao runner como `interactive` — é o
    que seleciona a condução da fase de gate (roteiro interativo × variante auto)."""
    from engine.runner import CrewRunner

    seen: dict[str, object] = {}
    orig = CrewRunner.run

    def spy(self, **kw):
        seen[kw["session_id"]] = kw.get("interactive")
        return orig(self, **kw)

    monkeypatch.setattr(CrewRunner, "run", spy)
    c = _client()

    sid_auto = c.post("/squad/sessions", json={"challenge": "x"}).json()["session_id"]
    _wait_status(c, sid_auto, "done")
    assert seen[sid_auto] is False

    sid_manual = c.post(
        "/squad/sessions",
        json={"challenge": "x", "squad": "comite-de-crise-risco", "hitl": True},
    ).json()["session_id"]
    s = _wait_status(c, sid_manual, "awaiting")
    assert s["paused_gate"]["kind"] == "framing"
    assert seen[sid_manual] is True
    # drena até done (Windows segura o arquivo do DB se a thread ainda roda)
    c.patch(f"/squad/sessions/{sid_manual}/hitl", json={"hitl": False})
    c.post(f"/squad/sessions/{sid_manual}/approve", json={})
    _wait_status(c, sid_manual, "done")


def _gated_stub(monkeypatch):
    """Segura TODAS as chamadas do stub num Event: o teste faz o PATCH com o worker
    bloqueado na 1ª fase e só então libera — mata a corrida PATCH × pipeline."""
    import threading

    from llm.provider import StubProvider

    release = threading.Event()
    orig = StubProvider.complete

    def gated(self, system, user, **kw):
        assert release.wait(timeout=30), "stub preso: release nunca chegou"
        return orig(self, system, user, **kw)

    monkeypatch.setattr(StubProvider, "complete", gated)
    return release


def test_live_switch_auto_to_manual_pauses_next_gate(monkeypatch):
    """Sessão criada autônoma; PATCH hitl=True no meio da run → pausa no próximo
    gate elegível (framing), sem reiniciar thread."""
    release = _gated_stub(monkeypatch)
    c = _client()
    sid = c.post(
        "/squad/sessions", json={"challenge": "x", "squad": "innovation-crew-v3"}
    ).json()["session_id"]
    assert c.patch(f"/squad/sessions/{sid}/hitl", json={"hitl": True}).status_code == 200
    release.set()

    s = _wait_status(c, sid, "awaiting")
    assert s["paused_gate"]["kind"] == "framing"

    # Drena: volta pra auto e aprova — segue até o fim sem parar no winner.
    assert c.patch(f"/squad/sessions/{sid}/hitl", json={"hitl": False}).status_code == 200
    assert c.post(f"/squad/sessions/{sid}/approve", json={}).status_code == 200
    _wait_status(c, sid, "done")


def test_live_switch_manual_to_auto_runs_through(monkeypatch):
    """Sessão criada manual; PATCH hitl=False antes do 1º gate → não pausa nunca
    (a decisão é lida em runtime, não congelada na criação)."""
    release = _gated_stub(monkeypatch)
    c = _client()
    sid = c.post(
        "/squad/sessions",
        json={"challenge": "x", "squad": "innovation-crew-v3", "hitl": True},
    ).json()["session_id"]
    assert c.patch(f"/squad/sessions/{sid}/hitl", json={"hitl": False}).status_code == 200
    release.set()

    for _ in range(150):
        s = c.get(f"/squad/sessions/{sid}").json()
        assert s["status"] != "awaiting", "pausou num gate mesmo com hitl desligado"
        if s["status"] == "done":
            break
        if s["status"] == "error":
            raise AssertionError(f"sessão deu erro: {s.get('error')}")
        time.sleep(0.1)
    else:
        raise AssertionError("sessão não terminou a tempo")


def test_approve_requires_awaiting():
    """Sem hitl, a sessão roda autônoma até done; approve fora de awaiting → 409."""
    c = _client()
    sid = c.post(
        "/squad/sessions", json={"challenge": "x", "squad": "innovation-crew-v3"}
    ).json()["session_id"]
    _wait_status(c, sid, "done")
    assert c.post(f"/squad/sessions/{sid}/approve", json={}).status_code == 409


def test_approve_unknown_session_404():
    c = _client()
    assert c.post("/squad/sessions/nao-existe/approve", json={}).status_code == 404


def test_gate_event_published_to_stream():
    """O motor publica um evento 'gate' no broker (o mesmo que o SSE repassa).
    Assina ANTES da pausa e drena a fila — sem ler o stream HTTP, que fica aberto
    em keepalive no estado awaiting (incompatível com iter_lines)."""
    import queue as _queue

    from events import broker

    c = _client()
    sid = c.post(
        "/squad/sessions",
        json={"challenge": "x", "squad": "innovation-crew-v3", "hitl": True},
    ).json()["session_id"]
    q = broker.subscribe(sid)  # antes da pausa: a sessão ainda está nas 1ªs fases
    try:
        seen_gate = False
        import time as _t

        deadline = _t.time() + 90
        while _t.time() < deadline:
            try:
                ev = q.get(timeout=1.0)
            except _queue.Empty:
                continue
            if ev["type"] == "gate":
                seen_gate = True
                assert ev["data"]["kind"] == "framing"
                assert ev["data"]["phase_id"] == "1"
                break
        assert seen_gate, "evento 'gate' não foi publicado"
    finally:
        broker.unsubscribe(sid, q)
    # E o catch-up do GET expõe o mesmo gate (o que o SSE emite na reconexão).
    s = _wait_status(c, sid, "awaiting")
    assert s["paused_gate"]["kind"] == "framing"


def test_unknown_squad_404():
    c = _client()
    r = c.post("/squad/sessions", json={"challenge": "x", "squad": "nao-existe"})
    assert r.status_code == 404


def test_concurrency_gate_caps_at_limit():
    """Lógica do teto: o N-ésimo+1 acquire falha; release abre vaga de novo."""
    from routes.sessions import _ConcurrencyGate

    gate = _ConcurrencyGate(4)
    assert [gate.try_acquire() for _ in range(4)] == [True, True, True, True]
    assert gate.try_acquire() is False  # 5ª bloqueada
    gate.release()
    assert gate.try_acquire() is True  # vaga liberada reabre


def test_create_session_429_when_full():
    """Com o teto global esgotado, POST /sessions devolve 429 (não enfileira no servidor)."""
    import routes.sessions as S

    c = _client()
    acquired = [S._session_gate.try_acquire() for _ in range(config.MAX_CONCURRENT_SESSIONS)]
    try:
        assert all(acquired), "esperava o gate livre no início do teste"
        r = c.post("/squad/sessions", json={"challenge": "Reduzir filas"})
        assert r.status_code == 429, r.text
    finally:
        for got in acquired:
            if got:
                S._session_gate.release()


def test_chat_about_session():
    c = _client()
    sid = c.post("/squad/sessions", json={"challenge": "Reduzir filas no caixa"}).json()["session_id"]
    for _ in range(100):
        s = c.get(f"/squad/sessions/{sid}").json()
        if s["status"] in ("done", "error"):
            break
        time.sleep(0.1)
    resp = c.post(f"/squad/sessions/{sid}/chat", json={"question": "Qual o primeiro passo?"})
    assert resp.status_code == 200
    assert resp.json()["answer"].strip()
    hist = c.get(f"/squad/sessions/{sid}/chat").json()
    assert len(hist) == 2  # user + assistant


def test_sessions_list_shape():
    """Contrato que o frontend (CrewSessionSummary) consome no histórico."""
    c = _client()
    sid = c.post("/squad/sessions", json={"challenge": "Mapear jornada do cliente"}).json()["session_id"]
    # drena o worker (senão a thread segura o arquivo no teardown — Windows).
    for _ in range(100):
        if c.get(f"/squad/sessions/{sid}").json()["status"] in ("done", "error"):
            break
        time.sleep(0.1)
    lst = c.get("/squad/sessions").json()
    assert isinstance(lst, list) and len(lst) >= 1
    item = next(x for x in lst if x["id"] == sid)
    assert set(item.keys()) == {"id", "squad", "recipe", "challenge", "status", "created"}
    assert item["challenge"] == "Mapear jornada do cliente"


def test_rename_and_delete_session():
    """Edição (PATCH) e exclusão (DELETE) de sessão — usadas pelo card de atividade."""
    c = _client()
    sid = c.post("/squad/sessions", json={"challenge": "Desafio original"}).json()["session_id"]
    # drena o worker (Windows segura o arquivo do DB se a thread ainda roda)
    for _ in range(100):
        if c.get(f"/squad/sessions/{sid}").json()["status"] in ("done", "error"):
            break
        time.sleep(0.1)

    # PATCH renomeia o desafio
    r = c.patch(f"/squad/sessions/{sid}", json={"challenge": "Desafio renomeado"})
    assert r.status_code == 200, r.text
    assert c.get(f"/squad/sessions/{sid}").json()["challenge"] == "Desafio renomeado"

    # challenge vazio → 422 (não apaga o nome sem querer)
    assert c.patch(f"/squad/sessions/{sid}", json={"challenge": "   "}).status_code == 422

    # DELETE remove de fato; segunda tentativa devolve 404
    assert c.delete(f"/squad/sessions/{sid}").status_code == 200
    assert c.get(f"/squad/sessions/{sid}").status_code == 404
    assert c.delete(f"/squad/sessions/{sid}").status_code == 404


# (test_reconcile_interrupted_marks_orphans movido para tests/test_pg_store.py —
#  o reconcile é testado no nível do store, sem subir o app.)

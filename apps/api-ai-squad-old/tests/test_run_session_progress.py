"""O worker publica PROGRESSO e não publica mais TEXTO PICADO — PROG-02..05.

A dor que originou a feature: durante a fase, o cliente recebia um evento por fragmento
que o LLM emitia. Fora de ordem no spawn paralelo, sem markdown, e sem dizer quanto
falta. O texto inteiro e coerente só chegava no fim da fase — onde ele continua.

O que este arquivo fixa:
  · nenhum evento do stream carrega fragmento de texto (o tipo `token` saiu);
  · `on_token` CONTINUA sendo entregue ao motor. É contra-intuitivo e é o ponto mais
    fácil de "limpar" por engano: sem ele, `llm/provider.complete` cai no caminho
    NÃO-streaming e a chamada ao LLM muda de modo junto com uma mudança de UI;
  · o delta vira heartbeat throttled — evidência de que o modelo está gerando AGORA,
    coisa que um timer não provaria.
"""

from __future__ import annotations

import pytest

import session_live
from engine.models import Recipe, RecipePhase, RunBundle, SessionResult, Squad
from events import broker
from routes import sessions


@pytest.fixture(autouse=True)
def _limpa_registro():
    session_live.reset()
    yield
    session_live.reset()


@pytest.fixture(autouse=True)
def _sem_banco(monkeypatch):
    def _fake_db_call(coro):
        nome = getattr(getattr(coro, "cr_code", None), "co_name", "?")
        coro.close()
        if nome == "read":
            return RunBundle(
                squad=Squad(name="Time", recipe="receita"),
                recipe=Recipe(name="Receita", phases=[RecipePhase(id="1", name="Fase")]),
            )
        return None

    monkeypatch.setattr(sessions.db, "db_call", _fake_db_call)


@pytest.fixture
def eventos():
    """Assina o broker como o gerador SSE faria e devolve a lista de eventos."""
    fila = broker.subscribe("w1")
    recebidos: list[dict] = []

    def drenar():
        while not fila.empty():
            recebidos.append(fila.get())
        return recebidos

    yield drenar
    broker.unsubscribe("w1", fila)


PLANO = {"session_id": "w1", "total": 2, "phases": [
    {"phase_id": "1", "name": "Fase", "index": 1, "status": "pending"},
    {"phase_id": "__deliverable__", "name": "Entregável", "index": 2, "status": "pending"},
]}
ANDAMENTO = {"phase_id": "1", "name": "Fase", "index": 1, "total": 2,
             "status": "running", "elapsed_s": 0.0}


def _runner_falso(monkeypatch, *, roteiro=None):
    """Runner que exercita os callbacks recebidos, como o motor real faria."""
    visto: dict = {}

    class _Falso:
        def run(self, **kw):
            visto.update(kw)
            (roteiro or _roteiro_padrao)(kw)
            return SessionResult(session_id="w1", squad="S", recipe="R", challenge="c")

    monkeypatch.setattr(sessions, "CrewRunner", lambda *a, **k: _Falso())
    return visto


def _roteiro_padrao(kw):
    kw["on_plan"](PLANO)
    kw["on_progress"](ANDAMENTO)
    kw["on_token"]("1", "content", "fragmento de texto que NAO pode viajar")
    kw["on_progress"]({**ANDAMENTO, "status": "done", "elapsed_s": 1.2})


def _roda(sid="w1", *, registrar=True):
    """Roda o worker como produção roda: a ROTA registra a sessão viva antes da thread.
    `registrar=False` exercita o caminho em que esse registro não existe."""
    if registrar:
        session_live.start(sid, hitl=False)
    assert sessions._session_gate.try_acquire()
    sessions._run_session(sid, "innovation-crew-v3", "desafio qualquer")


# ── o que passa a sair ──────────────────────────────────────────────────────


def test_plan_e_progress_chegam_ao_stream(eventos, monkeypatch):
    _runner_falso(monkeypatch)
    _roda()
    tipos = [e["type"] for e in eventos()]

    assert tipos.count("plan") == 1
    assert tipos.count("progress") == 2      # running + done
    assert tipos[-1] == "ended"


def test_o_progresso_fica_no_registro_vivo_para_o_catch_up(eventos, monkeypatch):
    """Quem conecta o SSE no meio da sessão precisa do estado atual — e ele não está em
    tabela nenhuma (progresso é transitório por decisão)."""
    capturado: dict = {}

    def _roteiro(kw):
        kw["on_plan"](PLANO)
        kw["on_progress"](ANDAMENTO)
        capturado.update(session_live.snapshot("w1") or {})

    _runner_falso(monkeypatch, roteiro=_roteiro)
    _roda()

    assert capturado["plan"] == PLANO
    assert capturado["progress"] == ANDAMENTO


# ── o que para de sair ──────────────────────────────────────────────────────


def test_nenhum_evento_do_tipo_token(eventos, monkeypatch):
    _runner_falso(monkeypatch)
    _roda()
    assert not [e for e in eventos() if e["type"] == "token"]


def test_nenhum_fragmento_de_texto_viaja_no_stream(eventos, monkeypatch):
    """Mais forte que checar o tipo: o CONTEÚDO do delta não pode aparecer em campo
    nenhum de evento nenhum."""
    _runner_falso(monkeypatch)
    _roda()
    assert "fragmento de texto que NAO pode viajar" not in repr(eventos())


# ── o streaming interno sobrevive ───────────────────────────────────────────


def test_o_motor_continua_recebendo_on_token(eventos, monkeypatch):
    """PROG-04. Se `on_token` virar None, `provider.complete` deixa de abrir stream e a
    chamada ao LLM muda de modo — uma fase longa passa a segurar a conexão ociosa até a
    resposta inteira. O evento saiu do contrato; o streaming interno, não."""
    visto = _runner_falso(monkeypatch)
    _roda()
    assert visto["on_token"] is not None
    assert callable(visto["on_token"])


# ── heartbeat ───────────────────────────────────────────────────────────────


def test_delta_vira_heartbeat_quando_a_janela_abre(eventos, monkeypatch):
    """Com a janela zerada, cada delta republica a fase corrente marcada como gerando."""
    monkeypatch.setattr(sessions, "PROGRESS_HEARTBEAT_S", 0.0)
    _runner_falso(monkeypatch)
    _roda()

    batidas = [e for e in eventos()
               if e["type"] == "progress" and e["data"].get("activity") == "generating"]
    assert len(batidas) == 1
    assert batidas[0]["data"]["phase_id"] == "1"
    assert "delta" not in repr(batidas[0]), "heartbeat não carrega texto"


def test_heartbeat_e_throttled(eventos, monkeypatch):
    """Sem throttle isto seria o evento `token` de volta, com outro nome: um provider
    emite centenas de deltas por fase."""
    monkeypatch.setattr(sessions, "PROGRESS_HEARTBEAT_S", 3600.0)

    def _roteiro(kw):
        kw["on_plan"](PLANO)
        kw["on_progress"](ANDAMENTO)
        for i in range(50):
            kw["on_token"]("1", "content", f"delta {i}")

    _runner_falso(monkeypatch, roteiro=_roteiro)
    _roda()

    batidas = [e for e in eventos()
               if e["type"] == "progress" and e["data"].get("activity") == "generating"]
    assert len(batidas) <= 1, f"50 deltas viraram {len(batidas)} eventos"


def test_delta_antes_de_qualquer_progresso_nao_inventa_fase(eventos, monkeypatch):
    """Heartbeat é reforço do estado atual. Sem fase corrente, não há o que reforçar."""
    monkeypatch.setattr(sessions, "PROGRESS_HEARTBEAT_S", 0.0)

    def _roteiro(kw):
        kw["on_token"]("1", "content", "delta órfão")

    _runner_falso(monkeypatch, roteiro=_roteiro)
    _roda()

    assert not [e for e in eventos() if e["type"] == "progress"]


def test_sem_registro_vivo_nao_ha_heartbeat_nem_catch_up(eventos, monkeypatch):
    """Acoplamento explícito: quem cria o registro é a ROTA, antes de abrir a thread (é o
    que fecha a corrida com o `PATCH /hitl`). Se alguém remover esse `session_live.start`,
    o worker segue rodando e publicando fase — mas o progresso para de existir para quem
    conecta no meio. Este teste existe para que essa remoção apareça aqui, e não em
    produção como 'a barra não aparece às vezes'."""
    monkeypatch.setattr(sessions, "PROGRESS_HEARTBEAT_S", 0.0)
    _runner_falso(monkeypatch)
    _roda(registrar=False)

    assert session_live.snapshot("w1") is None
    assert not [e for e in eventos()
                if e["type"] == "progress" and e["data"].get("activity") == "generating"]
    # o que NÃO depende do registro continua saindo
    assert [e for e in eventos() if e["type"] == "plan"]

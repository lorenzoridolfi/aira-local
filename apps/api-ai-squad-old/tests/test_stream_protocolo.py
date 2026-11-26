"""Caracterização do protocolo SSE de `/sessions/{sid}/stream` — SQ2-03.

**Estes testes foram escritos ANTES do refactor da T2.2 e passam contra o código atual,
sem nenhuma alteração em `src/`.** Essa é a única propriedade que importa aqui: se um dia
for preciso mudar um destes para o refactor passar, o protocolo mudou — e o front lê esse
protocolo com `EventSource`.

Por que existem: `stream_session` tinha complexidade cognitiva **44** com **42,4%** de
cobertura da própria função (medido na T0.1 — pior que os 58,9% do arquivo). As linhas
descobertas eram justamente o laço ao vivo, o watchdog e o despacho por tipo. Refatorar
isso sem rede é escolher não saber se foi o refactor. Soma-se o chamado aberto de queda do
SSE após ~2 min, ainda sem diagnóstico.

O que se afirma aqui é o **texto** do frame (`event: …\\ndata: …`), não só o efeito.

⚠️ A fila é um dublê (`_FilaFake`): o gerador real faz `q.get(timeout=1.0)`, e depender
disso poria 1 s de relógio em cada teste de keepalive/watchdog. O dublê levanta `Empty` na
hora, que é o mesmo estado sem a espera.
"""

from __future__ import annotations

import json
from queue import Empty

import pytest

import session_live
from engine.models import Deliverable, PausedGate, PhaseArtifact, SessionResult
from routes import sessions


@pytest.fixture(autouse=True)
def _limpa_registro():
    session_live.reset()
    yield
    session_live.reset()


@pytest.fixture(autouse=True)
def _sem_ticket(monkeypatch):
    """A validação do ticket tem dono próprio (`test_stream_ticket.py`)."""
    monkeypatch.setattr(sessions.stream_ticket, "validar", lambda *a, **k: None)


class _FilaFake:
    """Fila do broker com roteiro definido pelo teste.

    Cada item é um evento (dict) ou a classe `Empty`, que o gerador trata como "nada
    chegou no timeout" — o gatilho do watchdog e do keepalive."""

    def __init__(self, roteiro):
        self._roteiro = list(roteiro)

    def get(self, timeout=None):
        if not self._roteiro:
            raise Empty
        item = self._roteiro.pop(0)
        if item is Empty:
            raise Empty
        return item


@pytest.fixture
def stream(monkeypatch):
    """Monta o cenário: sessões que o store devolve, em ordem, e o roteiro da fila.

    O gerador lê o store DUAS vezes em cenários de watchdog (uma no catch-up, outra
    quando a fila estoura o timeout), então `sessoes` é uma lista consumida por chamada;
    a última se repete."""
    estado = {"sessoes": [], "fila": _FilaFake([]), "unsubscribes": []}

    def _fake_db_call(coro):
        coro.close()
        seq = estado["sessoes"]
        return seq.pop(0) if len(seq) > 1 else (seq[0] if seq else None)

    monkeypatch.setattr(sessions.db, "db_call", _fake_db_call)
    monkeypatch.setattr(sessions.broker, "subscribe", lambda sid: estado["fila"])
    monkeypatch.setattr(
        sessions.broker, "unsubscribe",
        lambda sid, q: estado["unsubscribes"].append((sid, q)),
    )
    return estado


def _sessao(status="running", artifacts=(), *, gate=None, deliverable=None, readout=""):
    return SessionResult(
        session_id="s1", squad="Time", recipe="Receita", challenge="d",
        status=status, artifacts=list(artifacts), paused_gate=gate,
        deliverable=deliverable, readout=readout,
        readout_format="html" if deliverable is not None else "markdown",
    )


async def _frames(sid="s1", n=6):
    """Consome até `n` frames do gerador, sem depender do relógio."""
    resposta = sessions.stream_session(sid, ticket="qualquer")
    it = resposta.body_iterator
    out = []
    try:
        for _ in range(n):
            out.append(await anext(it))
    except StopAsyncIteration:
        pass
    finally:
        await it.aclose()
    return out


def _evento(frame: str) -> tuple[str, dict]:
    linhas = frame.strip().split("\n")
    return linhas[0].removeprefix("event: "), json.loads(linhas[1].removeprefix("data: "))


_ART = PhaseArtifact(phase_id="1", name="Enquadramento", primitive="frame-challenge", text="t")
_PLANO = {"session_id": "s1", "total": 2, "phases": []}
_ANDAMENTO = {"phase_id": "1", "name": "Enquadramento", "index": 1, "total": 2,
              "status": "running", "elapsed_s": 1.0}


# ── 1. o formato do frame ────────────────────────────────────────────────────

async def test_o_frame_tem_o_formato_que_o_eventsource_le(stream):
    """`event: <nome>\\ndata: <json>\\n\\n` — sem isto o EventSource não dispara o handler."""
    stream["sessoes"] = [_sessao(artifacts=[_ART])]
    frame = (await _frames(n=1))[0]
    assert frame.startswith("event: phase\ndata: {")
    assert frame.endswith("\n\n")
    # JSON sem escapar acentuação: o `ensure_ascii=False` é o que mantém "Enquadramento"
    # legível no wire — e o front não faz unescape.
    assert "Enquadramento" in frame


# ── 2. catch-up ──────────────────────────────────────────────────────────────

async def test_catchup_emite_plan_progress_e_fases_nessa_ordem(stream):
    stream["sessoes"] = [_sessao(artifacts=[_ART])]
    session_live.start("s1", hitl=False)
    session_live.set_plan("s1", _PLANO)
    session_live.set_progress("s1", _ANDAMENTO)

    nomes = [_evento(f)[0] for f in await _frames(n=3)]
    assert nomes == ["plan", "progress", "phase"]


async def test_sessao_inexistente_encerra_com_ended_de_erro(stream):
    stream["sessoes"] = [None]
    frames = await _frames(n=3)
    nome, dados = _evento(frames[0])
    assert (nome, dados["status"]) == ("ended", "error")
    assert dados["error"] == sessions.SESSAO_NAO_ENCONTRADA
    assert len(frames) == 1, "depois do ended de erro o stream termina"


# ── 3. encerramento por status terminal ──────────────────────────────────────

async def test_sessao_terminal_manda_ended_com_os_campos_do_deliverable(stream):
    """O `ended` carrega a meta de degradação — é o que a UI usa para não tratar
    entregável parcial como pleno."""
    d = Deliverable(html="<h1>x</h1>", degraded=True, panel_ok=14, panel_total=16,
                    data={"sintese": "ok"})
    stream["sessoes"] = [_sessao(status="done", deliverable=d, readout="<h1>x</h1>")]

    frames = await _frames(n=3)
    nome, dados = _evento(frames[-1])
    assert nome == "ended"
    assert dados["status"] == "done"
    assert dados["readout_format"] == "html"
    assert (dados["degraded"], dados["panel_ok"], dados["panel_total"]) == (True, 14, 16)
    assert dados["data"] == {"sintese": "ok"}
    assert len(frames) == 1, "o ended encerra o gerador"


async def test_sessao_terminal_sem_deliverable_nao_inventa_campos(stream):
    stream["sessoes"] = [_sessao(status="error", readout="")]
    _, dados = _evento((await _frames(n=2))[0])
    assert set(dados) == {"status", "readout", "error", "readout_format"}


# ── 4. gate pendente NÃO encerra o stream ────────────────────────────────────

async def test_gate_pendente_e_emitido_e_o_stream_segue_aberto(stream):
    """O caso que mais parece encerramento e não é: a aprovação relança a sessão e os
    próximos eventos chegam NESTE mesmo stream."""
    stream["sessoes"] = [_sessao(status="awaiting", gate=PausedGate(kind="framing", phase_id="1"))]
    stream["fila"] = _FilaFake([
        {"type": "phase", "data": {"phase_id": "2", "name": "Debate"}},
        {"type": "ended", "data": {"status": "done"}},
    ])

    nomes = [_evento(f)[0] for f in await _frames(n=5)]
    assert nomes == ["gate", "phase", "ended"], "o gate não pode terminar o gerador"


# ── 5. laço ao vivo: despacho por tipo e dedup ───────────────────────────────

async def test_cada_tipo_de_evento_vira_o_seu_frame(stream):
    stream["sessoes"] = [_sessao()]
    stream["fila"] = _FilaFake([
        {"type": "plan", "data": _PLANO},
        {"type": "progress", "data": _ANDAMENTO},
        {"type": "gate", "data": {"kind": "winner", "phase_id": "3"}},
        {"type": "phase", "data": {"phase_id": "9", "name": "Nova"}},
        {"type": "ended", "data": {"status": "done"}},
    ])
    nomes = [_evento(f)[0] for f in await _frames(n=8)]
    assert nomes == ["plan", "progress", "gate", "phase", "ended"]


async def test_fase_ja_enviada_no_catchup_nao_e_reemitida(stream):
    """Dedup por `phase_id`: quem reconecta não vê a mesma fase duas vezes."""
    stream["sessoes"] = [_sessao(artifacts=[_ART])]
    stream["fila"] = _FilaFake([
        {"type": "phase", "data": {"phase_id": "1", "name": "Enquadramento"}},  # repetida
        {"type": "phase", "data": {"phase_id": "2", "name": "Debate"}},
        {"type": "ended", "data": {"status": "done"}},
    ])
    eventos = [_evento(f) for f in await _frames(n=6)]
    ids = [d.get("phase_id") for n, d in eventos if n == "phase"]
    assert ids == ["1", "2"], "a fase 1 sai só uma vez, no catch-up"


# ── 6. watchdog e keepalive ──────────────────────────────────────────────────

async def test_watchdog_encerra_pelo_store_quando_o_ended_nao_chega_pela_fila(stream):
    """O worker pode morrer depois de persistir o status. Sem o watchdog, o cliente
    ficaria em keepalive para sempre."""
    stream["sessoes"] = [_sessao(status="running"), _sessao(status="done", readout="fim")]
    stream["fila"] = _FilaFake([Empty])

    frames = await _frames(n=3)
    nome, dados = _evento(frames[-1])
    assert nome == "ended"
    assert (dados["status"], dados["readout"]) == ("done", "fim")


async def test_watchdog_tambem_carrega_os_campos_do_deliverable(stream):
    """O payload de `ended` é montado em DOIS lugares — no encerramento por catch-up e
    aqui, no watchdog — e os dois têm de dizer a mesma coisa.

    ⚠️ Este é o teste que protege a extração planejada na T2.2 (`_ended_payload`): sem
    ele, unificar os dois e esquecer os campos de degradação no caminho do watchdog
    passaria verde, e a UI trataria entregável parcial como pleno."""
    d = Deliverable(html="<p>y</p>", degraded=True, panel_ok=3, panel_total=8, data={"a": 1})
    stream["sessoes"] = [_sessao(status="running"),
                         _sessao(status="done", deliverable=d, readout="<p>y</p>")]
    stream["fila"] = _FilaFake([Empty])

    _, dados = _evento((await _frames(n=3))[-1])
    assert (dados["degraded"], dados["panel_ok"], dados["panel_total"]) == (True, 3, 8)
    assert dados["data"] == {"a": 1}
    assert dados["readout_format"] == "html"


async def test_keepalive_quando_a_fila_cala_e_a_sessao_segue_viva(stream):
    """Comentário SSE (`: …`), não evento: mantém a conexão viva sem acionar handler
    nenhum no cliente."""
    stream["sessoes"] = [_sessao(status="running")]
    stream["fila"] = _FilaFake([Empty, {"type": "ended", "data": {"status": "done"}}])

    frames = await _frames(n=3)
    assert frames[0] == ": keepalive\n\n"
    assert _evento(frames[1])[0] == "ended"


# ── 7. a borda que nenhuma extração pode mover ───────────────────────────────

async def test_unsubscribe_acontece_no_finally(stream):
    """Assinatura devolvida ao broker mesmo quando o cliente abandona no meio — é o que
    impede a fila órfã acumulando eventos de uma sessão longa."""
    stream["sessoes"] = [_sessao(artifacts=[_ART])]
    stream["fila"] = _FilaFake([Empty])

    resposta = sessions.stream_session("s1", ticket="qualquer")
    it = resposta.body_iterator
    await anext(it)                       # consome só o primeiro frame
    await it.aclose()                     # cliente desiste

    assert stream["unsubscribes"] == [("s1", stream["fila"])]

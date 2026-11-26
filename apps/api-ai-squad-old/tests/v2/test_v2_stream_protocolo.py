"""Protocolo SSE da v2 — CA-5.

Afirma o **texto** do frame (`event: …\\ndata: …`), não só o efeito: o que sai daqui é lido
por um `EventSource`, e o contrato é a string.

⚠ POR QUE ESTE ARQUIVO É O MAIS IMPORTANTE DA SUÍTE DA V2: com o broker compartilhado e o
mesmo protocolo, o gerador da v2 nasce ~90% equivalente ao da v1. O que a versão compra é
liberdade de divergir (ligar o `token`, relaiar `gate` quando houver `approve` da v2); o
que ela custa é DERIVA SILENCIOSA — dois geradores que deveriam concordar, e ninguém nota
quando param. Este arquivo e `tests/test_stream_protocolo.py` (v1) são o par que denuncia.

A fila é um dublê: o gerador real faz `q.get(timeout=1.0)` e depender disso poria 1 s de
relógio em cada teste de keepalive/watchdog.

⚠ NOME COM PREFIXO `v2_`: `tests/` não tem `__init__.py`, então o pytest importa cada
arquivo pelo BASENAME. Um `tests/v2/test_stream_ticket.py` colidiria com o
`tests/test_stream_ticket.py` da v1, e o erro seria de COLETA — a suíte inteira aborta,
sem rodar nada, com uma mensagem que não cita nenhum dos dois arquivos.
"""


from __future__ import annotations

import json
from queue import Empty

import pytest

import session_live
from engine.models import Deliverable, PhaseArtifact, SessionResult
from v2.routes import sessions as v2s


@pytest.fixture(autouse=True)
def _limpa_registro():
    session_live.reset()
    yield
    session_live.reset()


@pytest.fixture(autouse=True)
def _sem_ticket(monkeypatch):
    """A validação do ticket tem dono próprio (`test_stream_ticket.py`)."""
    monkeypatch.setattr(v2s.stream_ticket, "validar", lambda *a, **k: None)


class _FilaFake:
    """Fila do broker com roteiro definido pelo teste. `Empty` = 'nada chegou no timeout',
    o gatilho do keepalive e do watchdog."""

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
    estado = {"sessoes": [], "fila": _FilaFake([]), "unsubscribes": []}

    def _fake_db_call(coro):
        coro.close()
        seq = estado["sessoes"]
        return seq.pop(0) if len(seq) > 1 else (seq[0] if seq else None)

    monkeypatch.setattr(v2s.db, "db_call", _fake_db_call)
    monkeypatch.setattr(v2s.broker, "subscribe", lambda sid: estado["fila"])
    monkeypatch.setattr(
        v2s.broker, "unsubscribe", lambda sid, q: estado["unsubscribes"].append((sid, q))
    )
    return estado


def _sessao(status="running", artifacts=(), deliverable=None, readout=""):
    return SessionResult(
        session_id="s1", squad="Time", recipe="Receita", challenge="d",
        status=status, artifacts=list(artifacts), deliverable=deliverable,
        readout=readout, readout_format="html" if deliverable is not None else "markdown",
    )


async def _frames(sid="s1", n=6):
    resposta = v2s.stream_session_v2(sid, ticket="qualquer")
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
_ANDAMENTO = {"phase_id": "1", "name": "Enquadramento", "index": 1, "total": 2, "status": "running"}


async def test_sessao_inexistente_encerra_com_erro(stream):
    stream["sessoes"] = [None]
    frames = await _frames()
    assert frames[0] == (
        'event: ended\ndata: {"status": "error", "error": "sessão não encontrada"}\n\n'
    )


async def test_catchup_manda_plano_progresso_e_fases_nessa_ordem(stream):
    """A ordem é contrato: o cliente precisa do ROTEIRO para ter onde encaixar o texto que
    vem depois. Inverter faria a fase chegar antes da linha do checklist que a representa."""
    session_live.start("s1", hitl=False)
    session_live.set_plan("s1", _PLANO)
    session_live.set_progress("s1", _ANDAMENTO)
    stream["sessoes"] = [_sessao(artifacts=[_ART])]

    tipos = [_evento(f)[0] for f in await _frames() if f.startswith("event:")]
    assert tipos[:3] == ["plan", "progress", "phase"]


async def test_sessao_encerrada_manda_ended_com_a_degradacao(stream):
    """Os campos de degradação são o que impede a UI de tratar entregável parcial como
    pleno."""
    d = Deliverable(html="<p>x</p>", degraded=True, panel_ok=3, panel_total=5, data={"a": 1})
    stream["sessoes"] = [_sessao(status="done", deliverable=d, readout="<p>x</p>")]

    nome, dados = _evento((await _frames())[0])
    assert nome == "ended"
    assert dados["status"] == "done" and dados["readout_format"] == "html"
    assert (dados["degraded"], dados["panel_ok"], dados["panel_total"]) == (True, 3, 5)


async def test_fase_ja_enviada_no_catchup_nao_sai_de_novo_pela_fila(stream):
    """O `sent` é o que impede a fase de aparecer duas vezes quando ela chega pelos dois
    caminhos — no F5 de uma sessão em andamento, isso é o caso normal, não o raro."""
    stream["sessoes"] = [_sessao(artifacts=[_ART])]
    stream["fila"] = _FilaFake([
        {"type": "phase", "data": _ART.model_dump()},
        {"type": "ended", "data": {"status": "done"}},
    ])
    tipos = [_evento(f)[0] for f in await _frames() if f.startswith("event:")]
    assert tipos.count("phase") == 1


async def test_keepalive_quando_a_fila_silencia(stream):
    stream["sessoes"] = [_sessao()]
    stream["fila"] = _FilaFake([Empty])
    frames = await _frames(n=2)
    assert ": keepalive\n\n" in frames


async def test_watchdog_encerra_pelo_store_quando_o_ended_nao_chega(stream):
    """Se o worker morreu logo após persistir o status, o `ended` nunca entra na fila. Sem
    watchdog o cliente ficaria em keepalive para sempre."""
    stream["sessoes"] = [_sessao(), _sessao(status="error")]
    stream["fila"] = _FilaFake([Empty])

    nome, dados = _evento([f for f in await _frames() if f.startswith("event:")][0])
    assert nome == "ended" and dados["status"] == "error"


async def test_tipo_desconhecido_e_ignorado_em_silencio(stream):
    """Repassar às cegas transformaria qualquer publicação interna em evento do contrato."""
    stream["sessoes"] = [_sessao()]
    stream["fila"] = _FilaFake([
        {"type": "diagnostico-interno", "data": {"segredo": 1}},
        {"type": "ended", "data": {"status": "done"}},
    ])
    frames = await _frames()
    assert not any("diagnostico-interno" in f or "segredo" in f for f in frames)


async def test_o_branch_de_token_existe_mas_ninguem_o_alimenta(stream):
    """`token` está na lista de tipos ao vivo — é o gancho que justifica a v2 ter stream
    próprio. Hoje NÃO tem produtor (o worker passa `on_token=None`): ligá-lo é uma linha
    lá mais o handler no cliente, sem tocar no gerador da v1, que serve produção."""
    assert "token" in v2s._TIPOS_AO_VIVO

    stream["sessoes"] = [_sessao()]
    stream["fila"] = _FilaFake([
        {"type": "token", "data": {"phase_id": "1", "kind": "content", "delta": "oi"}},
        {"type": "ended", "data": {"status": "done"}},
    ])
    tipos = [_evento(f)[0] for f in await _frames() if f.startswith("event:")]
    assert tipos[0] == "token"


async def test_o_unsubscribe_acontece_sempre(stream):
    """A fila fica no broker até alguém removê-la. Sem o `finally`, cada cliente que
    desconecta deixa uma fila órfã recebendo `put` de toda fase da sessão."""
    stream["sessoes"] = [_sessao(status="done")]
    await _frames()
    assert stream["unsubscribes"] and stream["unsubscribes"][0][0] == "s1"

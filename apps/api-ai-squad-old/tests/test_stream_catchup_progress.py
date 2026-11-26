"""Catch-up do progresso no stream — PROG-07.

Quem abre o SSE no meio de uma sessão (F5, deep-link, token rotacionado) já recebia as
fases persistidas. O progresso não está em tabela nenhuma — é transitório por decisão —,
então sem catch-up a UI ficava sem roteiro e sem fase corrente até a próxima transição,
que numa fase longa demora minutos.

O gerador é síncrono e fica bloqueado na fila depois do catch-up; por isso o teste
consome só os primeiros frames, em vez de subir um cliente HTTP que nunca terminaria.
"""

from __future__ import annotations

import json

import pytest

import session_live
from engine.models import PhaseArtifact, SessionResult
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


def _sessao(status="running", artifacts=()):
    return SessionResult(
        session_id="s1", squad="Time", recipe="Receita", challenge="d",
        status=status, artifacts=list(artifacts),
    )


@pytest.fixture
def store_falso(monkeypatch):
    """`db_call(store.get_session(...))` do gerador devolve a sessão preparada."""
    estado = {"sessao": _sessao()}

    def _fake_db_call(coro):
        coro.close()
        return estado["sessao"]

    monkeypatch.setattr(sessions.db, "db_call", _fake_db_call)
    return estado


PLANO = {"session_id": "s1", "total": 3, "phases": [
    {"phase_id": "1", "name": "Enquadramento", "index": 1, "status": "done"},
    {"phase_id": "2", "name": "Debate", "index": 2, "status": "running"},
    {"phase_id": "__deliverable__", "name": "Entregável", "index": 3, "status": "pending"},
]}
ANDAMENTO = {"phase_id": "2", "name": "Debate", "index": 2, "total": 3,
             "status": "running", "elapsed_s": 42.0}


async def _primeiros(sid="s1", n=3):
    """Os n primeiros frames SSE, sem entrar no laço bloqueante da fila.

    O gerador da rota é SÍNCRONO de propósito (usa `queue.Queue.get` bloqueante); o
    Starlette o embrulha num async iterator e o roda no threadpool — por isso o consumo
    aqui é assíncrono, mesmo o código sob teste não sendo."""
    resposta = sessions.stream_session(sid, ticket="qualquer")
    it = resposta.body_iterator
    frames = []
    try:
        for _ in range(n):
            frames.append(await anext(it))
    except StopAsyncIteration:
        pass
    finally:
        await it.aclose()
    return frames


def _evento(frame: str) -> tuple[str, dict]:
    linhas = frame.strip().split("\n")
    nome = linhas[0].removeprefix("event: ")
    dados = json.loads(linhas[1].removeprefix("data: "))
    return nome, dados


async def test_quem_conecta_no_meio_recebe_roteiro_e_fase_corrente(store_falso):
    session_live.start("s1", hitl=False)
    session_live.set_plan("s1", PLANO)
    session_live.set_progress("s1", ANDAMENTO)

    frames = await _primeiros(n=2)
    nomes = [_evento(f)[0] for f in frames]
    assert nomes == ["plan", "progress"]

    _, plano = _evento(frames[0])
    _, andamento = _evento(frames[1])
    assert plano == PLANO
    assert andamento == ANDAMENTO
    assert andamento["index"] == 2 and andamento["total"] == 3


async def test_o_roteiro_vem_antes_das_fases_ja_persistidas(store_falso):
    """Ordem importa: o checklist precisa existir antes de receber o texto que preenche
    os itens dele."""
    store_falso["sessao"] = _sessao(artifacts=[
        PhaseArtifact(phase_id="1", name="Enquadramento", primitive="frame-challenge", text="t")
    ])
    session_live.start("s1", hitl=False)
    session_live.set_plan("s1", PLANO)
    session_live.set_progress("s1", ANDAMENTO)

    nomes = [_evento(f)[0] for f in await _primeiros(n=3)]
    assert nomes == ["plan", "progress", "phase"]


async def test_sessao_viva_sem_progresso_ainda_nao_emite_nada_a_mais(store_falso):
    """Sessão criada há um instante: o worker ainda não anunciou o roteiro."""
    session_live.start("s1", hitl=False)
    store_falso["sessao"] = _sessao(artifacts=[
        PhaseArtifact(phase_id="1", name="Enquadramento", primitive="frame-challenge", text="t")
    ])

    nomes = [_evento(f)[0] for f in await _primeiros(n=1)]
    assert nomes == ["phase"], "sem plano no registro, o catch-up segue como era"


async def test_sessao_encerrada_nao_tem_registro_vivo_e_vai_direto_ao_ended(store_falso):
    """O worker apaga o registro no `finally`. Aqui o caminho é o de sempre: fases
    persistidas + ended, sem progresso nenhum."""
    store_falso["sessao"] = _sessao(status="done", artifacts=[
        PhaseArtifact(phase_id="1", name="Enquadramento", primitive="frame-challenge", text="t")
    ])
    assert session_live.snapshot("s1") is None

    nomes = [_evento(f)[0] for f in await _primeiros(n=2)]
    assert nomes == ["phase", "ended"]

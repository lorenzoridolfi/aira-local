"""`_run_session` emite o histórico nos QUATRO desfechos (RT-2).

É o requisito mais fácil de quebrar sem ninguém notar: basta um `return` novo antes do
`finally`, ou o `finally` mudar de lugar, e a sessão passa a terminar muda. O caminho da
pausa em gate é o mais frágil — ele retorna cedo, no meio da função.

Sem Postgres: a ponte `db.db_call` e o `CrewRunner` são substituídos. O que se verifica é
o CONTRATO do worker (emitiu? com que outcome?), não o motor.
"""

from __future__ import annotations

import json
import logging

import pytest

from engine.models import Deliverable, PausedGate, Recipe, RunBundle, SessionResult, Squad
from routes import sessions

# Retorno por nome da corrotina do store — o `db.db_call` real marshala para o loop do
# app, que não existe aqui.
_RETORNOS: dict[str, object] = {"get_hitl": False, "get_adjustments": {}, "get_session": None}


@pytest.fixture(autouse=True)
def _sem_banco(monkeypatch):
    def _fake_db_call(coro):
        nome = getattr(getattr(coro, "cr_code", None), "co_name", "")
        coro.close()  # a corrotina nunca roda: evita o warning de "never awaited"
        return _RETORNOS.get(nome)

    monkeypatch.setattr(sessions.db, "db_call", _fake_db_call)

    # O prefetch do corpus é outra travessia (feita DENTRO do loader) e devolve um
    # objeto, não um retorno por nome de corrotina. Aqui ele é substituído inteiro: este
    # arquivo verifica o CONTRATO do worker (emitiu histórico? com que outcome?), não o
    # carregamento do corpus — quem cobre isso é `tests/test_run_bundle.py`.
    monkeypatch.setattr(
        sessions.loader, "load_run_bundle",
        lambda slug, *, sid, resume: RunBundle(
            squad=Squad(name="Time", recipe="receita"),
            recipe=Recipe(name="Receita"),
        ),
    )


@pytest.fixture
def cap(caplog):
    caplog.set_level(logging.INFO, logger="crew.trace")
    return caplog


def _emitido(cap) -> dict:
    linhas = [r.getMessage() for r in cap.records if r.name == "crew.trace"]
    assert len(linhas) == 1, f"esperado 1 histórico, veio {len(linhas)}"
    return json.loads(linhas[0])


def _runner_falso(monkeypatch, resultado=None, erro=None):
    """Substitui o CrewRunner e devolve o dict de kwargs que o worker passou ao run()."""
    visto: dict = {}

    class _Falso:
        def run(self, **kw):
            visto.update(kw)
            if erro is not None:
                raise erro
            return resultado

    monkeypatch.setattr(sessions, "CrewRunner", lambda *a, **k: _Falso())
    return visto


def _roda(sid="w1", resume=False):
    """Roda o worker segurando uma vaga do gate — o `finally` dele sempre libera uma, e
    o BoundedSemaphore levanta se devolver mais do que tirou."""
    assert sessions._session_gate.try_acquire()
    sessions._run_session(sid, "innovation-crew-v3", "desafio qualquer", resume=resume)


def _resultado(status="running", **kw) -> SessionResult:
    return SessionResult(
        session_id="w1", squad="S", recipe="R", challenge="c", status=status, **kw
    )


# ── os quatro desfechos ──────────────────────────────────────────────────────

def test_done_emits_trace_with_deliverable_panel(cap, monkeypatch):
    _runner_falso(monkeypatch, resultado=_resultado(
        deliverable=Deliverable(html="<p/>", degraded=True, panel_ok=14, panel_total=16),
    ))
    _roda()
    p = _emitido(cap)

    assert p["outcome"] == "done"
    assert p["degraded"] is True and p["panel_ok"] == 14 and p["panel_total"] == 16
    assert p["models_effective"]["geral"]          # auditoria do modelo que rodou


def test_paused_at_gate_emits_trace_despite_early_return(cap, monkeypatch):
    """O caminho da pausa retorna no meio da função. Se ele escapar do `finally`, uma
    sessão parada em gate some do histórico."""
    _runner_falso(monkeypatch, resultado=_resultado(
        status="paused", paused_gate=PausedGate(kind="framing", phase_id="1"),
    ))
    _roda()
    assert _emitido(cap)["outcome"] == "paused"


def test_error_emits_trace_with_message(cap, monkeypatch):
    _runner_falso(monkeypatch, erro=RuntimeError("provider fora do ar"))
    _roda()
    p = _emitido(cap)

    assert p["outcome"] == "error"
    assert "provider fora do ar" in p["error"]


def test_resume_segment_is_marked(cap, monkeypatch):
    """Retomada roda numa thread nova e produz o SEU registro, com resume=true — é o que
    permite juntar os segmentos de uma sessão com gate."""
    _runner_falso(monkeypatch, resultado=_resultado())
    _roda(resume=True)
    p = _emitido(cap)

    assert p["resume"] is True
    assert p["session_id"] == "w1"


# ── contrato com o motor ─────────────────────────────────────────────────────

def test_trace_is_handed_to_the_runner(cap, monkeypatch):
    visto = _runner_falso(monkeypatch, resultado=_resultado())
    _roda()
    assert visto["trace"] is not None                     # o motor recebe o coletor
    assert visto["session_id"] == "w1"


def test_broken_trace_does_not_break_the_session(cap, monkeypatch):
    """Blindagem final: coletor quebrado não pode derrubar o worker nem segurar a vaga."""
    _runner_falso(monkeypatch, resultado=_resultado())

    class _TraceQuebrado(sessions.run_trace.RunTrace):
        def finish(self, *a, **kw):
            raise RuntimeError("coletor pifou")

    monkeypatch.setattr(sessions.run_trace, "RunTrace", _TraceQuebrado)
    _roda()                                               # não levanta
    # e a vaga foi devolvida: um novo acquire tem de funcionar
    assert sessions._session_gate.try_acquire()
    sessions._session_gate.release()

"""Coletor de histórico de execução (`src/run_trace.py`) — sem rede, sem banco.

O que estes testes protegem:
  · a agregação por fase e o `parallel_ratio` (a métrica que dá sentido ao módulo);
  · o encerramento da thread coletora em todo caminho (nada de thread vazada por sessão);
  · a blindagem: coletor quebrado não pode derrubar quem o usa.
"""

from __future__ import annotations

import json
import logging
import time

import pytest

from run_trace import PHASE_DELIVERABLE, RunTrace


def _emitted(caplog) -> dict:
    linhas = [r.getMessage() for r in caplog.records if r.name == "crew.trace"]
    assert len(linhas) == 1, f"esperado 1 registro, veio {len(linhas)}"
    return json.loads(linhas[0])


@pytest.fixture
def cap(caplog):
    caplog.set_level(logging.INFO, logger="crew.trace")
    return caplog


def _trace(**kw) -> RunTrace:
    return RunTrace(session_id=kw.pop("sid", "s1"), squad_slug="squad-x", recipe="rec-y", **kw)


# ── envelope e desfechos ─────────────────────────────────────────────────────

def test_emits_one_line_with_envelope(cap):
    t = _trace()
    t.finish("done", degraded=False, panel_ok=5, panel_total=5,
             models_effective={"geral": "stub:stub"})
    p = _emitted(cap)

    assert p["evt"] == "run_trace"
    assert p["session_id"] == "s1" and p["squad_slug"] == "squad-x"
    assert p["outcome"] == "done" and p["panel_ok"] == 5
    assert p["models_effective"] == {"geral": "stub:stub"}
    assert p["config"]["max_workers"] >= 1          # snapshot da config vigente
    assert "wall_ms" in p and "started_at" in p and "ended_at" in p


def test_finish_is_idempotent(cap):
    t = _trace()
    t.finish("done")
    t.finish("error")
    _emitted(cap)                                    # exatamente 1 registro


def test_error_outcome_carries_truncated_message(cap):
    t = _trace()
    t.finish("error", error="x" * 900)
    p = _emitted(cap)
    assert p["outcome"] == "error" and len(p["error"]) == 300


# ── chamadas e fases ─────────────────────────────────────────────────────────

def test_call_and_phase_are_correlated_by_phase_id(cap):
    t = _trace()
    with t.phase("1", name="Divergência", primitive="parallel-diverge"):
        for nome in ("Ana", "Bruno"):
            with t.call("spawn", phase_id="1", phase_name="Divergência",
                        agent_name=nome, role="expert", provider="stub", model="stub") as rec:
                rec.prompt_chars = 100
                rec.response_chars = 200
    t.finish("done")
    p = _emitted(cap)

    assert len(p["calls"]) == 2
    assert [c["agent_name"] for c in p["calls"]] == ["Ana", "Bruno"]
    assert [c["seq"] for c in p["calls"]] == [1, 2]
    fase = p["phases"][0]
    assert fase["phase_id"] == "1" and fase["n_calls"] == 2
    assert fase["n_calls_failed"] == 0
    assert p["totals"]["n_calls"] == 2


def test_parallel_ratio_reflects_sum_over_wall(cap):
    """Duas chamadas de ~40ms dentro de uma fase de ~40ms de parede (concorrentes) dão
    ratio ~2; em fila dariam ~1. É esta razão que prova o paralelismo."""
    import threading

    t = _trace()
    with t.phase("1", name="F"):
        def uma():
            with t.call("spawn", phase_id="1"):
                time.sleep(0.04)

        threads = [threading.Thread(target=uma) for _ in range(2)]
        for th in threads:
            th.start()
        for th in threads:
            th.join()
    t.finish("done")

    fase = _emitted(cap)["phases"][0]
    assert fase["parallel_ratio"] is not None
    assert fase["parallel_ratio"] > 1.5


def test_failed_call_is_marked_without_raising(cap):
    t = _trace()
    with t.phase("1"):
        with t.call("spawn", phase_id="1") as rec:
            rec.fail(RuntimeError("provider fora do ar"))   # fail-soft do call site
    t.finish("done")
    p = _emitted(cap)

    c = p["calls"][0]
    assert c["ok"] is False and "provider fora do ar" in c["error"]
    assert p["totals"]["n_calls_failed"] == 1
    assert p["phases"][0]["n_calls_failed"] == 1


def test_exception_escaping_the_call_is_recorded_and_reraised(cap):
    t = _trace()
    with pytest.raises(ValueError):
        with t.call("orchestrator", phase_id="9"):
            raise ValueError("estourou")
    t.finish("error")
    p = _emitted(cap)
    assert p["calls"][0]["ok"] is False and "estourou" in p["calls"][0]["error"]


def test_skipped_phase_is_registered(cap):
    t = _trace(resume=True, resumed_from_phases=2)
    t.skipped_phase("0", "Enquadramento")
    t.finish("done")
    p = _emitted(cap)

    assert p["resume"] is True and p["resumed_from_phases"] == 2
    assert p["phases"][0]["skipped"] is True
    assert p["phases"][0]["n_calls"] == 0


def test_deliverable_phase_gets_its_own_ratio(cap):
    t = _trace()
    with t.phase(PHASE_DELIVERABLE, name="Entregável", primitive="deliverable"):
        for _ in range(3):
            with t.call("synth-fragment", phase_id=PHASE_DELIVERABLE):
                pass
    t.finish("done")
    fase = _emitted(cap)["phases"][0]
    assert fase["phase_id"] == PHASE_DELIVERABLE and fase["n_calls"] == 3


# ── tokens ───────────────────────────────────────────────────────────────────

def test_tokens_are_summed_and_absence_stays_none(cap):
    t = _trace()
    with t.call("spawn", phase_id="1") as rec:
        rec.on_usage({"prompt_tokens": 10, "completion_tokens": 4})
    with t.call("spawn", phase_id="1") as rec:
        rec.on_usage({"prompt_tokens": None, "completion_tokens": None})
    t.finish("done")
    tot = _emitted(cap)["totals"]

    assert tot["prompt_tokens"] == 10 and tot["completion_tokens"] == 4


def test_totals_tokens_none_when_nobody_counted(cap):
    """Ninguém contou ≠ gastou zero. A soma tem de dizer 'não medido'."""
    t = _trace()
    with t.call("spawn", phase_id="1") as rec:
        rec.on_usage({"prompt_tokens": None, "completion_tokens": None})
    t.finish("done")
    assert _emitted(cap)["totals"]["prompt_tokens"] is None


# ── guardas ──────────────────────────────────────────────────────────────────

def test_oversized_payload_drops_calls_but_keeps_phases(cap, monkeypatch):
    import run_trace as trace_mod

    monkeypatch.setattr(trace_mod, "_MAX_PAYLOAD_BYTES", 500)
    t = _trace()
    with t.phase("1", name="F"):
        for _ in range(50):
            with t.call("spawn", phase_id="1", agent_name="nome bem longo " * 5):
                pass
    t.finish("done")
    p = _emitted(cap)

    assert p.get("truncated") is True
    assert "calls" not in p
    assert p["phases"][0]["n_calls"] == 50           # o agregado sobrevive
    assert p["totals"]["n_calls"] == 50


def test_collector_thread_terminates(cap):
    t = _trace()
    with t.call("orchestrator", phase_id="0"):
        pass
    t.finish("done")
    assert not t._thread.is_alive()                  # nenhuma thread vazada por sessão


def test_put_failure_does_not_break_the_caller(cap, monkeypatch):
    t = _trace()

    class _FilaMorta:
        def put_nowait(self, _item):
            raise RuntimeError("fila morta")

        def put(self, _item):
            raise RuntimeError("fila morta")

    monkeypatch.setattr(t, "_q", _FilaMorta())
    with t.call("spawn", phase_id="1") as rec:       # não pode levantar
        rec.prompt_chars = 1
    t.finish("done")                                  # nem aqui

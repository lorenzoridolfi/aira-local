"""`parallel_ratio` — a métrica que dá sentido ao histórico.

Se ela não distinguir uma fase serializada de uma paralela, o histórico não serve para
decidir nada sobre `CREW_MAX_WORKERS` e a feature inteira é decoração.

O método: provider que dorme um tempo fixo por chamada, a MESMA sessão rodada com
`max_workers=1` e com `max_workers=4`, e a razão (soma das durações ÷ parede) da fase de
4 lentes comparada nos dois casos.
"""

from __future__ import annotations

import json
import logging
import time

import pytest

from corpus_files import run_bundle_from_files
from engine.runner import CrewRunner
from llm.provider import StubProvider
from run_trace import RunTrace


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO para este módulo: ele testa o MOTOR, não a origem do corpus.
    O caminho real (tabelas `crew_*`) é coberto por `test_pg_store_corpus.py`."""


SQUAD = "simulacao-de-impactos"   # 6 painelistas; a fase 1 (parallel-inquiry) spawna os 6
LATENCIA = 0.05


class _ProviderLento(StubProvider):
    def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
                 on_usage=None):
        time.sleep(LATENCIA)
        return super().complete(system, user, temperature=temperature,
                                max_tokens=max_tokens, on_delta=on_delta, on_usage=on_usage)


def _roda(caplog, workers: int) -> dict:
    caplog.clear()
    trace = RunTrace(session_id=f"pr-{workers}", squad_slug=SQUAD)
    CrewRunner(provider=_ProviderLento(), synth_provider=_ProviderLento(),
               max_workers=workers).run(
        bundle=run_bundle_from_files(SQUAD),
        challenge="Vazamento de dados em fornecedor crítico",
        session_id=f"pr-{workers}", trace=trace,
    )
    trace.finish("done")
    linha = next(r.getMessage() for r in caplog.records if r.name == "crew.trace")
    return json.loads(linha)


def _fase_de_spawn(payload: dict) -> dict:
    """A fase de LENTES — a única cujo paralelismo depende de `max_workers`.

    Não vale pegar "a fase com mais chamadas": essa é a `__deliverable__`, cujo fan-out
    de fragmentos usa um pool próprio de 4 fixo (`build_deliverable`) e por isso tem
    ratio alto mesmo com `CREW_MAX_WORKERS=1`. Confundir as duas faria o teste passar
    medindo a coisa errada."""
    spawns = [f for f in payload["phases"] if f["primitive"] == "parallel-inquiry"]
    assert spawns, "receita de teste não tem fase de spawn"
    return max(spawns, key=lambda f: f["n_calls"])


def test_deliverable_fanout_is_independent_of_max_workers(cap):
    """Contraponto explícito: a cauda já roda 4-wide com workers=1. Documenta por que o
    helper acima não pode escolher a fase pelo número de chamadas."""
    fase = next(
        f for f in _roda(cap, workers=1)["phases"] if f["phase_id"] == "__deliverable__"
    )
    assert fase["parallel_ratio"] > 1.5


@pytest.fixture
def cap(caplog):
    caplog.set_level(logging.INFO, logger="crew.trace")
    return caplog


def test_serialized_phase_has_ratio_near_one(cap):
    fase = _fase_de_spawn(_roda(cap, workers=1))
    assert fase["n_calls"] >= 4
    assert fase["parallel_ratio"] == pytest.approx(1.0, abs=0.25)


def test_parallel_phase_has_ratio_above_one(cap):
    fase = _fase_de_spawn(_roda(cap, workers=4))
    assert fase["n_calls"] >= 4
    assert fase["parallel_ratio"] > 1.5


def test_ratio_distinguishes_the_two_configurations(cap):
    """O critério de aceite: a métrica SEPARA os dois casos. Comparação direta, na mesma
    máquina e na mesma sessão — é o que um A/B de CREW_MAX_WORKERS vai olhar."""
    serial = _fase_de_spawn(_roda(cap, workers=1))
    paralelo = _fase_de_spawn(_roda(cap, workers=4))

    assert paralelo["parallel_ratio"] > serial["parallel_ratio"] * 1.5
    # a soma do trabalho é a mesma; o que muda é a parede
    assert paralelo["sum_call_ms"] == pytest.approx(serial["sum_call_ms"], rel=0.5)
    assert paralelo["duration_ms"] < serial["duration_ms"]


def test_session_wall_time_drops_with_workers(cap):
    """E o efeito de ponta a ponta: menos tempo de parede na sessão inteira."""
    serial = _roda(cap, workers=1)
    paralelo = _roda(cap, workers=4)
    assert paralelo["totals"]["wall_ms"] < serial["totals"]["wall_ms"]
    assert paralelo["totals"]["n_calls"] == serial["totals"]["n_calls"]  # mesmo trabalho

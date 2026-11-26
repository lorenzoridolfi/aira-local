"""O worker lê o banco UMA vez — PREF-01, PREF-02, PREF-05.

Este é o teste que mede a promessa da spec. Ele não olha "está mais rápido": conta as
travessias `db.db_call` de LEITURA numa run completa e exige **1**. Antes eram de 8 a 14,
conforme o time (medido nos seis do catálogo, média 10,5) — manifesto, receita, um agente
e um dossiê por membro, rubrica, template do readout, o modo HITL a cada gate e, na
retomada, sessão + ajustes.

As ESCRITAS continuam onde estavam (artefato por fase, status, entregável): são o
resultado incremental da sessão e o catch-up do SSE depende delas. O teste as conta à
parte justamente para que ninguém "melhore o número" removendo durabilidade.
"""

from __future__ import annotations

import pytest

import session_live
from engine.models import PausedGate, Recipe, RecipePhase, RunBundle, SessionResult, Squad
from routes import sessions

# Nomes de corrotina que o worker chamava para LER estado de sessão. Depois do prefetch,
# nenhum deles pode aparecer: o modo vem da memória e o resto vem do bundle.
LEITURAS_PROIBIDAS = {"get_hitl", "get_session", "get_adjustments"}


@pytest.fixture(autouse=True)
def _limpa_registro():
    session_live.reset()
    yield
    session_live.reset()


@pytest.fixture
def ponte(monkeypatch):
    """Substitui `db.db_call` por um contador que classifica por nome de corrotina."""
    chamadas: list[str] = []

    def _fake_db_call(coro):
        nome = getattr(getattr(coro, "cr_code", None), "co_name", "?")
        coro.close()
        chamadas.append(nome)
        # `read` é a corrotina de `db.read`, usada pelo prefetch do bundle.
        if nome == "read":
            return RunBundle(
                squad=Squad(name="Time", recipe="receita"),
                recipe=Recipe(name="Receita", phases=[RecipePhase(id="1", name="Fase")]),
            )
        return None

    monkeypatch.setattr(sessions.db, "db_call", _fake_db_call)
    return chamadas


def _runner_falso(monkeypatch, *, resultado=None, ao_rodar=None):
    visto: dict = {}

    class _Falso:
        def run(self, **kw):
            visto.update(kw)
            if ao_rodar is not None:
                ao_rodar(kw)
            return resultado or SessionResult(
                session_id="w1", squad="S", recipe="R", challenge="c"
            )

    monkeypatch.setattr(sessions, "CrewRunner", lambda *a, **k: _Falso())
    return visto


def _roda(sid="w1", resume=False):
    assert sessions._session_gate.try_acquire()
    sessions._run_session(sid, "innovation-crew-v3", "desafio qualquer", resume=resume)


def test_uma_leitura_por_run(ponte, monkeypatch):
    session_live.start("w1", hitl=False)
    _runner_falso(monkeypatch)
    _roda()

    leituras = [c for c in ponte if c == "read"]
    assert len(leituras) == 1, f"o worker lê o banco UMA vez; leu {len(leituras)}"
    assert not (set(ponte) & LEITURAS_PROIBIDAS), (
        f"leitura de estado que deveria vir do bundle/memória: {set(ponte) & LEITURAS_PROIBIDAS}"
    )


def test_retomada_tambem_e_uma_leitura_so(ponte, monkeypatch):
    session_live.start("w1", hitl=True)
    _runner_falso(monkeypatch)
    _roda(resume=True)

    assert len([c for c in ponte if c == "read"]) == 1
    assert not (set(ponte) & LEITURAS_PROIBIDAS)


def test_as_escritas_continuam_acontecendo(ponte, monkeypatch):
    """O ganho não pode vir de deixar de persistir."""
    session_live.start("w1", hitl=False)
    _runner_falso(monkeypatch)
    _roda()

    assert "set_status" in ponte, "o desfecho da sessão continua sendo persistido"
    assert "set_readout" in ponte


def test_gate_le_o_modo_da_memoria_sem_tocar_o_banco(ponte, monkeypatch):
    """O `PATCH /hitl` ao vivo continua valendo — agora sem um db_call por gate."""
    session_live.start("w1", hitl=False)
    respostas: list[bool] = []

    def _ao_rodar(kw):
        fase = RecipePhase(id="1", name="Fase", gate="framing")
        respostas.append(kw["gate_pause"](fase))     # modo atual: auto
        session_live.set_hitl("w1", True)            # PATCH chega com a sessão rodando
        respostas.append(kw["gate_pause"](fase))     # próximo gate: manual

    _runner_falso(monkeypatch, ao_rodar=_ao_rodar)
    _roda()

    assert respostas == [False, True]
    assert not (set(ponte) & LEITURAS_PROIBIDAS), "o gate não pode voltar a ler o banco"


def test_o_registro_vivo_e_encerrado_no_fim(ponte, monkeypatch):
    session_live.start("w1", hitl=False)
    _runner_falso(monkeypatch)
    _roda()
    assert session_live.snapshot("w1") is None, "sessão encerrada não deixa registro vivo"


def test_registro_encerrado_mesmo_com_falha(ponte, monkeypatch):
    session_live.start("w1", hitl=False)

    class _Explode:
        def run(self, **kw):
            raise RuntimeError("provider fora do ar")

    monkeypatch.setattr(sessions, "CrewRunner", lambda *a, **k: _Explode())
    _roda()
    assert session_live.snapshot("w1") is None


def test_pausa_em_gate_tambem_encerra_o_registro(ponte, monkeypatch):
    """A pausa retorna no meio da função; se escapar do finally, o registro vaza — e a
    retomada recria a entrada com o modo fresco do banco de qualquer forma."""
    session_live.start("w1", hitl=True)
    _runner_falso(monkeypatch, resultado=SessionResult(
        session_id="w1", squad="S", recipe="R", challenge="c",
        status="paused", paused_gate=PausedGate(kind="framing", phase_id="1"),
    ))
    _roda()
    assert session_live.snapshot("w1") is None

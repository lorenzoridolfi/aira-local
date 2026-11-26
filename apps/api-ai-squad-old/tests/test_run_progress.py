"""Roteiro (`plan`) e transições (`progress`) — PROG-01, PROG-02, PROG-06.

O que substitui o texto picado: em vez de publicar cada fragmento que o LLM emite, o
motor anuncia UMA vez o que vai fazer e avisa quando cada fase começa e termina. O texto
continua saindo inteiro, no `phase`, quando a fase conclui.

Dois detalhes que só aparecem medindo:

  · A CAUDA entra no roteiro. `__quality_gate__` e `__deliverable__` não estão na
    receita, mas são ~6 chamadas de LLM — hoje é o trecho em que a UI mais parece
    travada. Ficar de fora faria a barra chegar a 100% e a sessão continuar rodando.
  · Na RETOMADA o roteiro sai de novo, com as fases já feitas marcadas `done`. Sem isso
    o checklist zeraria a cada aprovação de gate.
"""

from __future__ import annotations

import pytest

from corpus_files import run_bundle_from_files
from engine.runner import CrewRunner
from llm.provider import StubProvider

SQUAD = "opportunity-committee"


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO: este módulo testa a narração, não a origem do corpus."""


def _roda(**kw):
    """Roda uma sessão com stub e devolve (plano, lista de progressos, resultado)."""
    planos: list[dict] = []
    progressos: list[dict] = []
    runner = CrewRunner(provider=StubProvider(), synth_provider=StubProvider(), max_workers=2)
    resultado = runner.run(
        bundle=kw.pop("bundle", None) or run_bundle_from_files(SQUAD),
        challenge="Como reduzir desperdício?",
        session_id="prog-1",
        on_plan=planos.append,
        on_progress=progressos.append,
        **kw,
    )
    assert len(planos) == 1, f"o roteiro sai UMA vez por run, vieram {len(planos)}"
    return planos[0], progressos, resultado


# ── plan ────────────────────────────────────────────────────────────────────


def test_o_roteiro_sai_uma_vez_com_todas_as_fases_da_receita():
    plano, _, _ = _roda()
    bundle = run_bundle_from_files(SQUAD)
    ids_receita = [f.id for f in bundle.recipe.phases]

    assert [f["phase_id"] for f in plano["phases"]][: len(ids_receita)] == ids_receita
    assert plano["total"] == len(plano["phases"])
    assert plano["session_id"] == "prog-1"
    # índice 1-based e contíguo: é o "3 de 9" da UI
    assert [f["index"] for f in plano["phases"]] == list(range(1, plano["total"] + 1))
    assert all(f["name"] for f in plano["phases"]), "toda fase tem rótulo legível"


def test_a_cauda_entra_no_roteiro():
    """`__deliverable__` e `__quality_gate__` custam ~6 chamadas de LLM e não estão na
    receita. Fora do roteiro, a barra bate 100% com a sessão ainda rodando."""
    plano, _, _ = _roda()
    ids = [f["phase_id"] for f in plano["phases"]]

    assert ids[-1] == "__deliverable__", "o entregável é sempre o último passo"
    bundle = run_bundle_from_files(SQUAD)
    if bundle.squad.quality_gate and bundle.squad.quality_gate.enabled:
        assert "__quality_gate__" in ids
        assert ids.index("__quality_gate__") < ids.index("__deliverable__")


def test_receita_sem_template_nao_anuncia_entregavel():
    """Prometer um passo que não vai acontecer deixa o checklist pendurado no fim."""
    bundle = run_bundle_from_files(SQUAD)
    sem_template = bundle.model_copy(
        update={"recipe": bundle.recipe.model_copy(update={"readout_template": None})}
    )
    plano, progressos, _ = _roda(bundle=sem_template)

    assert "__deliverable__" not in [f["phase_id"] for f in plano["phases"]]
    assert "__deliverable__" not in [p["phase_id"] for p in progressos]


def test_na_retomada_o_roteiro_marca_o_que_ja_foi_feito():
    _ALWAYS = lambda _p: True  # noqa: E731
    _, _, primeira = _roda(gate_pause=_ALWAYS)
    feitas = {a.phase_id for a in primeira.artifacts}
    assert feitas, "a primeira parada tem de ter produzido alguma fase"

    plano, _, _ = _roda(
        bundle=run_bundle_from_files(SQUAD, done_artifacts=primeira.artifacts),
        gate_pause=_ALWAYS,
    )
    estados = {f["phase_id"]: f["status"] for f in plano["phases"]}
    assert all(estados[pid] == "done" for pid in feitas), "fase já concluída nasce done"
    pendentes = [pid for pid, st in estados.items() if st == "pending"]
    assert pendentes, "e o que falta continua pendente"


# ── progress ────────────────────────────────────────────────────────────────


def test_cada_fase_abre_e_fecha_na_ordem():
    plano, progressos, _ = _roda()
    ids_plano = [f["phase_id"] for f in plano["phases"]]

    for pid in ids_plano:
        eventos = [p for p in progressos if p["phase_id"] == pid]
        assert [e["status"] for e in eventos] == ["running", "done"], (
            f"a fase {pid} tem de ter exatamente um running e um done"
        )

    # a ordem dos `running` é a ordem do roteiro
    assert [p["phase_id"] for p in progressos if p["status"] == "running"] == ids_plano


def test_progresso_carrega_o_contador_da_ui():
    plano, progressos, _ = _roda()
    por_id = {f["phase_id"]: f for f in plano["phases"]}

    for p in progressos:
        assert p["total"] == plano["total"]
        assert p["index"] == por_id[p["phase_id"]]["index"]
        assert p["name"] == por_id[p["phase_id"]]["name"]
        assert isinstance(p["elapsed_s"], (int, float)) and p["elapsed_s"] >= 0


def test_pausa_em_gate_nao_anuncia_a_cauda():
    """Pausou no gate: a sessão não construiu entregável nenhum. Emitir progresso da
    cauda aqui faria a UI mostrar 'gerando entregável' com a sessão parada."""
    _, progressos, resultado = _roda(gate_pause=lambda _p: True)
    assert resultado.status == "paused"
    assert "__deliverable__" not in [p["phase_id"] for p in progressos]
    assert "__quality_gate__" not in [p["phase_id"] for p in progressos]


def test_retomada_nao_reanuncia_fase_ja_concluida():
    _ALWAYS = lambda _p: True  # noqa: E731
    _, _, primeira = _roda(gate_pause=_ALWAYS)
    feitas = {a.phase_id for a in primeira.artifacts}

    _, progressos, _ = _roda(
        bundle=run_bundle_from_files(SQUAD, done_artifacts=primeira.artifacts),
        gate_pause=_ALWAYS,
    )
    reanunciadas = {p["phase_id"] for p in progressos} & feitas
    assert not reanunciadas, f"fases já feitas não voltam a rodar: {reanunciadas}"


# ── segurança ───────────────────────────────────────────────────────────────


def test_nenhum_evento_carrega_texto_de_fase_ou_identidade_de_llm():
    """PROG-06 + a regra de nunca expor a LLM: `/squad/*` está publicado sem auth, e o
    progresso é o evento mais fácil de encher de campo 'útil' sem pensar."""
    plano, progressos, resultado = _roda()

    proibidos = ("provider", "model", "modelo", "endpoint", "deployment", "token", "usage")
    for evento in [plano, *progressos]:
        for chave in _chaves(evento):
            assert chave not in proibidos, f"campo proibido no evento de progresso: {chave}"

    textos = {a.text for a in resultado.artifacts if a.text}
    serializado = repr(plano) + repr(progressos)
    for texto in textos:
        assert texto not in serializado, "o texto da fase não pode viajar no progresso"


def _chaves(obj) -> set:
    if isinstance(obj, dict):
        return set(obj) | {k for v in obj.values() for k in _chaves(v)}
    if isinstance(obj, list):
        return {k for v in obj for k in _chaves(v)}
    return set()


def test_sem_callbacks_o_motor_roda_igual():
    """A rota de chat cria um CrewRunner e nunca passa callback nenhum."""
    runner = CrewRunner(provider=StubProvider(), synth_provider=StubProvider(), max_workers=2)
    resultado = runner.run(
        bundle=run_bundle_from_files(SQUAD), challenge="x", session_id="sem-cb",
    )
    assert resultado.artifacts

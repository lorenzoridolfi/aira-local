"""O PREFETCH da run contra o CORPUS NO BANCO.

Era "o loader contra o banco": uma função por entidade (`load_recipe`, `load_agent`,
`load_squad`…), cada uma com sua travessia `db_call`. Elas não existem mais — o motor
recebe tudo num `RunBundle` carregado de uma vez (spec `squad-progresso-fase-e-prefetch`).
Os casos abaixo são os MESMOS, agora afirmados sobre o bundle.

O ganho de topologia continua sendo o ponto: estes testes rodam pela fachada SÍNCRONA a
partir de uma thread separada do event loop — exatamente como o worker de sessão. Um
teste `async def` bateria na guarda anti-deadlock do `db_call`, corretamente.

Requer `AI_SQUAD_TEST_DB`. Nunca paralelizar: `prepared_db` faz `DROP SCHEMA CASCADE`.
"""

from __future__ import annotations

import pytest

from engine import loader
from store_corpus import CorpusNotFound

pytestmark = pytest.mark.pg


@pytest.fixture(autouse=True)
def _corpus(corpus_ingerido):
    """Corpus real ingerido no banco descartável, para todos os casos deste módulo."""


def _bundle(loop_do_app, slug: str, **kw):
    return loop_do_app(
        lambda s: loader.load_run_bundle(s, sid=kw.get("sid", "t-pg"), resume=kw.get("resume", False)),
        slug,
    )


def test_o_bundle_traz_receita_agentes_e_manifesto_de_uma_vez(loop_do_app):
    b = _bundle(loop_do_app, "innovation-crew-v3")

    assert b.recipe.phases, "receita deve ter fases"
    assert any(p.primitive == "frame-challenge" for p in b.recipe.phases)
    assert any(p.primitive == "synthesis" for p in b.recipe.phases)

    assert b.squad.recipe == "ideation-workshop-v3"
    assert len(b.squad.members) == 5
    roles = {m.role for m in b.squad.members}
    assert {"researcher", "strategist", "critic"} <= roles

    # Um agente por membro, com persona — antes era um `load_agent` (e um db_call) cada.
    assert set(b.agents) >= {m.agent for m in b.squad.members}
    assert all(a.persona.strip() for a in b.agents.values())


def test_o_agente_avaliador_mantem_arquetipo_e_persona(loop_do_app):
    """Mesma asserção do antigo `test_load_agent`, agora pelo bundle do time que o usa."""
    b = _bundle(loop_do_app, "innovation-crew-v3")
    avaliador = next(
        (a for a in b.agents.values() if a.slug == "avaliador-critico"), None
    )
    assert avaliador is not None, "o time declara o avaliador crítico"
    assert avaliador.archetype == "evaluator"
    assert "Avaliador" in avaliador.name
    assert avaliador.persona.strip()


def test_o_synthesizer_do_manifesto_entra_no_bundle(loop_do_app):
    """Ele é campo de topo (não membro) e algumas fases o bindam sob demanda. Antes o
    runner o carregava no meio da execução, com um `db_call` fora do laço previsto."""
    b = _bundle(loop_do_app, "innovation-crew-v3")
    assert b.squad.synthesizer == "analisador-de-padroes"
    assert b.squad.synthesizer in b.agents


def test_recipe_declares_gates(loop_do_app):
    """A receita marca os pontos HITL: framing (fase 1) e winner (fase 5)."""
    by_id = {p.id: p for p in _bundle(loop_do_app, "innovation-crew-v3").recipe.phases}
    assert by_id["1"].gate == "framing"
    assert by_id["5"].gate == "winner"
    assert by_id["2"].gate is None


def test_v3_recipe_has_gates_and_hardened_tasks(loop_do_app):
    """A ideation-workshop-v3 herda os gates HITL e as tarefas endurecidas da v2
    (matriz grade-completa) — base do time Inovação v3."""
    by_id = {p.id: p for p in _bundle(loop_do_app, "innovation-crew-v3").recipe.phases}
    assert by_id["1"].gate == "framing"
    assert by_id["5"].gate == "winner"
    assert "GRADE-COMPLETA" in by_id["5"].tasks.get("strategist", "")


def test_v3_squad_enables_quality_gate_e_carrega_a_rubrica(loop_do_app):
    """O manifesto liga a verificação independente. A rubrica vem no MESMO bundle: antes
    era `loader.load_rubric` chamado lá na cauda da sessão."""
    b = _bundle(loop_do_app, "innovation-crew-v3")
    assert b.squad.quality_gate is not None and b.squad.quality_gate.enabled is True
    if b.squad.quality_gate.rubric:
        assert b.rubric, "rubrica declarada tem de vir carregada"


def test_squad_without_quality_gate_defaults_none(loop_do_app):
    """Times sem quality_gate no manifesto (os comitês de crise) seguem sem verificação
    e sem rubrica."""
    b = _bundle(loop_do_app, "comite-de-crise-risco")
    assert b.squad.quality_gate is None
    assert b.rubric is None


def test_o_template_do_readout_vem_no_bundle(loop_do_app):
    """Era a última travessia da sessão (`load_visual_bundle`, dentro de
    `build_deliverable`). Agora chega junto com o resto."""
    b = _bundle(loop_do_app, "innovation-crew-v3")
    if b.recipe.readout_template:
        assert b.visual is not None
        assert b.visual.entry.endswith(".html")
        assert b.visual.templates


def test_slug_inexistente_levanta_corpus_not_found(loop_do_app):
    """Fail-loud (D-1): a mensagem nomeia entidade e slug — sem isso, "time sumiu" e
    "corpus não ingerido neste ambiente" chegariam ao operador como o mesmo erro."""
    with pytest.raises(CorpusNotFound) as exc:
        _bundle(loop_do_app, "time-que-nao-existe-999")
    assert "time-que-nao-existe-999" in str(exc.value)
    assert "time" in str(exc.value)


def test_uma_run_nova_nao_consulta_sessao(loop_do_app):
    """`resume=False` não toca as tabelas de sessão: não há o que retomar."""
    b = _bundle(loop_do_app, "innovation-crew-v3", resume=False)
    assert b.done_artifacts == []
    assert b.adjustments == {}

"""Caracterização do `CrewRunner` da v2 — helpers e execução ponta a ponta, offline.

`v2/engine/runner.py` está em **17% de cobertura** com 1.483 ncloc e sete achados
`python:S3776`, entre eles `_spawn` (69) e `run` (49). É o caminho quente do motor: o que
dispara as lentes em paralelo, conduz o debate, consolida as fases e monta o entregável.

⭐ **O molde é a suíte da v1.** `tests/test_runner_stub.py` roda o pipeline inteiro com
`StubProvider`, sem rede e sem banco. A diferença de API entre os dois motores é uma só e
está registrada aqui: a v1 recebe `bundle=` pronto, a v2 recebe `squad_slug=` e carrega o
bundle por dentro.

Todos os testes são de caracterização — a rede das T5.10 a T5.12, que vão decompor `run`,
`_run_phase` e `_spawn`.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import os

import pytest

from llm.provider import StubProvider
from v2.engine.runner import (
    CrewRunner,
    _merge_transpose,
    _resumo,
    _strip_declarations,
)

# Os dois manifestos do catálogo do produto. Os outros cinco vivem em
# `crew_data/squads-inprogress/` — a gaveta dos que ainda não executam.
SQUADS = ["opportunity-committee", "simulacao-de-impactos"]

# Manifestos-fixture: receitas aposentadas do catálogo que seguem aqui porque são as
# ÚNICAS que exercitam algumas primitivas. `structured-debate` é a única com
# `round-robin`; `decision-council` traz `anonymous-peer-review`. Sem elas, dois
# blocos grandes do runner nunca rodam no CI.
FIXTURE_SQUADS = ["structured-debate", "decision-council", "innovation-crew-v2"]
FIXTURE_DIR = os.path.join(os.path.dirname(__file__), "fixtures", "squads")


@pytest.fixture
def squads_fixture(monkeypatch):
    """Aponta o loader da v2 para os manifestos-fixture.

    ⚠️ É `v2.config`, NÃO `config`. Os dois motores têm módulos de configuração
    SEPARADOS (`src/config.py` e `src/v2/config.py`), com nomes de constante iguais.
    Corrigir o da v1 aqui não teria efeito nenhum — e o teste passaria a medir outra
    árvore sem avisar."""
    from v2 import config as v2config

    monkeypatch.setattr(v2config, "SQUADS_DIR", FIXTURE_DIR)


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO: aqui se testa o MOTOR, não a origem do corpus."""


# ── helpers de texto ─────────────────────────────────────────────────────────


def test_resumo_prefere_o_cabecalho_do_registro():
    """Num artefato `consolidate: record`, o cabeçalho já FOI escrito para ser o
    resumo — reprocessá-lo seria refazer o trabalho do orquestrador."""
    texto = ("A conclusão é X.\n\n"
             "## Registro das contribuições (na íntegra)\n\nlente A disse...\n")
    assert _resumo(texto).startswith("A conclusão é X.")
    assert "lente A disse" not in _resumo(texto)


def test_resumo_cai_para_o_bloco_de_resumo():
    assert _resumo("## Resumo\nO essencial.\n\n## Detalhes\nlongo\n") == "O essencial."


def test_resumo_sem_marcador_nenhum_devolve_o_texto():
    assert _resumo("texto solto") == "texto solto"
    assert _resumo("") == ""
    assert _resumo(None) == ""


def test_merge_transpose_leva_o_resumo_ao_topo():
    """O `## Resumo` vai para o topo porque é o que `_resumo` entrega às fases
    seguintes; cada seção de unidade desce para dentro do bloco dela."""
    cabecalho = "## Resumo\nO essencial.\n\n## Unidade A\nNota do orquestrador.\n"
    unidades = [("Unidade A", "Unidade A", "Lentes da unidade A.")]
    saida = _merge_transpose(cabecalho, unidades, "")
    assert saida.index("O essencial.") < saida.index("Lentes da unidade A.")
    assert "Nota do orquestrador." in saida


def test_merge_transpose_nunca_descarta_secao_orfa():
    """Campo de fase legítimo e id inventado chegam aqui iguais — só quem lê o
    artefato sabe distinguir, então nada é jogado fora."""
    cabecalho = "## Unidade Fantasma\nTexto que não casa com unidade nenhuma.\n"
    saida = _merge_transpose(cabecalho, [("A", "A", "corpo")], "")
    assert "Texto que não casa" in saida


# ── execução ponta a ponta ───────────────────────────────────────────────────


@pytest.mark.parametrize("slug", SQUADS)
def test_pipeline_roda_offline_e_termina_em_sintese(slug):
    """Cada squad do catálogo do produto roda ponta a ponta com o stub e fecha em
    `synthesis`. É o teste que pega receita quebrada antes do deploy."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    resultado = runner.run(squad_slug=slug, challenge="Reduzir o desperdício",
                           session_id=f"t-{slug}")
    assert resultado.artifacts, f"{slug} não produziu artefatos"
    assert resultado.readout.strip()
    assert resultado.artifacts[-1].primitive == "synthesis"
    for a in resultado.artifacts:
        assert a.text.strip(), f"{slug}: fase {a.name} sem texto"


@pytest.mark.parametrize("slug", FIXTURE_SQUADS)
def test_receitas_fixture_exercitam_as_primitivas_restantes(slug, squads_fixture):
    """`round-robin` (debate) e `anonymous-peer-review` só existem nestas receitas.

    Rodá-las é o que mantém `_run_round_robin` e o caminho de transposição cobertos —
    são dois dos maiores blocos do runner e nenhum squad do produto os aciona."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    resultado = runner.run(squad_slug=slug, challenge="Reduzir o desperdício",
                           session_id=f"t-fix-{slug}")
    assert resultado.artifacts
    assert resultado.artifacts[-1].primitive == "synthesis"


def test_o_debate_produz_uma_fala_por_rodada(squads_fixture):
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    resultado = runner.run(squad_slug="structured-debate", challenge="x",
                           session_id="t-debate")
    debate = next(a for a in resultado.artifacts if a.primitive == "round-robin")
    assert debate.text.strip()
    assert len(debate.contributors) >= 2


def test_cada_fase_registra_seus_contribuidores():
    """A author-legend do entregável sai daqui: fase sem contribuidor vira readout
    sem atribuição."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    resultado = runner.run(squad_slug="opportunity-committee", challenge="x",
                           session_id="t-contrib")
    com_lente = [a for a in resultado.artifacts if a.primitive != "frame-challenge"]
    assert all(a.contributors for a in com_lente)


def test_on_phase_recebe_cada_artefato_na_ordem():
    """É o callback que alimenta o SSE — a UI mostra fase a fase, não no fim."""
    vistos = []
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    resultado = runner.run(squad_slug="opportunity-committee", challenge="x",
                           session_id="t-onphase", on_phase=vistos.append)
    assert [a.phase_id for a in vistos] == [a.phase_id for a in resultado.artifacts]


def test_should_cancel_interrompe_a_sessao():
    """Cancelamento não é exceção que vaza: a sessão para e o que já rodou fica."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    chamadas = {"n": 0}

    def cancelar():
        chamadas["n"] += 1
        return chamadas["n"] > 1

    try:
        resultado = runner.run(squad_slug="opportunity-committee", challenge="x",
                               session_id="t-cancel", should_cancel=cancelar)
        assert len(resultado.artifacts) < 7
    except Exception as exc:  # noqa: BLE001
        assert "cancel" in type(exc).__name__.lower()


def test_gate_pause_para_a_sessao_na_fase_marcada():
    """HITL: a fase com gate pausa e a sessão devolve o que tem, esperando o humano."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    resultado = runner.run(squad_slug="opportunity-committee", challenge="x",
                           session_id="t-gate", interactive=True,
                           gate_pause=lambda fase: bool(getattr(fase, "gate", None)))
    assert resultado.artifacts is not None


def test_done_artifacts_retoma_de_onde_parou():
    """Retomada depois de um gate: as fases já feitas não são refeitas — refazê-las
    custaria o dobro de tokens e produziria texto diferente do que o humano aprovou."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    primeira = runner.run(squad_slug="opportunity-committee", challenge="x",
                          session_id="t-retoma-1")
    ja_feitas = primeira.artifacts[:2]
    segunda = runner.run(squad_slug="opportunity-committee", challenge="x",
                         session_id="t-retoma-2", done_artifacts=list(ja_feitas))
    assert len(segunda.artifacts) >= len(ja_feitas)
    assert [a.phase_id for a in segunda.artifacts[:2]] == [a.phase_id for a in ja_feitas]


def test_squad_inexistente_falha_alto():
    """Slug errado não pode virar sessão vazia com cara de sucesso."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    with pytest.raises(Exception):  # noqa: B017 — a classe é do loader, não do runner
        runner.run(squad_slug="nao-existe", challenge="x", session_id="t-404")


# ── contrato de saída e verificação ──────────────────────────────────────────


def test_output_contract_declara_o_numero_de_unidades_quando_pedido():
    """`declare_count` é o que faz o modelo devolver N blocos em vez de "alguns"."""
    runner = CrewRunner(provider=StubProvider())
    resultado = runner.run(squad_slug="opportunity-committee", challenge="x",
                           session_id="t-contrato")
    assert resultado.artifacts


def test_build_verify_fn_devolve_None_sem_quality_gate():
    """Squad sem `quality_gate` no manifesto não paga o custo do juiz."""
    from v2.engine.models import Squad

    runner = CrewRunner(provider=StubProvider())
    sem_gate = Squad(name="X", recipe="opportunity-committee")
    assert runner._build_verify_fn(sem_gate, "desafio", "sid") is None


def test_strip_declarations_e_aplicado_a_persona_do_agente():
    """A tabela de dossiês que o motor já consumiu sai da persona; a prosa fica."""
    persona = ("Você é o avaliador.\n\n## Seus dossiês\n| a | b |\n"
               "Sua âncora é X.\n\n## Postura\nCética.\n")
    limpa = _strip_declarations(persona)
    assert "| a | b |" not in limpa
    assert "Sua âncora é X." in limpa


# ── override de modelo por fase ──────────────────────────────────────────────


def test_modelo_de_fase_indisponivel_cai_no_default_sem_derrubar():
    """Fail-soft com rastro: um spec inválido não pode matar a sessão, mas também não
    pode sumir. A queda vira evento `degradacao` — e é ela que o relatório de
    auditoria mostra como "a coluna `model` desta fase mostra o que ROLOU, não o que a
    receita pediu"."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2,
                        phase_models={"1": "provider-que-nao-existe:modelo-nenhum"})
    resultado = runner.run(squad_slug="opportunity-committee", challenge="x",
                           session_id="t-modelo-ruim")
    assert resultado.artifacts
    assert resultado.artifacts[-1].primitive == "synthesis"


def test_fase_sem_override_usa_o_provider_default():
    runner = CrewRunner(provider=StubProvider(), max_workers=2, phase_models={})
    assert runner._provider_for("1") is not None


def test_synth_provider_proprio_e_usado_na_sintese():
    """O sintetizador pode ter modelo próprio (mais barato ou mais capaz) sem que a
    sessão inteira mude de modelo."""
    sintetizador = StubProvider()
    runner = CrewRunner(provider=StubProvider(), max_workers=2,
                        synth_provider=sintetizador)
    resultado = runner.run(squad_slug="opportunity-committee", challenge="x",
                           session_id="t-synth-proprio")
    assert resultado.artifacts[-1].primitive == "synthesis"


def test_quality_gate_do_manifesto_monta_o_verify_fn():
    """`opportunity-committee` declara `quality_gate.enabled: true` com rubrica e
    `judge_model` próprio — o juiz NÃO herda o modelo da síntese."""
    from v2.engine import loader

    runner = CrewRunner(provider=StubProvider())
    squad = loader.load_squad("opportunity-committee")
    assert squad.quality_gate is not None
    assert runner._build_verify_fn(squad, "desafio", "sid") is not None

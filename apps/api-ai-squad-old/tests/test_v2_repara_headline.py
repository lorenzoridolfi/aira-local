"""Caracterização de `_repara_headline` — o reparo de coerência da v2.

⚠️ ESTES TESTES EXISTEM POR UM DEFEITO REAL, E ELE ESTAVA VIVO EM PRODUÇÃO.

Quando a T5.9 da onda 3 decompôs `build_deliverable` (complexidade cognitiva 297), o bloco
do reparo de coerência virou a função de módulo `_repara_headline`. Duas variáveis que
eram do escopo pai — `structured` e `raw` — ficaram para trás:

    structured += _run_wave(m, repair_wave, extra=...)   # local sem ligação
    m.raw = raw                                          # global inexistente

O resultado é `UnboundLocalError` na primeira linha do ramo, sempre que ele é alcançado.
E o ramo é alcançado exatamente quando o entregável está errado do jeito mais caro para o
cliente: a síntese recomenda um conceito e a matriz de decisão elege outro.

**A suíte inteira ficou verde com o defeito vivo** (1.228 testes) porque nenhum caso
produzia a divergência. O Sonar também não o viu: publicou `bugs = 0` e reliability A, e
reportou apenas um `python:S1481` LOW pedindo para "remover a variável local `structured`
não usada" — conselho que apagaria a linha que quebra e deixaria o `m.raw = raw` de pé.

Por isso o que se afirma aqui é o REPARO, não a ausência de exceção: um `_repara_headline`
que não fizesse nada também passaria por "não levantou".

Ver `.specs/features/sonar-api-squad-onda-4/` (SQ4-01, SQ4-02).
"""

import json

import pytest

from llm.provider import LLMProvider
from v2.engine.deliverable import _load_context_example, build_deliverable
from v2.engine.models import PhaseArtifact, Recipe, Squad

# A `decision-council` do `test_v2_deliverable_build.py` NÃO serve aqui: o
# `context-example` dela não tem `sintese`, então não há headline para divergir da
# vencedora. A `ideation-workshop` tem as duas pontas — `sintese.nome_da_recomendacao`
# e `decisao.matriz[].vencedora` —, que é o que arma o ramo.
TEMPLATE = "library/visual-artifacts/readout-ideation-workshop.html"

# O marcador que o próprio reparo injeta no prompt da segunda onda. É por ele que os
# testes distinguem "o reparo rodou" de "o reparo foi pulado em silêncio".
MARCA_DO_REPARO = "ATENÇÃO: a vencedora da priorização é"

HEADLINE_DIVERGENTE = "Conceito Zeta Divergente"


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO: aqui se testa o MOTOR, não a origem do corpus."""


def _exemplo(headline: str) -> dict:
    """O `context-example` da receita, com a headline da síntese trocada.

    A vencedora da matriz continua sendo a do exemplo ("Nome da ideia"); trocar só a
    headline é o mínimo que produz a divergência que arma o ramo.
    """
    ex = _load_context_example(TEMPLATE) or {}
    ex["sintese"] = dict(ex["sintese"])
    ex["sintese"]["nome_da_recomendacao"] = headline
    return ex


class _SynthDivergente(LLMProvider):
    """Devolve sempre a headline divergente. O reparo roda e não converge — é o caso
    do modelo teimoso, e o entregável ainda assim não pode quebrar."""

    def __init__(self, headline: str = HEADLINE_DIVERGENTE):
        self.payload = json.dumps(_exemplo(headline), ensure_ascii=False)
        self.prompts: list[tuple[str, str]] = []

    def complete(self, system, user, *, temperature=None, max_tokens=None,
                 on_delta=None, on_usage=None, response_format=None):
        self.prompts.append((system, user))
        return self.payload


class _SynthQueCorrige(LLMProvider):
    """Devolve a headline divergente na primeira passada e a alinhada na onda de
    reparo, reconhecida pelo marcador que o próprio reparo injeta.

    É o dublê que prova a mescla: se o resultado da segunda onda não entrasse em
    `m.raw`, o entregável final ainda traria a headline divergente.
    """

    def __init__(self, alinhada: str):
        self.divergente = json.dumps(_exemplo(HEADLINE_DIVERGENTE), ensure_ascii=False)
        self.alinhada = json.dumps(_exemplo(alinhada), ensure_ascii=False)
        self.prompts: list[tuple[str, str]] = []

    def complete(self, system, user, *, temperature=None, max_tokens=None,
                 on_delta=None, on_usage=None, response_format=None):
        self.prompts.append((system, user))
        return self.alinhada if MARCA_DO_REPARO in user else self.divergente


def _arts():
    return [PhaseArtifact(phase_id="1", name="Ideação", primitive="parallel-diverge",
                          text="Consolidado da fase.", contributors=["A", "B"],
                          contributors_ok=2, contributors_total=2, phase_ok=True)]


def _build(synth):
    return build_deliverable(
        recipe=Recipe(name="Workshop de Ideação", readout_template=TEMPLATE),
        squad=Squad(name="Workshop de Ideação", recipe="ideation-workshop",
                    orchestrator_title="Facilitador"),
        challenge="Como crescer 30% sem dobrar o time?",
        member_names=["Facilitador", "Estrategista"], prior="Prior da sessão.",
        artifacts=_arts(), synth_provider=synth,
    )


def test_divergencia_entre_headline_e_vencedora_nao_derruba_o_entregavel():
    """RED antes da correção: `UnboundLocalError: cannot access local variable
    'structured' where it is not associated with a value`, em `deliverable.py:3611`,
    alcançado por `build_deliverable:3812`."""
    entregavel = _build(_SynthDivergente())
    assert entregavel is not None, (
        "a divergência headline × vencedora é um defeito do CONTEÚDO; derrubar a "
        "montagem inteira por causa dela troca um entregável ruim por nenhum"
    )
    assert isinstance(entregavel.html, str) and entregavel.html


def test_o_reparo_de_coerencia_REALMENTE_roda():
    """Não basta não levantar: um `_repara_headline` que retornasse na primeira linha
    também passaria no teste acima. O que se afirma aqui é que a segunda onda foi
    pedida, com o nome da vencedora pinado no prompt."""
    synth = _SynthDivergente()
    _build(synth)
    reparos = [u for _, u in synth.prompts if MARCA_DO_REPARO in u]
    assert reparos, (
        "nenhum prompt trouxe o marcador do reparo — o ramo de coerência não rodou"
    )
    assert any("Nome da ideia" in u for u in reparos), (
        "o reparo tem de pinar o NOME da vencedora da matriz no prompt; sem ele o "
        "modelo não sabe para qual conceito corrigir"
    )


def test_o_resultado_do_reparo_entra_no_entregavel_final():
    """A prova da mescla em `m.raw`.

    `_run_wave` mescla o fragmento estruturado em `m.raw` por conta própria, e o
    `m.finaliza()` seguinte recalcula `analysis`/`winner` a partir dele. Se essa
    corrente estivesse rompida, a headline alinhada da segunda onda seria descartada e
    o entregável sairia com a divergente.
    """
    synth = _SynthQueCorrige(alinhada="Nome da ideia")
    entregavel = _build(synth)
    assert entregavel is not None
    sintese = entregavel.data.get("sintese") or {}
    assert sintese.get("nome_da_recomendacao") == "Nome da ideia", (
        f"a headline do reparo não sobreviveu à mescla: {sintese.get('nome_da_recomendacao')!r}"
    )

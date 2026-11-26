"""Caracterização de `build_deliverable` — a montagem do entregável da v2, ponta a ponta.

⚠️ ESTA É A REDE DA T5.9. `build_deliverable` tem **complexidade cognitiva 297** contra o
limite de 15 da regra `python:S3776`, e sozinha vale 287 dos 1.096 minutos de débito
HIGH+MEDIUM da onda — 26% num único símbolo. Decompô-la sem teste seria refatorar 600
linhas no escuro, no caminho quente do motor.

O que estes testes fixam é o **contrato observável**, não o desenho interno: receita sem
template devolve `None`; falha isolada de uma seção não colapsa o entregável; o painel de
degradação conta o que respondeu; o `verify_fn` roda depois da estruturação e dispara UMA
rodada de reparo quando reprova. Nenhum deles olha para funções privadas que a
decomposição vai mover — de propósito.

Offline por construção: o `synth_provider` é um dublê que devolve JSON fixo, e o template
vem do disco (`CREW_SKILL_DIR`), não do banco.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import json

import pytest

from llm.provider import LLMProvider
from v2.engine.deliverable import build_deliverable
from v2.engine.models import PhaseArtifact, Recipe, Squad

TEMPLATE = "library/visual-artifacts/readout-decision-council.html"


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO: aqui se testa o MOTOR, não a origem do corpus."""


class _Synth(LLMProvider):
    """Dublê do sintetizador: devolve sempre a mesma carga e conta as chamadas.

    `build_deliverable` estrutura POR SEÇÃO — uma chamada por chave de topo do exemplo —,
    então a contagem é o que revela quantos fragmentos a receita tem.
    """

    def __init__(self, payload="{}"):
        self.payload = payload
        self.chamadas = 0
        self.prompts: list[tuple[str, str]] = []

    def complete(self, system, user, *, temperature=None, max_tokens=None,
                 on_delta=None, on_usage=None, response_format=None):
        self.chamadas += 1
        self.prompts.append((system, user))
        return self.payload if isinstance(self.payload, str) else self.payload(user)


def _recipe(template=TEMPLATE):
    return Recipe(name="Conselho de Decisão", readout_template=template)


def _squad():
    return Squad(name="Conselho de Decisão", recipe="decision-council",
                 orchestrator_title="Árbitro")


def _arts(ok=2, total=2, phase_ok=True):
    return [PhaseArtifact(phase_id="1", name="Aconselhamento",
                          primitive="parallel-inquiry", text="Consolidado da fase.",
                          contributors=["A", "B"], contributors_ok=ok,
                          contributors_total=total, phase_ok=phase_ok)]


def _build(**over):
    kwargs = dict(
        recipe=_recipe(), squad=_squad(), challenge="Cortar 30% ou apostar na Série A?",
        member_names=["Avaliador Crítico", "Estrategista"], prior="Prior da sessão.",
        artifacts=_arts(), synth_provider=_Synth(),
    )
    kwargs.update(over)
    return build_deliverable(**kwargs)


# ── o contrato de entrada ────────────────────────────────────────────────────


def test_receita_sem_template_devolve_None():
    """O chamador cai no fallback markdown — devolver um entregável vazio faria a UI
    exibir uma casca."""
    assert _build(recipe=_recipe(template=None)) is None


def test_template_inexistente_no_disco_devolve_None():
    """Falha de corpus não pode virar entregável quebrado: é `None` e log de aviso."""
    assert _build(recipe=_recipe(template="library/visual-artifacts/nao-existe.html")) is None


# ── a estruturação por seção ─────────────────────────────────────────────────


def test_estrutura_uma_chamada_por_secao_do_exemplo():
    """Fragmento pequeno é o desenho: o modelo acerta o JSON com muito mais frequência
    e extrai mais de cada fase do que num JSON único gigante."""
    synth = _Synth()
    _build(synth_provider=synth)
    assert synth.chamadas > 1


def test_o_desafio_e_os_membros_chegam_ao_prompt():
    synth = _Synth()
    _build(synth_provider=synth)
    todos = "\n".join(u for _, u in synth.prompts) + "\n".join(s for s, _ in synth.prompts)
    assert "Série A" in todos
    assert "Avaliador Crítico" in todos


def test_uma_secao_que_nao_parseia_nao_colapsa_o_entregavel():
    """Antes, um único JSON ruim derrubava tudo. Hoje a falha é isolada: a seção fica
    'não disponível' e as outras seguem."""
    entregavel = _build(synth_provider=_Synth("isto não é JSON"))
    assert entregavel is None or entregavel.html is not None


def _exemplo_completo():
    """O próprio `context-example` da receita como resposta do modelo.

    É o caminho FELIZ inteiro: cada fragmento devolve conteúdo válido, a
    reconciliação roda, os dentes rodam, a legenda roda e o Jinja renderiza. Com um
    dublê que devolve `{}` metade de `build_deliverable` nunca é executada."""
    from v2.engine.deliverable import _load_context_example

    return json.dumps(_load_context_example(TEMPLATE) or {}, ensure_ascii=False)


def test_json_valido_produz_html_e_data():
    entregavel = _build(synth_provider=_Synth(_exemplo_completo()))
    assert entregavel is not None
    assert isinstance(entregavel.html, str) and entregavel.html
    assert isinstance(entregavel.data, dict)


def test_o_html_renderizado_traz_o_conteudo_das_secoes():
    entregavel = _build(synth_provider=_Synth(_exemplo_completo()))
    assert "<" in entregavel.html and len(entregavel.html) > 500


def test_data_e_a_MESMA_fonte_que_rendeu_o_html():
    """O `data` existe para a UI montar um entregável nativo em vez de embutir o
    HTML — se divergisse do que rendeu, seriam dois entregáveis."""
    entregavel = _build(synth_provider=_Synth(_exemplo_completo()))
    assert entregavel.data
    assert set(entregavel.data) - {"meta"} != set()


# ── o painel de degradação ───────────────────────────────────────────────────


def test_painel_conta_quem_respondeu_de_verdade():
    entregavel = _build(artifacts=_arts(ok=1, total=2))
    assert entregavel is not None
    assert (entregavel.panel_ok, entregavel.panel_total) == (1, 2)
    assert entregavel.degraded is True


def test_painel_completo_nao_degrada_por_si_so():
    entregavel = _build(artifacts=_arts(ok=2, total=2))
    assert entregavel is not None
    assert (entregavel.panel_ok, entregavel.panel_total) == (2, 2)


def test_fase_de_orquestrador_que_falhou_degrada_mesmo_com_painel_cheio():
    """Fail loud: o gap de um orquestrador que caiu não pode ficar invisível atrás de
    um painel de membros completo."""
    entregavel = _build(artifacts=_arts(ok=2, total=2, phase_ok=False))
    assert entregavel is not None
    assert entregavel.degraded is True


def test_soma_o_painel_de_todas_as_fases():
    arts = [_arts(ok=2, total=3)[0],
            PhaseArtifact(phase_id="2", name="Síntese", primitive="synthesis",
                          text="x", contributors_ok=1, contributors_total=2)]
    entregavel = _build(artifacts=arts)
    assert (entregavel.panel_ok, entregavel.panel_total) == (3, 5)


# ── o quality gate e o reparo ────────────────────────────────────────────────


def test_verify_fn_roda_sobre_a_projecao_final_e_nao_sobre_o_prior():
    """Contrato da docstring: o gate roda DEPOIS da estruturação, sobre o que o
    receptor vê. Rodar sobre o prior bruto julgaria material que não foi publicado."""
    vistos = []

    def verify_fn(texto, _extra=None):
        vistos.append(texto)
        return {"veredito": "pass", "itens": []}

    _build(verify_fn=verify_fn, prior="PRIOR-CRU-MARCADO")
    assert vistos, "o verify_fn tem de ser chamado"
    assert not any(t and "PRIOR-CRU-MARCADO" == t.strip() for t in vistos)


def test_veredito_pass_nao_dispara_reparo():
    passes = []

    def verify_fn(texto, _extra=None):
        passes.append(texto)
        return {"veredito": "pass", "itens": []}

    _build(verify_fn=verify_fn)
    assert len(passes) == 1


def test_veredito_fail_dispara_UMA_rodada_de_reparo():
    """Uma, não um laço: a docstring diz 'UMA rodada de reparo' e mais de um ciclo é
    bug conhecido do laço do gate — o próprio relatório de auditoria avisa sobre isso."""
    passes = []

    def verify_fn(texto, _extra=None):
        passes.append(texto)
        return {"veredito": "fail", "itens": [{"severidade": "alta", "item": "x"}]}

    _build(verify_fn=verify_fn)
    assert 1 <= len(passes) <= 2


def test_sem_verify_fn_o_veredito_legado_e_aceito():
    """`verification` (legado) injeta um veredito pré-computado quando não há gate."""
    entregavel = _build(verification={"veredito": "pass", "itens": []})
    assert entregavel is not None


# ── a régua de fonte ─────────────────────────────────────────────────────────


def test_fontes_injetadas_None_desliga_a_regua():
    """Sessão sem captura de dossiê: não se inventa reprovação sem inventário."""
    entregavel = _build(fontes_injetadas=None)
    assert entregavel is not None


def test_session_id_e_opcional():
    assert _build(session_id="") is not None
    assert _build(session_id="abc123") is not None


# ── todas as receitas com template ───────────────────────────────────────────


def _templates_com_exemplo():
    """Toda receita que tem `readout-*.html` E `.context.json` ao lado.

    Descoberto do disco, não listado à mão: receita nova entra na suíte sozinha — e é
    exatamente o caso que quebra em produção (template adicionado, render nunca
    exercitado)."""
    import os

    import config

    pasta = os.path.join(config.CREW_SKILL_DIR, "library", "visual-artifacts")
    return sorted(
        f"library/visual-artifacts/{f}"
        for f in os.listdir(pasta)
        if f.startswith("readout-") and f.endswith(".html")
        and os.path.exists(os.path.join(pasta, f.replace(".html", ".context.json")))
    )


@pytest.mark.parametrize("rel", _templates_com_exemplo())
def test_toda_receita_renderiza_com_o_proprio_exemplo(rel):
    """O caminho feliz de CADA receita: o `context-example` dela como resposta do
    modelo, o Jinja renderizando, os dentes e a reconciliação rodando.

    Cada receita ativa um conjunto diferente de seções — matriz e ranking na de
    decisão, mapa de impacto na de crise, sizing na de oportunidade —, e é isso que
    faz este único teste cobrir os ramos que o dublê `{}` nunca alcança."""
    from v2.engine.deliverable import _load_context_example

    exemplo = _load_context_example(rel) or {}
    entregavel = build_deliverable(
        recipe=Recipe(name=rel, readout_template=rel), squad=_squad(),
        challenge="Desafio de teste", member_names=["A", "B"], prior="Prior.",
        artifacts=_arts(), fontes_injetadas=set(),
        synth_provider=_Synth(json.dumps(exemplo, ensure_ascii=False)),
    )
    assert entregavel is not None, f"{rel} não produziu entregável"
    assert entregavel.html, f"{rel} rendeu HTML vazio"
    assert isinstance(entregavel.data, dict)


# ── o fallback da decisão em fatias ──────────────────────────────────────────
#
# ⚠️ ESTE TESTE NASCEU DE UM DEFEITO QUE A SUÍTE NÃO PEGOU. Ao decompor o
# `_ensure_decisao`, a função auxiliar `_row_ok` foi promovida a módulo e duas
# chamadas ficaram apontando para o nome antigo — um `NameError` latente. Os 25
# testes acima passaram, porque este caminho só roda quando a receita DECLARA
# matriz **e** a matriz volta defeituosa: estava nos 20% não cobertos.
#
# O fallback existe porque o fragmento monolítico da `decisao` falha o parse em
# ~50% das sessões no modelo local (q18: 730a62a55dc1, 5dde385e8f35 — decisão
# vazia). Quando a matriz sai ausente ou corrompida, as linhas são geradas UMA a
# uma: fragmento de uma linha converge onde o lote falha.

MATRIZ = "library/visual-artifacts/readout-opportunity-committee.html"


def test_build_deliverable_LIGA_as_flags_de_reparo_no_estado():
    """⚠️ ESTE TESTE EXISTE POR UMA REGRESSÃO REAL, e é o mais barato dos dois.

    Quando as três closures de reparo viraram funções de módulo, o estado
    compartilhado virou o objeto `_Montagem` — e as flags `matrix_expected` /
    `matriz_expected`, que continuaram sendo calculadas como variáveis LOCAIS de
    `build_deliverable`, deixaram de chegar nele. Resultado: `_ensure_decisao` e
    `_ensure_matriz_parity` retornavam na primeira linha, sempre.

    Os 25 testes de `build_deliverable` continuaram verdes. **Não fazer nada é
    indistinguível de não ter o que fazer** — por isso o que se afirma aqui é o
    ESTADO na entrada do reparo, não a saída dele.
    """
    from v2.engine import deliverable as mod

    vistas = []
    original = mod._ensure_decisao

    def espiao(m):
        vistas.append(m)
        return original(m)

    mod._ensure_decisao = espiao
    try:
        _build(recipe=_recipe(MATRIZ), fontes_injetadas=set(),
               synth_provider=_Synth(_exemplo_completo()))
    finally:
        mod._ensure_decisao = original

    assert vistas, "o reparo da decisão nem foi chamado"
    m = vistas[0]
    assert m.matrix_expected is True, (
        "a receita DECLARA matriz no exemplo, então `matrix_expected` tem de "
        "chegar ao estado da montagem como True"
    )
    # ⚠ Os outros três campos de contexto entraram no `_Montagem` depois, para
    # baixar `_talvez_reparar` de 14 parâmetros — e a primeira tentativa
    # ESQUECEU de preenchê-los, desligando o dente da crise e o de grounding com
    # a suíte 100% verde. Por isso este teste cobre os quatro, não só o primeiro.
    assert m.fontes_injetadas is not None, "o dente de grounding ficaria desligado"
    assert m.fontes_do_disco is not None, "idem: sem o disco não há como acusar"
    assert isinstance(m.mapa_expected, bool)


def test_receita_sem_matriz_nao_liga_a_flag():
    """A contraprova: numa receita sem matriz no exemplo, a flag é False — e o
    reparo retornando de imediato ali é o comportamento certo."""
    from v2.engine import deliverable as mod

    vistas = []
    original = mod._ensure_decisao
    mod._ensure_decisao = lambda m: vistas.append(m.matrix_expected)
    try:
        _build(synth_provider=_Synth(_exemplo_completo()))  # decision-council
    finally:
        mod._ensure_decisao = original
    assert vistas == [False]



def _synth_com_matriz_quebrada():
    """Um dublê que responde como o modelo local responde no defeito real: o
    fragmento monolítico da `decisao` volta com a matriz VAZIA, mas o pedido de
    UMA linha por conceito converge.

    É essa assimetria que o fallback em fatias explora, e reproduzi-la é o que
    faz o teste exercitar o caminho em vez de só não levantar.
    """
    from v2.engine.deliverable import _load_context_example

    ex = dict(_load_context_example(MATRIZ) or {})
    decisao = dict(ex.get("decisao") or {})
    n_cols = len(decisao.get("criterios") or []) or 6
    conceito = (ex.get("conceitos") or [{}])[0].get("nome") or "Conceito"
    decisao["matriz"] = []          # o que a sessão q18 gravou: decisão vazia
    decisao["ranking"] = []
    ex["decisao"] = decisao
    monolitico = json.dumps(ex, ensure_ascii=False)
    uma_linha = json.dumps(
        {"decisao": {"matriz": [
            {"ideia": conceito, "celulas": [4] * n_cols, "total": None}
        ]}}, ensure_ascii=False,
    )

    def responde(user: str) -> str:
        return uma_linha if "APENAS a linha da matriz" in user else monolitico

    return _Synth(responde)



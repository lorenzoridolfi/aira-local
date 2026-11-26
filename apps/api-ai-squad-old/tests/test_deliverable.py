"""Testes do entregável estruturado (Jinja + anti-confabulação), offline."""

import json

import pytest

from corpus_files import bundle_from_files, load_context_example
from engine.deliverable import _MISSING, _coerce, _coerce_num, build_deliverable
from engine.models import PhaseArtifact, Recipe, Squad
from llm.provider import LLMProvider


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO para este módulo: ele testa o MOTOR, não a origem do corpus.
    O caminho real (tabelas `crew_*`) é coberto por `test_pg_store_corpus.py`."""


# Todas as receitas com template HTML (readout-template no skill).
RECIPE_TEMPLATES = {
    "decision-council": "library/visual-artifacts/readout-decision-council.html",
    "structured-debate": "library/visual-artifacts/readout-structured-debate.html",
    "ideation-workshop": "library/visual-artifacts/readout-ideation-workshop.html",
    "synthetic-focus-group": "library/visual-artifacts/readout-synthetic-focus-group.html",
}

TEMPLATE = "library/visual-artifacts/readout-decision-council.html"


def _recipe():
    return Recipe(name="Conselho de Decisão", readout_template=TEMPLATE)


def _visual(rel=TEMPLATE):
    """O template do readout, do DISCO. `build_deliverable` não vai mais ao banco
    buscá-lo: recebe pronto (vem do RunBundle em produção)."""
    return bundle_from_files(rel)


def _squad():
    return Squad(name="Conselho de Decisão", recipe="decision-council", orchestrator_title="Árbitro")


def _arts(ok, total):
    return [
        PhaseArtifact(
            phase_id="1", name="Aconselhamento", primitive="parallel-inquiry",
            text="x", contributors=["A"], contributors_ok=ok, contributors_total=total,
        )
    ]


class _Synth(LLMProvider):
    def __init__(self, payload):
        self.payload = payload

    def complete(self, system, user, *, temperature=None, max_tokens=None, on_usage=None):
        return self.payload


_VALID = json.dumps(
    {
        "contexto_uma_linha": "Decidir cortar 30% ou apostar na Série A.",
        "veredito": {
            "concordancias": "Runway curto é consenso.",
            "divergencias": "Cortar agora vs. apostar.",
            "pontos_cegos": "Sinal do layoff pro investidor.",
            "opcao_recomendada": "Corte seletivo",
            "descricao_recomendacao": "Cortar 30% preservando os sêniores de integração.",
            "racional": "Estende runway sem matar o produto que levanta a rodada.",
            "dissent": None,
            "primeira_acao": "Mapear os 3 sêniores críticos esta semana.",
        },
        "mapa_posicoes": {
            "aspectos": ["Caixa", "Time", "Sinal"],
            "linhas": [
                {"conselheiro": "Avaliador Crítico", "celulas": ["favor", "dividido", "contra"], "geral": "favor"}
            ],
        },
        "bastidores": {
            "posicoes_iniciais": [
                {"conselheiro": "Avaliador Crítico", "lente": "contrarian", "texto": "Cortar tarde é pior."}
            ],
            "critica_cruzada": "Crítica cega convergiu no corte seletivo.",
            "pontos_divergentes": "Timing do corte.",
        },
    },
    ensure_ascii=False,
)


def test_renders_html_from_valid_json():
    d = build_deliverable(
        recipe=_recipe(), visual=_visual(), squad=_squad(), challenge="Cortar 30% da engenharia?",
        member_names=["Avaliador Crítico", "Estrategista"], prior="registros",
        artifacts=_arts(5, 5), synth_provider=_Synth(_VALID),
    )
    assert d is not None
    assert "{{" not in d.html and "{%" not in d.html  # nada de Jinja cru
    assert "Corte seletivo" in d.html
    assert "A favor" in d.html  # célula mapeada do valor "favor"
    assert "Cortar 30% da engenharia?" in d.html  # meta.question
    assert d.degraded is False
    assert d.panel_ok == 5 and d.panel_total == 5
    assert "Dissent registrado" not in d.html  # dissent null → seção omitida
    # data = MESMA fonte que rendeu o HTML, exposta pra UI nativa (meta + análise).
    assert d.data is not None
    assert d.data["meta"]["question"] == "Cortar 30% da engenharia?"
    assert d.data["veredito"]["opcao_recomendada"] == "Corte seletivo"


def test_marks_missing_not_confabulated():
    # JSON válido mas sem o veredito → slots viram "não disponível", nunca inventados.
    partial = json.dumps({"contexto_uma_linha": "ctx"}, ensure_ascii=False)
    d = build_deliverable(
        recipe=_recipe(), visual=_visual(), squad=_squad(), challenge="Q",
        member_names=["A"], prior="x", artifacts=_arts(2, 5),
        synth_provider=_Synth(partial),
    )
    assert d is not None
    assert _MISSING in d.html
    assert d.degraded is True  # painel 2/5
    assert any("veredito" in s for s in d.missing_slots)


def test_fallback_on_invalid_json_never_crashes():
    d = build_deliverable(
        recipe=_recipe(), visual=_visual(), squad=_squad(), challenge="Q",
        member_names=["A"], prior="x", artifacts=_arts(5, 5),
        synth_provider=_Synth("isto não é json"),
    )
    assert d is not None  # nunca quebra
    assert _MISSING in d.html
    assert d.degraded is True  # falha de estruturação


class _SectionSynth(LLMProvider):
    """Devolve JSON válido por seção, EXCETO uma que vem quebrada. Como a
    estruturação é POR SEÇÃO, a falha de uma não pode derrubar as outras (o bug
    do all-or-nothing): cada chamada traz uma chave de topo no prompt."""

    def __init__(self, valid: dict, broken_key: str):
        self.valid = valid
        self.broken_key = broken_key

    def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
            on_usage=None):
        # A chamada monolítica antiga pedia TODAS as chaves de uma vez (inclui a
        # quebrada) → no código antigo isto derruba o entregável inteiro (red).
        if f'"{self.broken_key}"' in user:
            return "isto não é json"
        for key, payload in self.valid.items():
            if f'"{key}"' in user:
                return json.dumps({key: payload}, ensure_ascii=False)
        return "{}"


def test_one_broken_section_does_not_collapse_others():
    obj = json.loads(_VALID)
    valid = {k: obj[k] for k in ("contexto_uma_linha", "veredito", "mapa_posicoes")}
    d = build_deliverable(
        recipe=_recipe(), visual=_visual(), squad=_squad(), challenge="Cortar 30% da engenharia?",
        member_names=["Avaliador Crítico", "Estrategista"], prior="registros",
        artifacts=_arts(5, 5), synth_provider=_SectionSynth(valid, broken_key="bastidores"),
    )
    assert d is not None
    # Seções saudáveis sobrevivem mesmo com a 'bastidores' quebrada.
    assert "Corte seletivo" in d.html
    assert d.data["veredito"]["opcao_recomendada"] == "Corte seletivo"
    # Só a seção quebrada cai pra "não disponível" — não o entregável todo.
    assert d.data["bastidores"]["critica_cruzada"] == _MISSING
    # Falha de UMA seção (com painel 5/5 e fases ok) não degrada o readout.
    assert d.degraded is False


# ── Robustez da consolidação: alinhar a injeção do LLM à forma esperada ───────


def test_section_prompt_injects_real_member_names():
    """Os nomes reais das lentes entram no prompt da seção, com instrução de usar
    EXATAMENTE eles — evita o modelo ecoar 'Nome do participante N' do exemplo do
    schema (o que vazava placeholder no entregável). Sem members, não quebra."""
    from engine.deliverable import _section_prompt

    frag = {"bastidores": {"ideias_por_participante": [{"nome": "x", "ideias": ["y"]}]}}
    prompt = _section_prompt(
        "Como reduzir X?", frag, "registros",
        members=["Pesquisador de Design", "Avaliador Crítico"],
    )
    assert "Pesquisador de Design" in prompt
    assert "Avaliador Crítico" in prompt
    assert "Nome do participante" in prompt  # cita o anti-padrão a evitar

    # backward-compat: sem members o prompt ainda monta
    assert "Como reduzir X?" in _section_prompt("Como reduzir X?", frag, "registros")


def test_bastidores_hint_blocks_phase_titles_as_ideas():
    """ideias_por_participante deve trazer ideias reais, nunca títulos de fase/tarefa
    (o vazamento 'Crítica por Pares', 'Ranking de Conceitos', 'Planejar o Teste')."""
    from engine.deliverable import _SECTION_HINTS

    h = _SECTION_HINTS["bastidores"]
    assert "ideias_por_participante" in h
    assert "fase" in h.lower()
    assert "Crítica por Pares" in h or "Planejar o Teste" in h  # cita o anti-padrão real


def test_plano_hint_pins_hypothesis_to_its_field():
    """hipotese_central = a hipótese falsificável (não o_que_medir, nem o placeholder)."""
    from engine.deliverable import _SECTION_HINTS

    h = _SECTION_HINTS["plano"]
    assert "hipotese_central" in h
    assert "o_que_medir" in h
    assert "falsific" in h.lower()


def test_decisao_hint_requires_weighted_total_and_no_dup_rows():
    """Total da matriz = Σ(nota × peso); ideias distintas não podem ter linhas iguais."""
    from engine.deliverable import _SECTION_HINTS

    h = _SECTION_HINTS["decisao"]
    assert "peso" in h
    assert "total" in h.lower()
    assert "idêntic" in h.lower() or "identic" in h.lower()


def test_context_example_hypothesis_is_falsifiable_format_not_placeholder():
    """O exemplo do .context.json deixa de ser o placeholder ecoável e passa a ser o
    FORMATO falsificável (assim, se vazar, ao menos sinaliza a estrutura certa)."""
    ex = load_context_example("library/visual-artifacts/readout-ideation-workshop.html")
    h = ex["plano"]["hipotese_central"]
    assert h != "A hipótese central que o teste do conceito vencedor valida."
    assert "Acreditamos que" in h


def test_coerce_num_tolerant():
    assert _coerce_num(80) == 80
    assert _coerce_num("80") == 80
    assert _coerce_num("80%") == 80
    assert _coerce_num("4,5") == 4.5
    assert _coerce_num("nota 3 de 5") == 3  # primeiro número
    assert _coerce_num("não disponível") is None
    assert _coerce_num(None) is None
    assert _coerce_num(True) is None  # bool nunca vira número


def test_coerce_numeric_strings_in_lists():
    """Número-como-string vira número nos campos que o Jinja testa com 'is number'
    (scatter: impacto/viabilidade; barra: score) + total/peso. As células posicionais
    da matriz ficam como vieram (o front as trata) e não perdem posição."""
    example = {
        "ranking": [{"ideia": "x", "score": 1, "vencedora": True, "impacto": 1, "viabilidade": 1}],
        "criterios": [{"nome": "x", "peso": 1}],
        "matriz": [{"ideia": "x", "vencedora": True, "celulas": [5, 4], "total": 1}],
    }
    value = {
        "ranking": [{"ideia": "A", "score": "42", "vencedora": True, "impacto": "80%", "viabilidade": "65"}],
        "criterios": [{"nome": "Custo", "peso": "3"}],
        "matriz": [{"ideia": "A", "vencedora": True, "celulas": ["5", None, "4"], "total": "42"}],
    }
    out = _coerce(example, value)
    r = out["ranking"][0]
    assert r["score"] == 42 and r["impacto"] == 80 and r["viabilidade"] == 65
    assert r["vencedora"] is True
    assert out["criterios"][0]["peso"] == 3
    assert out["matriz"][0]["total"] == 42
    assert len(out["matriz"][0]["celulas"]) == 3  # célula nula preserva a posição (coluna)


def test_coerce_wraps_single_item_into_list():
    """Item único onde se espera lista é embrulhado, não descartado."""
    example = {"itens": [{"nome": "x", "ideias": ["y"]}]}
    value = {"itens": {"nome": "Ana", "ideias": ["z"]}}
    out = _coerce(example, value)
    assert isinstance(out["itens"], list)
    assert out["itens"][0]["nome"] == "Ana"


def test_coerce_drops_fully_empty_list_items():
    """Itens 100% vazios (toda folha nula) são descartados, não viram linha em branco."""
    example = {"itens": [{"nome": "x", "texto": "y"}]}
    value = {"itens": [{"nome": "Ana", "texto": "ok"}, {"nome": None, "texto": ""}]}
    out = _coerce(example, value)
    assert len(out["itens"]) == 1 and out["itens"][0]["nome"] == "Ana"


def test_no_template_returns_none():
    d = build_deliverable(
        recipe=Recipe(name="X", readout_template=None), visual=None, squad=_squad(), challenge="Q",
        member_names=["A"], prior="x", artifacts=_arts(5, 5), synth_provider=_Synth(_VALID),
    )
    assert d is None  # sem template → chamador cai no markdown


def test_failed_orchestrator_phase_marks_degraded():
    # Uma fase de orquestrador que falhou (phase_ok=False) força degraded, mesmo com
    # o painel de membros completo. Fail loud: o gap não pode ficar invisível.
    arts = [
        PhaseArtifact(
            phase_id="1", name="Enquadramento", primitive="frame-challenge",
            text="_(consolidação indisponível)_", contributors=["Árbitro"],
            contributors_ok=0, contributors_total=0, phase_ok=False,
        )
    ]
    d = build_deliverable(
        recipe=_recipe(), visual=_visual(), squad=_squad(), challenge="Q",
        member_names=["A"], prior="x", artifacts=arts, synth_provider=_Synth(_VALID),
    )
    assert d is not None
    assert d.degraded is True


def test_ideation_html_renders_v2_enrichment():
    """O readout HTML do ideation, componentizado, renderiza o scatter
    impacto×viabilidade e a crítica atribuível por lente (paridade com o front
    nativo, P2-2), e não deixa Jinja cru nem texto de componente compartilhado."""
    rel = "library/visual-artifacts/readout-ideation-workshop.html"
    example = load_context_example(rel)
    d = build_deliverable(
        recipe=Recipe(name="X", readout_template=rel), visual=_visual(rel),
        squad=Squad(name="Inovação", recipe="ideation-workshop", orchestrator_title="Facilitador"),
        challenge="Q?", member_names=["A", "B"], prior="x", artifacts=_arts(5, 5),
        synth_provider=_Synth(json.dumps(example, ensure_ascii=False)),
    )
    assert d is not None
    assert "{{" not in d.html and "{%" not in d.html
    assert "Impacto × viabilidade" in d.html       # bloco de scatter
    assert 'class="pt ' in d.html                   # ponto do scatter posicionado
    assert "A crítica de cada lente" in d.html      # critica_por_participante atribuída


@pytest.mark.parametrize("rel", RECIPE_TEMPLATES.values(), ids=list(RECIPE_TEMPLATES))
def test_all_templates_render_with_own_example(rel):
    """Cada template renderiza com o próprio context.json — pega erro de Jinja
    (loops, `is number`, matemática do score) por receita."""
    example = load_context_example(rel)
    assert example is not None, f"context.json ausente para {rel}"
    d = build_deliverable(
        recipe=Recipe(name="X", readout_template=rel), visual=_visual(rel),
        squad=Squad(name="Time", recipe="r", orchestrator_title="Facilitador"),
        challenge="Desafio de teste?",
        member_names=["A", "B", "C", "D", "E"],
        prior="registros",
        artifacts=_arts(5, 5),
        synth_provider=_Synth(json.dumps(example, ensure_ascii=False)),
    )
    assert d is not None, f"{rel} não renderizou"
    assert "{{" not in d.html and "{%" not in d.html, f"{rel} deixou Jinja cru"
    assert len(d.html) > 1000
    assert d.degraded is False  # exemplo completo, painel 5/5
    # data estruturado exposto pra UI nativa: meta + chaves do próprio exemplo.
    assert isinstance(d.data, dict) and "meta" in d.data, f"{rel} sem data estruturado"
    assert all(k in d.data for k in example), f"{rel} data sem chaves do exemplo"


def test_coerce_drops_schema_hint_echo():
    """Modelo pequeno às vezes copia a instrução do example (hint) como se fosse
    conteúdo. Frase idêntica ao example (≥30 chars) → None (vira _MISSING no
    _normalize); valores curtos tipo enum ("alto") coincidem legitimamente e
    ficam; conteúdo real diferente do hint fica."""
    hint = "Divergências notáveis entre avaliadores nas notas, se houve."
    example = {"nota_discrepancias": hint, "nivel": "alto"}
    ecoado = _coerce(example, {"nota_discrepancias": hint, "nivel": "alto"})
    assert ecoado["nota_discrepancias"] is None
    assert ecoado["nivel"] == "alto"  # enum curto igual ao example é legítimo
    real = _coerce(example, {"nota_discrepancias": "O avaliador técnico divergiu do financeiro no conceito 2.", "nivel": "baixo"})
    assert "divergiu" in real["nota_discrepancias"]
    assert real["nivel"] == "baixo"


# ── XSS: o HTML do readout carrega texto NÃO confiável ───────────────────────


_XSS = '<script>alert("xss")</script>'


def test_pergunta_do_usuario_nao_injeta_html():
    """`meta.question` é texto cru do usuário e sai no <title> e no corpo do readout.
    Sem auto-escape do Jinja, um `<script>` na pergunta vira script executável no HTML
    exportado/embutido (SonarQube python:S5247, hotspot XSS)."""
    d = build_deliverable(
        recipe=_recipe(), visual=_visual(), squad=_squad(),
        challenge=f"Cortar 30%? {_XSS}",
        member_names=["Avaliador Crítico"], prior="registros",
        artifacts=_arts(5, 5), synth_provider=_Synth(_VALID),
    )
    assert d is not None
    assert "<script>" not in d.html
    assert "&lt;script&gt;" in d.html  # escapado, não removido: a pergunta ainda é legível
    # O dado estruturado da UI nativa segue CRU (o React escapa por conta) — o
    # escape é do render HTML, não da fonte.
    assert _XSS in d.data["meta"]["question"]


def test_saida_do_llm_nao_injeta_html():
    """A saída do provider de síntese também não é confiável: prompt injection no
    corpus/desafio faz o modelo devolver markup nos campos analíticos."""
    obj = json.loads(_VALID)
    obj["veredito"]["opcao_recomendada"] = f"Corte seletivo {_XSS}"
    obj["veredito"]["racional"] = "<img src=x onerror=alert(1)>"
    d = build_deliverable(
        recipe=_recipe(), visual=_visual(), squad=_squad(), challenge="Q",
        member_names=["Avaliador Crítico"], prior="registros",
        artifacts=_arts(5, 5), synth_provider=_Synth(json.dumps(obj, ensure_ascii=False)),
    )
    assert d is not None
    assert "<script>" not in d.html
    assert "<img src=x onerror" not in d.html
    assert "&lt;img src=x onerror=alert(1)&gt;" in d.html


def test_nomes_dos_membros_nao_injetam_html():
    """Nomes vêm do catálogo, mas o time é montado por dado de entrada — o macro
    `legend()` os imprime dentro de <span> sem passar por escape próprio."""
    d = build_deliverable(
        recipe=_recipe(), visual=_visual(), squad=_squad(), challenge="Q",
        member_names=[f"Avaliador {_XSS}"], prior="registros",
        artifacts=_arts(5, 5), synth_provider=_Synth(_VALID),
    )
    assert d is not None
    assert "<script>" not in d.html

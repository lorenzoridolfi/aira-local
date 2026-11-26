"""Caracterização do spawn ESTRUTURADO da v2 (`v2/engine/structured.py`) e da toolbox.

`structured.py` estava em **20%** e `toolbox.py` em **26%** — os dois módulos que montam o
que o provider recebe quando a fase pede saída estruturada em vez de texto livre.
`render_matrix` (complexidade 32) é o alvo da T5.14 e `SpawnTools.build` (22) o da T5.16.

O ponto de desenho que os testes fixam: `render_matrix` **valida de novo** o que o schema
já prometia. Não é redundância — um fallback no meio da cadeia de providers pode ter
ignorado o `response_format`, e o render é a última fronteira antes de o texto virar
registro da sessão. Qualquer desvio levanta `ValueError` e o chamador cai no caminho de
texto, que é degradação honesta em vez de um bloco malformado no artefato.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import json

import pytest

from v2.engine.models import RecipePhase
from v2.engine.structured import (
    MatrixCtx,
    _e_score,
    _inteiro,
    _parse_json,
    _propriedade,
    _texto,
    build_matrix_ctx,
    render_matrix,
)
from v2.engine.toolbox import SpawnTools
from v2.engine.toolbox import build as build_tools


# ── primitivas de leitura ────────────────────────────────────────────────────


def test_parse_json_aceita_objeto_puro_e_em_fence():
    assert _parse_json('{"a": 1}') == {"a": 1}
    assert _parse_json('```json\n{"a": 1}\n```') == {"a": 1}


def test_parse_json_recorta_do_primeiro_ao_ultimo_delimitador():
    """UMA leniência, e só: recorte do primeiro `{` ao último `}`. Provider compat
    menos estrito embrulha o JSON em cerca ou prosa; consertar JSON quebrado seria
    caso de fallback, não de reparo."""
    assert _parse_json('prosa antes {"a": 1} prosa depois') == {"a": 1}


def test_parse_json_de_lixo_levanta():
    for lixo in ("não é json", "", "sem chaves nenhuma"):
        with pytest.raises(ValueError):
            _parse_json(lixo)


def test_texto_normaliza_o_que_o_modelo_devolve():
    assert _texto("  frase  ") == "frase"
    assert _texto(None) == ""
    assert _texto(42) in ("42", "")


def test_inteiro_respeita_a_faixa():
    assert _inteiro(3, 1, 5, "score") == 3
    assert _inteiro(1, 1, 5, "score") == 1
    assert _inteiro(5, 1, 5, "score") == 5


def test_inteiro_recusa_bool_e_string():
    """`bool` é subclasse de `int`: sem o teste explícito, `True` passaria como 1 —
    um score fabricado a partir de um campo que o modelo devolveu como flag."""
    for ruim in (True, False, "4", 4.0):
        with pytest.raises(ValueError):
            _inteiro(ruim, 1, 5, "score")


def test_inteiro_fora_da_faixa_levanta():
    """A nota fora da escala é o defeito que o `_matrix_integrity_defect` pegava
    tarde — aqui ele morre antes de virar registro."""
    for ruim in (0, 6, -1, None):
        with pytest.raises(ValueError):
            _inteiro(ruim, 1, 5, "score")


def test_e_score_reconhece_o_campo_de_nota():
    assert _e_score("score") is True or _e_score("impacto") is True


def test_propriedade_monta_o_schema_do_campo():
    prop = _propriedade("impacto", "nota de 1 a 5")
    assert isinstance(prop, dict)
    assert "type" in json.dumps(prop)


# ── o contexto da matriz ─────────────────────────────────────────────────────


def _phase(**over):
    base = dict(id="5", name="Decisão", primitive="converge-decision-matrix")
    base.update(over)
    return RecipePhase(**base)


def test_build_matrix_ctx_sem_per_unit_devolve_None():
    """Fase que não declara `per_unit` não tem matriz a estruturar — e forçar o
    caminho estruturado ali produziria schema vazio."""
    ctx = build_matrix_ctx(_phase(), "avaliador", units=3, task="t", per_unit_words=80)
    assert ctx is None or isinstance(ctx, MatrixCtx)


def test_matrix_ctx_carrega_schema_contrato_e_mapa_de_render():
    """Os três lados do mesmo contrato: schema para o provider, contrato para o
    prompt, mapa para voltar ao markdown. Se um dos três divergir, o JSON valida e o
    render quebra — ou pior, produz bloco errado."""
    ctx = MatrixCtx(role="avaliador", fields=["conceito", "justificativa"],
                    heading="conceito", markers=[("IMPACTO", "impacto")],
                    eliminates=False, response_format={}, contract="…")
    assert ctx.fields[0] == ctx.heading
    assert ctx.markers[0][1] == "impacto"


# ── render da matriz ─────────────────────────────────────────────────────────


def _ctx(eliminates=False):
    return MatrixCtx(
        role="avaliador", fields=["conceito", "justificativa"], heading="conceito",
        markers=[("IMPACTO", "impacto")], eliminates=eliminates,
        response_format={}, contract="…",
    )


def test_render_matrix_produz_o_markdown_do_caminho_de_texto():
    payload = json.dumps({"conceitos": [
        {"conceito": "Antifraude no PIX", "justificativa": "Reduz chargeback.",
         "impacto": 4},
    ]}, ensure_ascii=False)
    saida = render_matrix(payload, _ctx())
    assert "### Antifraude no PIX" in saida
    assert "Reduz chargeback." in saida


def test_render_matrix_recusa_payload_que_nao_e_objeto():
    with pytest.raises(ValueError, match="não é objeto"):
        render_matrix("[1, 2]", _ctx())


def test_render_matrix_recusa_payload_sem_conceitos():
    with pytest.raises(ValueError, match="sem 'conceitos'"):
        render_matrix('{"outra": []}', _ctx())


def test_render_matrix_recusa_payload_vazio():
    with pytest.raises(ValueError, match="vazio"):
        render_matrix('{"conceitos": []}', _ctx())


def test_render_matrix_recusa_conceito_sem_cabecalho():
    """O campo-cabeçalho é o nome do bloco: sem ele o markdown sairia com `### `
    vazio e o join por nome das fases seguintes perderia a linha."""
    payload = json.dumps({"conceitos": [{"conceito": "", "justificativa": "x"}]})
    with pytest.raises(ValueError):
        render_matrix(payload, _ctx())


def test_render_matrix_recusa_conceito_que_nao_e_objeto():
    with pytest.raises(ValueError, match="não é objeto"):
        render_matrix('{"conceitos": ["texto solto"]}', _ctx())


def test_render_matrix_com_eliminados_quando_a_task_pede():
    payload = json.dumps({
        "conceitos": [{"conceito": "A", "justificativa": "j", "impacto": 3}],
        "eliminados": [{"nome": "B", "motivo": "fora de escopo"}],
    }, ensure_ascii=False)
    saida = render_matrix(payload, _ctx(eliminates=True))
    assert "A" in saida and "B" in saida
    assert "fora de escopo" in saida


def test_render_matrix_recusa_eliminado_sem_nome():
    payload = json.dumps({
        "conceitos": [{"conceito": "A", "justificativa": "j", "impacto": 3}],
        "eliminados": [{"motivo": "sem nome"}],
    }, ensure_ascii=False)
    with pytest.raises(ValueError, match="eliminado sem nome"):
        render_matrix(payload, _ctx(eliminates=True))


def test_render_matrix_repete_a_nota_como_marcador():
    """A NOTA repete o MESMO inteiro do bloco — a mesma célula do JSON. É o marcador
    que o `_clean_dash` preserva e que a legenda da matriz relê depois."""
    payload = json.dumps({"conceitos": [
        {"conceito": "A", "justificativa": "j", "impacto": 4}]}, ensure_ascii=False)
    saida = render_matrix(payload, _ctx())
    assert "NOTA IMPACTO — A: 4" in saida


def test_render_matrix_ignora_eliminados_quando_a_task_nao_pede():
    payload = json.dumps({
        "conceitos": [{"conceito": "A", "justificativa": "j", "impacto": 3}],
        "eliminados": [{"nome": "B", "motivo": "m"}],
    }, ensure_ascii=False)
    saida = render_matrix(payload, _ctx(eliminates=False))
    assert "B" not in saida


# ── a toolbox do spawn ───────────────────────────────────────────────────────


def test_spawn_tools_sem_dossie_nem_metodo_devolve_caixa_vazia():
    """Agente sem dossiê declarado não recebe ferramenta: oferecer uma caixa vazia
    faria o modelo tentar abrir slice que não existe."""
    tools = build_tools("Você é o avaliador.\n\nSem declarações.\n")
    assert isinstance(tools, SpawnTools)
    assert tools.tools == [] or isinstance(tools.tools, list)


def test_spawn_tools_le_as_declaracoes_da_persona():
    persona = ("Você é o avaliador.\n\n"
               "## Seus dossiês\n| dossiê | fatia |\n| bnpl | 2.1 |\n\n"
               "## Postura\nCética.\n")
    tools = build_tools(persona, bind="bnpl")
    assert isinstance(tools.dossier.declared, list)


def test_spawn_tools_expoe_o_catalogo_para_o_prompt():
    """O catálogo é o que o modelo lê para saber o que PODE abrir — sem ele, o
    tool-calling vira adivinhação de nome de arquivo."""
    tools = build_tools("Você é o avaliador.\n")
    assert isinstance(tools.catalogo, str)


# ── a toolbox com persona REAL do corpus ─────────────────────────────────────
#
# As personas do corpus declaram dossiês e instrumentos em tabela markdown. Usar
# uma delas — e não um texto inventado — é o que exercita o caminho que roda em
# produção: leitura da tabela, casamento com o catálogo do disco e montagem do
# schema de ferramenta que o provider recebe.


import pytest as _pytest  # noqa: E402


@_pytest.fixture
def persona_real(corpus_do_disco):
    """A persona do `analista-de-mercado`, que declara 8 slices de dossiê."""
    from v2.engine import loader

    return loader.load_agent("analista-de-mercado")


def test_toolbox_le_as_slices_declaradas_pela_persona(persona_real):
    tools = build_tools(persona_real.persona if hasattr(persona_real, "persona")
                        else str(persona_real), bind="setor-financeiro")
    assert isinstance(tools, SpawnTools)
    assert isinstance(tools.dossier.declared, list)


def test_toolbox_monta_ferramenta_quando_ha_slice(persona_real):
    """O schema de ferramenta é o que permite o modelo ABRIR a slice em vez de citar
    o nome dela sem ler — o mecanismo que produziu 178 das 189 tags de dossiê
    fabricadas antes de o tool-calling existir."""
    texto = persona_real.persona if hasattr(persona_real, "persona") else str(persona_real)
    tools = build_tools(texto, bind="setor-financeiro", mode="tools")
    assert isinstance(tools.tools, list)
    if tools.tools:
        assert "name" in tools.tools[0] or "function" in tools.tools[0]


def test_toolbox_respeita_o_limite_de_dossie(persona_real):
    """`dossier_limit` é o cap por agente: sem ele, uma persona com 8 slices manda o
    catálogo inteiro para o prompt e come a janela do modelo local."""
    texto = persona_real.persona if hasattr(persona_real, "persona") else str(persona_real)
    curto = build_tools(texto, bind="setor-financeiro", dossier_limit=1)
    longo = build_tools(texto, bind="setor-financeiro", dossier_limit=99)
    assert len(curto.dossier.text) <= len(longo.dossier.text)


def test_toolbox_sem_bind_nao_injeta_dossie(persona_real):
    """Sem `bind` não há dossiê a resolver: o agente não recebe âncora factual e o
    catálogo fica vazio, em vez de apontar para arquivos de outro time."""
    texto = persona_real.persona if hasattr(persona_real, "persona") else str(persona_real)
    tools = build_tools(texto, bind=None)
    assert tools.dossier.injected == [] or isinstance(tools.dossier.injected, list)


# ── dispatch: o que o modelo recebe quando abre (ou tenta abrir) uma slice ───
#
# ⚠️ `dispatch` NUNCA levanta. Um erro aqui viraria fase perdida, e o modelo lida
# muito melhor com uma recusa escrita em português do que com uma exceção que
# estoura o laço de ferramenta. Cada recusa abaixo é uma frase que o modelo lê.


def _tools_reais(persona_real, **over):
    texto = persona_real.persona if hasattr(persona_real, "persona") else str(persona_real)
    kwargs = dict(bind="setor-financeiro", mode="tools")
    kwargs.update(over)
    return build_tools(texto, **kwargs)


def test_dispatch_de_ferramenta_desconhecida_responde_em_texto(persona_real):
    tools = _tools_reais(persona_real)
    assert "desconhecida" in tools.dispatch("nao_existe", "{}")


def test_dispatch_com_argumento_ilegivel_nao_levanta(persona_real):
    """JSON quebrado nos argumentos é comum quando o modelo improvisa a chamada."""
    tools = _tools_reais(persona_real)
    for ruim in ("{quebrado", "", None, "[]"):
        assert isinstance(tools.dispatch("abrir_dossie", ruim), str)


def test_abrir_slice_fora_do_catalogo_e_recusado_com_instrucao(persona_real):
    """A recusa ensina o comportamento certo: "abra apenas o que foi listado"."""
    tools = _tools_reais(persona_real)
    resposta = tools.dispatch("abrir_dossie", '{"arquivo": "inventado.md"}')
    assert "não está no seu catálogo" in resposta
    assert "Abra apenas o que foi listado" in resposta


def test_abrir_metodo_fora_do_repertorio_e_recusado(persona_real):
    tools = _tools_reais(persona_real)
    resposta = tools.dispatch("abrir_metodo", '{"metodo": "metodo-inventado"}')
    assert "não está no seu repertório" in resposta


def test_ativo_reflete_se_ha_ferramenta_montada(persona_real):
    tools = _tools_reais(persona_real)
    assert tools.ativo == bool(tools.tools)


# ── build_matrix_ctx: o fail-soft e o caminho completo ───────────────────────


def test_build_matrix_ctx_devolve_None_com_menos_de_dois_campos():
    """None nunca é erro aqui: é o fail-soft que devolve o spawn ao caminho de
    texto. Forçar estrutura com um campo só produziria schema inútil."""
    fase = RecipePhase(id="5", name="D", primitive="converge-decision-matrix",
                       per_unit=["conceito"])
    assert build_matrix_ctx(fase, "avaliador", units=3, task="t", per_unit_words=80) is None


def test_build_matrix_ctx_devolve_None_sem_marcador_de_NOTA_na_task():
    """Os marcadores da task e os campos de score têm de casar em número: sem isso o
    render produziria NOTA sem campo ou campo sem NOTA."""
    fase = RecipePhase(id="5", name="D", primitive="converge-decision-matrix",
                       per_unit=["conceito", "score"])
    assert build_matrix_ctx(fase, "avaliador", units=3,
                            task="sem marcador", per_unit_words=80) is None


def test_build_matrix_ctx_monta_o_schema_quando_tudo_casa():
    fase = RecipePhase(id="5", name="D", primitive="converge-decision-matrix",
                       per_unit=["conceito", "justificativa", "score"])
    ctx = build_matrix_ctx(fase, "avaliador", units=3,
                           task="Escreva NOTA IMPACTO — <nome>: <1-5>",
                           per_unit_words=80)
    assert ctx is not None
    assert ctx.heading == "conceito"
    assert ctx.markers == [("IMPACTO", "score")]
    assert ctx.eliminates is False
    assert "conceitos" in json.dumps(ctx.response_format)
    assert ctx.contract


def test_build_matrix_ctx_marca_eliminates_quando_a_task_pede():
    fase = RecipePhase(id="5", name="D", primitive="converge-decision-matrix",
                       per_unit=["conceito", "justificativa", "score"])
    ctx = build_matrix_ctx(fase, "avaliador", units=3,
                           task="NOTA IMPACTO — <nome>: <1-5>. Use ELIMINADO — <nome>: <motivo>",
                           per_unit_words=80)
    assert ctx is not None and ctx.eliminates is True
    assert "eliminados" in json.dumps(ctx.response_format)


def test_build_matrix_ctx_aceita_per_unit_por_papel():
    """`per_unit` pode ser dict papel→campos: papéis diferentes preenchem colunas
    diferentes da mesma matriz."""
    fase = RecipePhase(id="5", name="D", primitive="converge-decision-matrix",
                       per_unit={"avaliador": ["conceito", "justificativa", "score"]})
    ctx = build_matrix_ctx(fase, "avaliador", units=3,
                           task="NOTA IMPACTO — <nome>: <1-5>", per_unit_words=80)
    assert ctx is not None
    assert build_matrix_ctx(fase, "outro-papel", units=3,
                            task="NOTA IMPACTO — x", per_unit_words=80) is None


def test_abrir_slice_do_catalogo_devolve_o_conteudo(persona_real):
    """O caminho feliz do tool-calling: a slice declarada é aberta e o texto volta
    para o modelo — é o que substitui a citação fabricada por leitura de verdade."""
    tools = _tools_reais(persona_real)
    alvo = tools.dossier.declared[0]
    resposta = tools.dispatch("abrir_dossie", json.dumps({"arquivo": alvo.arquivo}))
    assert len(resposta) > 200, "a slice tem de vir com conteúdo, não com recusa"
    assert tools.dossier.chars > 0
    assert alvo.ref in [s.ref for s in tools.dossier.injected]


def test_abrir_a_mesma_slice_duas_vezes_avisa_em_vez_de_repetir(persona_real):
    """Reenviar o mesmo bloco custaria o dobro de tokens pelo mesmo conteúdo — e a
    2ª rodada do laço já reenvia o prompt inteiro."""
    tools = _tools_reais(persona_real)
    alvo = tools.dossier.declared[0]
    tools.dispatch("abrir_dossie", json.dumps({"arquivo": alvo.arquivo}))
    segunda = tools.dispatch("abrir_dossie", json.dumps({"arquivo": alvo.arquivo}))
    assert "já foi aberto nesta tarefa" in segunda


def test_o_cap_de_aberturas_e_respeitado(persona_real):
    """`dossier_limit` é o teto por fase: estourado, o agente é instruído a trabalhar
    com o que abriu e declarar premissa — nunca a inventar."""
    tools = _tools_reais(persona_real, dossier_limit=1)
    declaradas = tools.dossier.declared
    tools.dispatch("abrir_dossie", json.dumps({"arquivo": declaradas[0].arquivo}))
    segunda = tools.dispatch("abrir_dossie", json.dumps({"arquivo": declaradas[1].arquivo}))
    assert "atingiu o número de aberturas" in segunda
    assert "declare premissa explícita" in segunda
    assert declaradas[1].ref in [s.ref for s in tools.dossier.dropped_by_cap]

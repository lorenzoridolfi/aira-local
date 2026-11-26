"""Caracterização da coerção e da extração de JSON do entregável da v2.

`v2/engine/deliverable.py` está em **11% de cobertura** e é o maior arquivo do serviço
(1.949 ncloc, 90 funções). Este arquivo cobre a camada de baixo: o que transforma a
resposta crua do modelo no dicionário que o template Jinja consome.

⭐ **A v1 já tinha esta suíte.** `tests/test_deliverable.py` exercita `_coerce`,
`_coerce_num` e `_extract_json` com os mesmos nomes de função — a v2 é uma bifurcação e
21 nomes são comuns aos dois módulos. Os casos abaixo saíram de lá e foram conferidos
contra a v2, que **não** se comporta igual em tudo: onde diverge, o teste registra a
divergência em vez de escondê-la.

Todos são de caracterização — passam contra o código como ele está hoje, para que a
decomposição dos `S3776` (Fase E) tenha rede.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import pytest

from v2.engine.deliverable import _MISSING, _coerce, _coerce_num, _extract_json


# ── _coerce_num: número tolerante ────────────────────────────────────────────


def test_coerce_num_aceita_as_formas_que_o_modelo_devolve():
    assert _coerce_num(80) == 80
    assert _coerce_num("80") == 80
    assert _coerce_num("80%") == 80
    assert _coerce_num("4,5") == 4.5
    assert _coerce_num("nota 3 de 5") == 3  # o PRIMEIRO número


def test_coerce_num_recusa_o_que_nao_e_numero():
    assert _coerce_num(_MISSING) is None
    assert _coerce_num("não disponível") is None
    assert _coerce_num(None) is None
    assert _coerce_num("") is None
    assert _coerce_num("sem número aqui") is None


def test_coerce_num_nunca_aceita_bool():
    """`True` é `int` em Python. Deixar passar viraria score 1 num campo numérico."""
    assert _coerce_num(True) is None
    assert _coerce_num(False) is None


# ── _extract_json: a resposta crua vira dict ─────────────────────────────────


def test_extract_json_le_json_puro():
    assert _extract_json('{"a": 1}') == {"a": 1}


def test_extract_json_le_json_em_fence():
    """O modelo devolve com ```json à frente mais vezes do que sem."""
    assert _extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert _extract_json('```\n{"a": 1}\n```') == {"a": 1}


def test_extract_json_le_json_cercado_de_prosa():
    assert _extract_json('Segue o resultado:\n{"a": 1}\nEspero ter ajudado.') == {"a": 1}


def test_extract_json_le_json_SEGUIDO_de_prosa():
    """O ramo do `except` do caminho estruturado, que o teste acima não alcança.

    Com prosa ANTES, `s.startswith("{")` é falso e o parser vai direto para a
    varredura. Com prosa DEPOIS, ele tenta o caminho estruturado primeiro,
    `_loads_lenient` levanta `JSONDecodeError` e o `except` cai na varredura —
    é esse tombo que precisa continuar sendo capturado.

    ⚠️ O `except` lista só `ValueError` porque `json.JSONDecodeError` **deriva**
    dele (`python:S5713`). Este teste é o que impede que um aperto futuro para
    `except json.JSONDecodeError` passe despercebido: `_loads_lenient` também
    levanta `ValueError` puro em outros caminhos.
    """
    assert _extract_json('{"a": 1}\nEspero ter ajudado.') == {"a": 1}


def test_extract_json_LEVANTA_no_lixo_e_quem_chama_e_que_degrada():
    """⚠️ Caracterização de uma escolha de desenho, não de um acerto óbvio: esta função
    **levanta**. Quem degrada para o fallback markdown é o chamador, não ela.

    A mensagem distingue os dois modos de falha, e isso é útil no log: "sem JSON"
    (o modelo respondeu prosa) é problema de prompt; "não balanceado" (começou e não
    fechou) é truncamento por teto de tokens. Idêntico à v1, conferido."""
    for lixo in ("desculpe, não consegui", ""):
        with pytest.raises(ValueError, match="sem JSON"):
            _extract_json(lixo)
    with pytest.raises(ValueError, match="não balanceado"):
        _extract_json("{quebrado")


# ── _coerce: o exemplo é o contrato ──────────────────────────────────────────


def test_coerce_converte_numero_como_string_nos_campos_numericos():
    """O Jinja testa `is number` no scatter (impacto/viabilidade) e na barra (score).
    String ali some do gráfico sem erro nenhum — o pior tipo de defeito."""
    example = {
        "ranking": [{"ideia": "x", "score": 1, "vencedora": True,
                     "impacto": 1, "viabilidade": 1}],
        "criterios": [{"nome": "x", "peso": 1}],
    }
    value = {
        "ranking": [{"ideia": "A", "score": "42", "vencedora": True,
                     "impacto": "80%", "viabilidade": "65"}],
        "criterios": [{"nome": "Custo", "peso": "3"}],
    }
    out = _coerce(example, value)
    r = out["ranking"][0]
    assert (r["score"], r["impacto"], r["viabilidade"]) == (42, 80, 65)
    assert r["vencedora"] is True
    assert out["criterios"][0]["peso"] == 3


def test_coerce_embrulha_item_unico_em_lista():
    """Item único onde se espera lista é embrulhado, não descartado."""
    example = {"itens": [{"nome": "x", "ideias": ["y"]}]}
    out = _coerce(example, {"itens": {"nome": "Ana", "ideias": ["z"]}})
    assert isinstance(out["itens"], list)
    assert out["itens"][0]["nome"] == "Ana"


def test_coerce_descarta_item_totalmente_vazio():
    """Item com toda folha nula viraria linha em branco no entregável."""
    example = {"itens": [{"nome": "x", "texto": "y"}]}
    out = _coerce(example, {"itens": [{"nome": "Ana", "texto": "ok"},
                                      {"nome": None, "texto": ""}]})
    assert len(out["itens"]) == 1
    assert out["itens"][0]["nome"] == "Ana"


def test_coerce_deixa_faltante_como_None_e_nao_confabula():
    """Campo ausente vira `None`, nunca texto inventado.

    ⚠️ O rótulo `_MISSING` ("não disponível") NÃO é aplicado aqui — ele entra mais
    acima, na projeção que o template consome. `_coerce` só se recusa a preencher.
    A distinção importa: quem procurar "não disponível" na saída desta função não vai
    achar, e isso não é defeito."""
    example = {"titulo": "x", "resumo": "y"}
    out = _coerce(example, {"titulo": "Real"})
    assert out["titulo"] == "Real"
    assert out["resumo"] is None
    assert _MISSING == "não disponível"


def test_coerce_preserva_posicao_de_celula_nula():
    """Célula nula na matriz é COLUNA: descartá-la desalinharia a linha inteira."""
    example = {"matriz": [{"ideia": "x", "celulas": [5, 4], "total": 1}]}
    out = _coerce(example, {"matriz": [{"ideia": "A", "celulas": ["5", None, "4"],
                                        "total": "42"}]})
    assert len(out["matriz"][0]["celulas"]) == 3
    assert out["matriz"][0]["total"] == 42


def test_coerce_aceita_valor_vazio_sem_quebrar():
    example = {"a": "x", "b": [{"c": "y"}]}
    assert _coerce(example, {}) is not None
    assert _coerce(example, None) is not None


@pytest.mark.parametrize("bruto", ["texto", 42, 4.5, True, None, [], {}])
def test_coerce_nunca_levanta_seja_qual_for_o_tipo(bruto):
    """Blindagem: o custo de LLM já foi pago quando esta função roda."""
    _coerce({"campo": "exemplo"}, bruto)
    _coerce({"lista": ["exemplo"]}, bruto)
    _coerce("exemplo", bruto)

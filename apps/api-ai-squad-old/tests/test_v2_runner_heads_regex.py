"""Caracterização das quatro regex de cabeçalho/comentário do runner da v2 (`S5852`).

Quatro dos 22 hotspots. Todas têm a mesma forma de risco: `(.+?)` (ou `.*?`) seguido de
`[ \\t]*$`, em busca parcial sobre artefato escrito por LLM — duas repetições que casam o
mesmo espaço, o que dá tempo quadrático em entrada adversa.

A equivalência velha × nova foi conferida sobre 16 entradas antes de o código entrar: a
única divergência é título de **500 caracteres**, que o teto de 400 recusa de propósito
(ver `test_o_teto_do_titulo_recusa_o_que_nao_e_titulo`).

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import time

from v2.engine.runner import (
    _HTML_COMMENT_RE,
    _LENS_HEAD_RE,
    _SECTION_HEAD_RE,
    _UNIT_HEAD_RE,
)


def test_unit_head_colhe_os_titulos_de_unidade():
    texto = "### Unidade A\ncorpo\n### Unidade B\noutro\n"
    assert _UNIT_HEAD_RE.findall(texto) == ["Unidade A", "Unidade B"]


def test_unit_head_apara_espaco_e_tab_a_direita():
    assert _UNIT_HEAD_RE.findall("###\tTítulo com tab\t \n") == ["Título com tab"]


def test_unit_head_exige_separador_depois_dos_hashes():
    assert _UNIT_HEAD_RE.findall("###SemEspaco\n") == []


def test_section_head_nao_casa_o_nivel_de_unidade():
    """`##` e `###` são níveis distintos e o motor depende disso para separar seção de
    unidade. `(?m)^##[ \\t]` casa o `###`? Não: o terceiro `#` não é espaço nem tab."""
    assert _SECTION_HEAD_RE.findall("## Seção\n### Unidade\n") == ["Seção"]


def test_lens_head_extrai_o_slug_entre_parenteses():
    assert _LENS_HEAD_RE.match("### Lente do cliente (cliente)").group(1) == "cliente"
    assert _LENS_HEAD_RE.match("### Lente (a-b_c9)").group(1) == "a-b_c9"


def test_lens_head_recusa_o_que_nao_e_slug():
    assert _LENS_HEAD_RE.match("### Sem parenteses") is None
    assert _LENS_HEAD_RE.match("### Titulo (MAIUSCULO)") is None
    assert _LENS_HEAD_RE.match("### x (y) extra") is None


def test_html_comment_some_com_a_linha():
    assert _HTML_COMMENT_RE.sub("", "  <!-- nota -->\ncorpo") == "corpo"


def test_html_comment_atravessa_multiplas_linhas():
    """O `DOTALL` é o que faz o comentário de bloco sair inteiro."""
    assert _HTML_COMMENT_RE.sub("", "<!--\nmulti\nlinha\n-->fim") == "fim"


def test_html_comment_remove_todos_da_linha():
    assert _HTML_COMMENT_RE.sub("", "<!-- a --> <!-- b -->") == ""


def test_o_teto_do_titulo_recusa_o_que_nao_e_titulo():
    """O preço do teto, explícito. 400 caracteres é ~5× a frase longa mais longa; o que
    passa disso não é cabeçalho, é prosa que começou com `###`.

    O efeito de estourar é benigno e desejável: a linha deixa de ser reconhecida como
    unidade, em vez de virar um 'título' de meio parágrafo."""
    assert _UNIT_HEAD_RE.findall("### " + "T" * 400 + "\n") == ["T" * 400]
    assert _UNIT_HEAD_RE.findall("### " + "T" * 500 + "\n") == []


def test_nenhuma_das_quatro_trava_em_entrada_adversa():
    adversa = " " * 20000 + "fim"
    inicio = time.perf_counter()
    for rx in (_UNIT_HEAD_RE, _SECTION_HEAD_RE, _LENS_HEAD_RE, _HTML_COMMENT_RE):
        rx.findall(adversa)
        rx.sub("", adversa)
    assert time.perf_counter() - inicio < 2.0

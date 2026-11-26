"""Caracterização das seis últimas regex do inventário `python:S5852` da v2.

Fecha o inventário de 22 hotspots: dossiê (2), rubrica da verificação (2 — que eram a
MESMA regex copiada em duas funções), métodos (1) e nota da matriz (1).

Todas seguem a forma já vista nas outras tarefas da fase: repetição ilimitada seguida de
padrão que pode falhar, em busca parcial sobre texto externo (dossiê, receita, saída de
LLM). A equivalência velha × nova foi conferida sobre 20 entradas antes de o código
entrar; a única divergência é nome de dimensão com 250 caracteres, acima do teto de 200 —
ver `test_o_teto_do_nome_de_dimensao`.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import time

from v2.engine.dossier import _HTML_COMMENT, _TITULO_RE
from v2.engine.methods import _USADO_RE
from v2.engine.structured import _NOTA_LABEL_RE
from v2.engine.verification import _LINHA_DE_RUBRICA_RE


# ── dossiê ───────────────────────────────────────────────────────────────────


def test_dossier_remove_comentario_de_uma_linha_e_de_bloco():
    assert _HTML_COMMENT.sub("", "  <!-- nota -->\ncorpo") == "corpo"
    assert _HTML_COMMENT.sub("", "<!--\na\nb\n-->fim") == "fim"


def test_dossier_titulo_e_o_primeiro_h1():
    assert _TITULO_RE.findall("# Título do dossiê\ntexto\n# Outro\n") == [
        "Título do dossiê", "Outro",
    ]


def test_dossier_titulo_exige_espaco_e_apara_bordas():
    assert _TITULO_RE.findall("#SemEspaco\n") == []
    assert _TITULO_RE.findall("#  Espaços  \n") == ["Espaços"]


# ── métodos ──────────────────────────────────────────────────────────────────


def test_metodo_usado_colhe_o_valor():
    assert _USADO_RE.findall("método-usado: jobs-to-be-done\n") == ["jobs-to-be-done"]


def test_metodo_usado_tolera_caixa_acento_e_espaco():
    """`m[ée]todo` + IGNORECASE: o modelo escreve dos dois jeitos."""
    assert _USADO_RE.findall("  Metodo-usado :  JTBD  \n") == ["JTBD"]


def test_metodo_usado_sem_valor_nao_casa():
    assert _USADO_RE.findall("metodo-usado:\n") == []


# ── nota da matriz ───────────────────────────────────────────────────────────


def test_nota_label_colhe_o_rotulo_ate_o_travessao():
    assert _NOTA_LABEL_RE.findall("NOTA Aderência — o resto") == ["Aderência"]
    assert _NOTA_LABEL_RE.findall("NOTA  X  — y") == ["X"]


def test_nota_sem_rotulo_nao_casa():
    assert _NOTA_LABEL_RE.findall("NOTA — sem rotulo") == []


# ── rubrica da verificação ───────────────────────────────────────────────────


def test_linha_de_rubrica_extrai_dimensao_e_severidade():
    m = _LINHA_DE_RUBRICA_RE.match("| Aderência ao briefing | descrição longa | alta |")
    assert m.groups() == ("Aderência ao briefing", "alta")


def test_linha_de_rubrica_ignora_caixa_da_severidade():
    assert _LINHA_DE_RUBRICA_RE.match("| X | y | MÉDIA |").group(2) == "MÉDIA"


def test_linha_de_rubrica_recusa_linha_incompleta():
    assert _LINHA_DE_RUBRICA_RE.match("| so duas | colunas |") is None


def test_a_regex_da_rubrica_e_UMA_so():
    """Ela estava inline, idêntica, em `_severidade_das_dimensoes` e em
    `_dimensoes_da_rubrica`. Duas cópias que teriam de mudar juntas — e este teste é o
    que impede a terceira."""
    import inspect

    from v2.engine import verification

    fonte = inspect.getsource(verification)
    assert fonte.count("alta|m[ée]dia|baixa") == 1


def test_o_teto_do_nome_de_dimensao():
    """O preço do teto: nome de dimensão acima de 200 caracteres deixa de ser lido.

    As dimensões reais têm três ou quatro palavras ("Aderência ao briefing"). O efeito de
    estourar é a linha não virar dimensão — o gate perde uma régua, não quebra."""
    assert _LINHA_DE_RUBRICA_RE.match("| " + "d" * 200 + " | x | alta |") is not None
    assert _LINHA_DE_RUBRICA_RE.match("| " + "d" * 250 + " | x | alta |") is None


def test_nenhuma_das_seis_trava_em_entrada_adversa():
    adversa = " " * 20000 + "fim"
    inicio = time.perf_counter()
    for rx in (_HTML_COMMENT, _TITULO_RE, _USADO_RE, _NOTA_LABEL_RE, _LINHA_DE_RUBRICA_RE):
        rx.findall(adversa)
        rx.sub("", adversa)
    assert time.perf_counter() - inicio < 2.0

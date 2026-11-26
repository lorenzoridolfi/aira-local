"""Caracterização da higiene de proveniência — `_clean_refs`, na v1 e na v2.

As três regex do topo de `engine/deliverable.py` e as três gêmeas de
`v2/engine/deliverable.py` são o mesmo bloco nos dois motores, e os seis hotspots
`python:S5852` (backtracking potencialmente polinomial, categoria `dos`) caem em cima
delas. A entrada dessas regex é **texto produzido por LLM a partir de prompt do usuário** —
é a superfície onde uma regex patológica vira worker travado.

Estes testes fixam o comportamento ANTES de qualquer reescrita, nos dois módulos ao mesmo
tempo. É o que permite trocar quantificador ilimitado por quantificador limitado sem
descobrir depois, em produção, que o entregável perdeu uma tag.

⚠️ ACHADO REGISTRADO AQUI: na v2, `_PREMISSA_TAG_RE` é definida DUAS vezes no mesmo módulo
(linha 66 e linha 988). A segunda vence — `_clean_refs` resolve o global na hora da
chamada. Ver `test_v2_premissa_tag_re_e_redefinida_no_modulo`, que documenta a diferença
observável em vez de deixá-la latente.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import pytest

from engine.deliverable import _clean_refs as clean_v1
from v2.engine.deliverable import _clean_refs as clean_v2

AMBOS = pytest.mark.parametrize("clean", [clean_v1, clean_v2], ids=["v1", "v2"])


@AMBOS
def test_apaga_a_tag_de_fonte_com_o_espaco_a_esquerda(clean):
    assert clean("O mercado cresce [fonte: setor-financeiro/x.md].") == "O mercado cresce."


@AMBOS
def test_apaga_varias_tags_de_fonte_na_mesma_frase(clean):
    entrada = "A [fonte: a/1.md] e B [fonte: b/2.md] convergem."
    assert clean(entrada) == "A e B convergem."


@AMBOS
def test_tag_de_fonte_vazia_tambem_sai(clean):
    assert clean("Texto [fonte:] final.") == "Texto final."


@AMBOS
def test_premissa_vira_parentese_de_prosa(clean):
    assert clean("Crescimento de 12% [premissa: CAGR do setor].") == (
        "Crescimento de 12% (premissa: CAGR do setor)."
    )


@AMBOS
def test_premissa_tem_o_conteudo_aparado(clean):
    assert clean("X [premissa:   folga   ] Y") == "X (premissa: folga) Y"


@AMBOS
def test_espaco_orfao_antes_de_pontuacao_some(clean):
    assert clean("frase   , e outra   ; fim   .") == "frase, e outra; fim."


@AMBOS
def test_espaco_orfao_atravessa_quebra_de_linha(clean):
    """`\\s+` inclui `\\n` — é o que faz a tag no fim da linha não deixar órfã a
    pontuação da linha seguinte."""
    assert clean("fim da linha\n  . ponto") == "fim da linha. ponto"


@AMBOS
def test_espacos_internos_colapsam_para_um(clean):
    assert clean("a     b\t\tc") == "a b c"


@AMBOS
def test_valor_nao_string_passa_intacto(clean):
    assert clean(42) == 42
    assert clean(None) is None
    assert clean(["x"]) == ["x"]


@AMBOS
def test_texto_sem_tag_nenhuma_so_perde_as_bordas(clean):
    assert clean("  já estava limpo  ") == "já estava limpo"


@AMBOS
def test_entrada_patologica_termina_em_tempo_sensato(clean):
    """A prova da razão de ser dos hotspots: sequência longa de espaço que NÃO é seguida
    de tag nem de pontuação é o pior caso de backtracking do `\\s*`/`\\s+`.

    Não é benchmark — não afirma complexidade. Afirma que 20 mil espaços não travam o
    processo, que é o que o `dos` do S5852 teme. Se uma reescrita futura quebrar isto, o
    teste falha por timeout do próprio runner, não por asserção frágil."""
    assert clean(" " * 20000 + "fim") == "fim"
    assert clean("a" + " " * 20000 + "[fonte: x]") == "a"


@AMBOS
def test_o_teto_do_quantificador_e_folgado_e_falha_benigna(clean):
    """O preço do teto, explícito: estourá-lo NÃO levanta erro — só deixa de limpar.

    20 é o teto do espaço órfão. Com 20 espaços antes da vírgula o resultado é o de
    sempre. Com 25, sobram 5 espaços, que o colapso final reduz a um — a saída fica
    `frase ,` em vez de `frase,`. É entrada que nenhum LLM produz, e o custo de tratá-la
    seria voltar ao quantificador ilimitado que levava 6,5 s."""
    assert clean("frase" + " " * 20 + ", fim") == "frase, fim"
    assert clean("frase" + " " * 25 + ", fim") == "frase , fim"

    # Mesma lógica no teto da tag de fonte: 2000 chars de conteúdo ainda limpam.
    assert clean("A [fonte: " + "x" * 1990 + "] B") == "A B"


def test_v2_premissa_tag_re_e_redefinida_no_modulo():
    """⚠️ Defeito latente, documentado e não corrigido nesta onda.

    `v2/engine/deliverable.py` declara `_PREMISSA_TAG_RE` na linha 66 (`[^\\]]*`, sem
    flag) e outra vez na linha 988 (`[^\\]]+`, `IGNORECASE`). A segunda vence, porque
    `_clean_refs` resolve o global na hora da chamada — a primeira definição é código
    morto que parece vivo.

    A diferença observável está abaixo: `[premissa: ]` vazia. Na v1 vira `(premissa: )`;
    na v2 fica intacta, porque o `+` exige ao menos um caractere. Corrigir isso é mudança
    de comportamento do entregável e não cabe numa onda de qualidade — fica registrado
    para virar tarefa própria."""
    assert clean_v1("X [premissa:] Y") == "X (premissa: ) Y"
    assert clean_v2("X [premissa:] Y") == "X [premissa:] Y"

    # E a segunda definição traz IGNORECASE, que a primeira não tinha:
    assert clean_v2("X [PREMISSA: caixa alta] Y") == "X (premissa: caixa alta) Y"
    assert clean_v1("X [PREMISSA: caixa alta] Y") == "X [PREMISSA: caixa alta] Y"

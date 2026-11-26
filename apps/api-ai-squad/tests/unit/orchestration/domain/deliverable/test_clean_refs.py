"""Parity port of the v2 half of the legacy ``tests/test_clean_refs_regex.py`` (W2, DLV-05).

The Jinja filter ``clean_refs`` as a plain function, including quirk 1 (``pesquisa.md`` §3):
the effective ``_PREMISSA_TAG_RE`` is the legacy D:1175 one (``{1,2000}`` + ``IGNORECASE``).
"""

from app.modules.orchestration.domain.deliverable.filtros import clean_refs


def test_apaga_a_tag_de_fonte_com_o_espaco_a_esquerda() -> None:
    assert clean_refs("O mercado cresce [fonte: setor-financeiro/x.md].") == "O mercado cresce."


def test_apaga_varias_tags_de_fonte_na_mesma_frase() -> None:
    assert clean_refs("A [fonte: a/1.md] e B [fonte: b/2.md] convergem.") == "A e B convergem."


def test_tag_de_fonte_vazia_tambem_sai() -> None:
    assert clean_refs("Texto [fonte:] final.") == "Texto final."


def test_premissa_vira_parentese_de_prosa() -> None:
    assert clean_refs("Crescimento de 12% [premissa: CAGR do setor].") == (
        "Crescimento de 12% (premissa: CAGR do setor)."
    )


def test_premissa_tem_o_conteudo_aparado() -> None:
    assert clean_refs("X [premissa:   folga   ] Y") == "X (premissa: folga) Y"


def test_espaco_orfao_antes_de_pontuacao_some() -> None:
    assert clean_refs("frase   , e outra   ; fim   .") == "frase, e outra; fim."


def test_espaco_orfao_atravessa_quebra_de_linha() -> None:
    assert clean_refs("fim da linha\n  . ponto") == "fim da linha. ponto"


def test_espacos_internos_colapsam_para_um() -> None:
    assert clean_refs("a     b\t\tc") == "a b c"


def test_valor_nao_string_passa_intacto() -> None:
    assert clean_refs(42) == 42
    assert clean_refs(None) is None
    assert clean_refs(["x"]) == ["x"]


def test_texto_sem_tag_nenhuma_so_perde_as_bordas() -> None:
    assert clean_refs("  já estava limpo  ") == "já estava limpo"


def test_entrada_patologica_termina_em_tempo_sensato() -> None:
    assert clean_refs(" " * 20000 + "fim") == "fim"
    assert clean_refs("a" + " " * 20000 + "[fonte: x]") == "a"


def test_o_teto_do_quantificador_e_folgado_e_falha_benigna() -> None:
    assert clean_refs("frase" + " " * 20 + ", fim") == "frase, fim"
    assert clean_refs("frase" + " " * 25 + ", fim") == "frase , fim"
    assert clean_refs("A [fonte: " + "x" * 1990 + "] B") == "A B"


def test_v2_premissa_tag_re_e_redefinida_no_modulo() -> None:
    """Quirk 1, kept: the D:1175 definition wins — empty premise stays, IGNORECASE converts."""
    assert clean_refs("X [premissa:] Y") == "X [premissa:] Y"
    assert clean_refs("X [PREMISSA: caixa alta] Y") == "X (premissa: caixa alta) Y"

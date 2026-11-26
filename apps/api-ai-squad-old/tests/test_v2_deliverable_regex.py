"""Caracterização das seis regex de parsing do entregável da v2 (`python:S5852`).

São seis dos 22 hotspots: legenda de cluster (2), premissa e cadeia de sizing (2), tag de
fonte (1) e separador de título (1). Todas leem **texto produzido por LLM** — a superfície
onde uma regex com backtracking patológico vira worker travado, e não curiosidade.

Estes testes fixam o que cada uma casa. A troca de quantificador ilimitado por
quantificador limitado foi conferida ANTES de entrar, comparando velha × nova sobre um
corpus de 26 entradas: **zero divergência**. Aqui a prova vira suíte, executável a cada
gate.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import time

from v2.engine.deliverable import (
    _CADEIA_SPLIT_RE,
    _FONTE_TAG_RE,
    _LEGEND_HEAD_ID_RE,
    _LEGEND_HEAD_RE,
    _PREMISSA_TAG_RE,
    _SEPARADOR_DE_TITULO,
)


# ── legenda de cluster ───────────────────────────────────────────────────────


def test_legend_head_captura_nivel_e_titulo():
    m = _LEGEND_HEAD_RE.match("## Grupos de oportunidade")
    assert m.groups() == ("##", "Grupos de oportunidade")


def test_legend_head_apara_o_espaco_a_direita():
    """O `\\s{0,20}$` no fim é o que faz o título não vir com cauda de espaço."""
    m = _LEGEND_HEAD_RE.match("#### Título com  espaços  ")
    assert m.group(2) == "Título com  espaços"


def test_legend_head_exige_espaco_depois_do_hash():
    assert _LEGEND_HEAD_RE.match("##SemEspaco") is None


def test_legend_head_id_separa_id_de_titulo():
    assert _LEGEND_HEAD_ID_RE.match("G2, Antifraude no PIX").groups() == (
        "2", "Antifraude no PIX",
    )
    assert _LEGEND_HEAD_ID_RE.match("G12 — Onboarding digital").groups() == (
        "12", "Onboarding digital",
    )
    assert _LEGEND_HEAD_ID_RE.match("G3: Crédito B2B").groups() == ("3", "Crédito B2B")


def test_legend_head_id_ignora_linha_sem_id():
    assert _LEGEND_HEAD_ID_RE.match("Antifraude no PIX") is None


# ── premissa e cadeia de sizing ──────────────────────────────────────────────


def test_premissa_tag_colhe_o_conteudo():
    assert _PREMISSA_TAG_RE.findall("Cresce 12% [premissa: CAGR 8% x 3 anos] ao ano") == [
        "CAGR 8% x 3 anos",
    ]


def test_premissa_tag_ignora_caixa():
    assert _PREMISSA_TAG_RE.findall("[PREMISSA: caixa alta]") == ["caixa alta"]


def test_premissa_tag_vazia_nao_casa():
    """`{1,2000}` preserva o `+` de antes: tag sem conteúdo não é premissa."""
    assert _PREMISSA_TAG_RE.findall("[premissa:]") == []


def test_cadeia_split_quebra_a_multiplicacao():
    assert _CADEIA_SPLIT_RE.split("1.000 x R$ 50 × 12") == ["1.000", "R$ 50", "12"]
    assert _CADEIA_SPLIT_RE.split("10×20") == ["10", "20"]


# ── tag de fonte ─────────────────────────────────────────────────────────────


def test_fonte_tag_colhe_todas_as_fontes():
    texto = "Base [fonte: setor-financeiro/bnpl.md] e [fonte: x] fim"
    assert _FONTE_TAG_RE.findall(texto) == ["setor-financeiro/bnpl.md", "x"]


def test_fonte_tag_ignora_caixa_e_recusa_vazia():
    assert _FONTE_TAG_RE.findall("[FONTE: A]") == ["A"]
    assert _FONTE_TAG_RE.findall("[fonte:]") == []


# ── separador de título ──────────────────────────────────────────────────────


def test_separador_de_titulo_aceita_travessao_meia_risca_e_hifen():
    for titulo, esperado in [
        ("Antifraude — a fatia do PIX", ["Antifraude", "a fatia do PIX"]),
        ("Onboarding – digital", ["Onboarding", "digital"]),
        ("Titulo - com hifen", ["Titulo", "com hifen"]),
    ]:
        assert _SEPARADOR_DE_TITULO.split(titulo, maxsplit=1) == esperado


def test_separador_de_titulo_exige_espaco_dos_dois_lados():
    """`e-commerce` não é título com separador — é palavra hifenizada."""
    assert _SEPARADOR_DE_TITULO.split("e-commerce B2B", maxsplit=1) == ["e-commerce B2B"]


# ── o motivo de tudo: a entrada adversa ──────────────────────────────────────


def test_nenhuma_das_seis_trava_em_entrada_adversa():
    """20 mil espaços sem o que casar depois. Com quantificador ilimitado este é o
    formato que leva as `\\s*` a tempo quadrático; com teto, é instantâneo.

    O limite de 2 s é folgado de propósito — não afirma complexidade, só recusa a
    ordem de grandeza de segundos que a versão anterior tinha em regex irmã (medido:
    6,5 s no `_ESPACO_ORFAO_RE`)."""
    adversa = " " * 20000 + "fim"
    inicio = time.perf_counter()
    for rx in (
        _LEGEND_HEAD_RE, _LEGEND_HEAD_ID_RE, _PREMISSA_TAG_RE,
        _CADEIA_SPLIT_RE, _FONTE_TAG_RE, _SEPARADOR_DE_TITULO,
    ):
        rx.search(adversa)
        rx.findall(adversa)
    assert time.perf_counter() - inicio < 2.0

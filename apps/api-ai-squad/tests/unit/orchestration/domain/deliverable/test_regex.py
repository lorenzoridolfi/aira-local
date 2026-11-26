"""Parity port of the legacy regex suites (``python:S5852``) that live in the W2 scope (DLV-05).

- ``tests/test_v2_deliverable_regex.py`` — the six parsing regexes of the deliverable;
- ``tests/test_v2_regex_restantes.py`` — its v2 ``verification`` part (the rubric row regex)
  and the dossier title regex (``fontes.TITULO_RE``, used to build the chip labels). The
  method/NOTA/HTML-comment regexes of that file belong to other modules and stay out.
"""

import inspect
import time

from app.modules.orchestration.domain.deliverable import veredito
from app.modules.orchestration.domain.deliverable.comum import FONTE_TAG_RE, PREMISSA_TAG_RE
from app.modules.orchestration.domain.deliverable.dentes import CADEIA_SPLIT_RE
from app.modules.orchestration.domain.deliverable.fontes import SEPARADOR_DE_TITULO, TITULO_RE
from app.modules.orchestration.domain.deliverable.legenda import LEGEND_HEAD_ID_RE, LEGEND_HEAD_RE
from app.modules.orchestration.domain.deliverable.veredito import LINHA_DE_RUBRICA_RE

# ── cluster legend ───────────────────────────────────────────────────────────


def test_legend_head_captura_nivel_e_titulo() -> None:
    m = LEGEND_HEAD_RE.match("## Grupos de oportunidade")
    assert m is not None
    assert m.groups() == ("##", "Grupos de oportunidade")


def test_legend_head_apara_o_espaco_a_direita() -> None:
    m = LEGEND_HEAD_RE.match("#### Título com  espaços  ")
    assert m is not None
    assert m.group(2) == "Título com  espaços"


def test_legend_head_exige_espaco_depois_do_hash() -> None:
    assert LEGEND_HEAD_RE.match("##SemEspaco") is None


def test_legend_head_id_separa_id_de_titulo() -> None:
    casos = {
        "G2, Antifraude no PIX": ("2", "Antifraude no PIX"),
        "G12 — Onboarding digital": ("12", "Onboarding digital"),
        "G3: Crédito B2B": ("3", "Crédito B2B"),
    }
    for entrada, esperado in casos.items():
        m = LEGEND_HEAD_ID_RE.match(entrada)
        assert m is not None
        assert m.groups() == esperado


def test_legend_head_id_ignora_linha_sem_id() -> None:
    assert LEGEND_HEAD_ID_RE.match("Antifraude no PIX") is None


# ── premise and sizing chain ─────────────────────────────────────────────────


def test_premissa_tag_colhe_o_conteudo() -> None:
    assert PREMISSA_TAG_RE.findall("Cresce 12% [premissa: CAGR 8% x 3 anos] ao ano") == [
        "CAGR 8% x 3 anos"
    ]


def test_premissa_tag_ignora_caixa() -> None:
    assert PREMISSA_TAG_RE.findall("[PREMISSA: caixa alta]") == ["caixa alta"]


def test_premissa_tag_vazia_nao_casa() -> None:
    assert PREMISSA_TAG_RE.findall("[premissa:]") == []


def test_cadeia_split_quebra_a_multiplicacao() -> None:
    assert CADEIA_SPLIT_RE.split("1.000 x R$ 50 × 12") == ["1.000", "R$ 50", "12"]  # noqa: RUF001
    assert CADEIA_SPLIT_RE.split("10×20") == ["10", "20"]  # noqa: RUF001


# ── source tag ───────────────────────────────────────────────────────────────


def test_fonte_tag_colhe_todas_as_fontes() -> None:
    texto = "Base [fonte: setor-financeiro/bnpl.md] e [fonte: x] fim"
    assert FONTE_TAG_RE.findall(texto) == ["setor-financeiro/bnpl.md", "x"]


def test_fonte_tag_ignora_caixa_e_recusa_vazia() -> None:
    assert FONTE_TAG_RE.findall("[FONTE: A]") == ["A"]
    assert FONTE_TAG_RE.findall("[fonte:]") == []


# ── title separator ──────────────────────────────────────────────────────────


def test_separador_de_titulo_aceita_travessao_meia_risca_e_hifen() -> None:
    for titulo, esperado in [
        ("Antifraude — a fatia do PIX", ["Antifraude", "a fatia do PIX"]),
        ("Onboarding – digital", ["Onboarding", "digital"]),  # noqa: RUF001
        ("Titulo - com hifen", ["Titulo", "com hifen"]),
    ]:
        assert SEPARADOR_DE_TITULO.split(titulo, maxsplit=1) == esperado


def test_separador_de_titulo_exige_espaco_dos_dois_lados() -> None:
    assert SEPARADOR_DE_TITULO.split("e-commerce B2B", maxsplit=1) == ["e-commerce B2B"]


def test_nenhuma_das_seis_trava_em_entrada_adversa() -> None:
    adversa = " " * 20000 + "fim"
    inicio = time.perf_counter()
    for rx in (
        LEGEND_HEAD_RE,
        LEGEND_HEAD_ID_RE,
        PREMISSA_TAG_RE,
        CADEIA_SPLIT_RE,
        FONTE_TAG_RE,
        SEPARADOR_DE_TITULO,
    ):
        rx.search(adversa)
        rx.findall(adversa)
    assert time.perf_counter() - inicio < 2.0


# ── dossier title (test_v2_regex_restantes.py) ───────────────────────────────


def test_dossier_titulo_e_o_primeiro_h1() -> None:
    assert TITULO_RE.findall("# Título do dossiê\ntexto\n# Outro\n") == [
        "Título do dossiê",
        "Outro",
    ]


def test_dossier_titulo_exige_espaco_e_apara_bordas() -> None:
    assert TITULO_RE.findall("#SemEspaco\n") == []
    assert TITULO_RE.findall("#  Espaços  \n") == ["Espaços"]


# ── verification rubric row (test_v2_regex_restantes.py) ─────────────────────


def test_linha_de_rubrica_extrai_dimensao_e_severidade() -> None:
    m = LINHA_DE_RUBRICA_RE.match("| Aderência ao briefing | descrição longa | alta |")
    assert m is not None
    assert m.groups() == ("Aderência ao briefing", "alta")


def test_linha_de_rubrica_ignora_caixa_da_severidade() -> None:
    m = LINHA_DE_RUBRICA_RE.match("| X | y | MÉDIA |")
    assert m is not None
    assert m.group(2) == "MÉDIA"


def test_linha_de_rubrica_recusa_linha_incompleta() -> None:
    assert LINHA_DE_RUBRICA_RE.match("| so duas | colunas |") is None


def test_a_regex_da_rubrica_e_UMA_so() -> None:  # noqa: N802 (legacy name)
    fonte = inspect.getsource(veredito)
    assert fonte.count("alta|m[ée]dia|baixa") == 1


def test_o_teto_do_nome_de_dimensao() -> None:
    assert LINHA_DE_RUBRICA_RE.match("| " + "d" * 200 + " | x | alta |") is not None
    assert LINHA_DE_RUBRICA_RE.match("| " + "d" * 250 + " | x | alta |") is None


def test_regex_da_rubrica_e_do_titulo_nao_travam_em_entrada_adversa() -> None:
    adversa = " " * 20000 + "fim"
    inicio = time.perf_counter()
    for rx in (TITULO_RE, LINHA_DE_RUBRICA_RE):
        rx.findall(adversa)
        rx.sub("", adversa)
    assert time.perf_counter() - inicio < 2.0

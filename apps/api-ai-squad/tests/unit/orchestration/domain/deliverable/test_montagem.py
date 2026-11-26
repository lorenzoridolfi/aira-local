"""Assembly of the deliverable (W2, DLV-05): ``finaliza``, focus and the pure halves of the
``_ensure_*`` repairs — functions without a pure legacy test (``pesquisa.md`` §5).

Expected values come from the legacy behaviour (cross-checked by
``scripts/legacy_deliverable_parity.py``).
"""

from typing import Any

from app.modules.orchestration.domain.deliverable.artefatos import (
    PhaseContributionRecord,
    PhaseRecord,
)
from app.modules.orchestration.domain.deliverable.comum import MISSING
from app.modules.orchestration.domain.deliverable.montagem import (
    Expectativas,
    aceita_card,
    aceita_linha_da_lente,
    aceita_linha_da_matriz,
    aplica_cards,
    aplica_decisao,
    aplica_matriz_de_impacto,
    expectativas_do_exemplo,
    finaliza,
    foco_da_decisao,
    focused_prior,
    headline_diverge,
    onda_de_reparo_da_headline,
    ondas,
    pick_fragment,
    plano_da_decisao,
    plano_da_matriz_de_impacto,
    plano_da_paridade,
    tem_foco,
)

EXAMPLE: dict[str, Any] = {
    "_opcionais": ["recomendacao.plano_de_acao.parceiro"],
    "titulo": "Título curto do entregável, sem repetir a pergunta.",
    "conceitos": [{"nome": "Nome do conceito", "score": 0, "rank": 1, "justificativa": "x"}],
    "decisao": {
        "criterios": [{"nome": "Cliente"}, {"nome": "Setorial"}],
        "matriz": [{"ideia": "x", "celulas": [1, 1], "total": 0}],
        "ranking": [{"ideia": "x", "score": 0, "vencedora": False}],
    },
    "recomendacao": {"principal": "p", "plano_de_acao": [{"acao": "a", "parceiro": "p"}]},
}


def _fase(primitive: str, name: str, text: str, **kw: Any) -> PhaseRecord:
    return PhaseRecord(phase_id=name.lower(), name=name, primitive=primitive, text=text, **kw)


# ── finaliza ─────────────────────────────────────────────────────────────────


def test_finaliza_reconcilia_normaliza_e_ignora_os_opcionais() -> None:
    raw = {
        "titulo": "**G1 lidera**",
        "conceitos": [{"nome": "Antifraude (4)"}, {"nome": "Onboarding"}],
        "decisao": {
            "matriz": [
                {"ideia": "Onboarding", "celulas": [3, 3], "total": 1},
                {"ideia": "Antifraude", "celulas": ["5", 4], "total": 99},
            ],
            "ranking": [{"ideia": "Onboarding", "score": 1}, {"ideia": "Antifraude", "score": 2}],
        },
        "recomendacao": {"principal": "", "plano_de_acao": [{"acao": "Piloto", "parceiro": None}]},
    }
    fin = finaliza(raw, EXAMPLE, {"1": "Antifraude"})
    a = fin.analysis
    assert fin.winner == "Antifraude"
    assert a["titulo"] == "Antifraude lidera"
    assert [r["ideia"] for r in a["decisao"]["ranking"]] == ["Antifraude", "Onboarding"]
    assert [r["total"] for r in a["decisao"]["matriz"]] == [90, 60]
    # Legacy quirk: with a non-empty legend the prose fields of every card are (re)assigned, so
    # absent ones appear as ``MISSING`` (``legenda.troca_campos``, D:1034-1038).
    assert a["conceitos"][0] == {
        "nome": "Antifraude",
        "score": 90,
        "rank": 1,
        "justificativa": MISSING,
        "conceito": MISSING,
        "maturidade": MISSING,
        "sizing": MISSING,
        "proximo_passo": MISSING,
        "parceiro_sugerido": MISSING,
    }
    assert a["recomendacao"]["plano_de_acao"][0]["parceiro"] == MISSING
    # quirk 2: the contract metadata survives in the analysis as an empty list
    assert a["_opcionais"] == []
    assert "recomendacao.principal" in fin.missing
    assert "recomendacao.plano_de_acao[0].parceiro" not in fin.missing
    assert raw["titulo"] == "**G1 lidera**"  # raw is not mutated


def test_expectativas_e_ondas() -> None:
    assert expectativas_do_exemplo(EXAMPLE) == Expectativas(matrix_expected=True)
    crise = {"matriz_impacto": [{"especialista": "x"}], "mapa_impactos": []}
    assert expectativas_do_exemplo(crise) == Expectativas(matriz_expected=True, mapa_expected=True)
    first, rest = ondas([{"decisao": 1}, {"titulo": 1, "x": 2}, {"conceitos": []}])
    assert first == [{"decisao": 1}, {"conceitos": []}]
    assert rest == [{"titulo": 1, "x": 2}]


def test_pick_fragment() -> None:
    frag: dict[str, Any] = {"decisao": {"matriz": []}}
    assert pick_fragment({"decisao": 1, "outro": 2}, frag) == {"decisao": 1}
    assert pick_fragment({"matriz": [1]}, frag) == {"decisao": {"matriz": [1]}}
    assert pick_fragment({"alheio": 1}, frag) == {}
    assert pick_fragment([1], frag) == {}
    assert pick_fragment({"matriz": 1}, {"a": {"matriz": 1}, "b": 2}) == {}


# ── focus ────────────────────────────────────────────────────────────────────

FASES = [
    _fase("frame-challenge", "Enquadramento", "frame"),
    _fase(
        "converge-decision-matrix",
        "Priorização",
        "consolidado",
        contributions=(
            PhaseContributionRecord(agent_name="Ana", role="lente", text="NOTA Cliente — X: 4"),
        ),
    ),
    _fase("synthesis", "Síntese", "sintese"),
]


def test_focused_prior_so_com_todas_as_chaves_mapeadas() -> None:
    assert tem_foco({"titulo": 1, "contexto_uma_linha": 2}) is True
    assert tem_foco({"titulo": 1, "pergunta_de_abertura": 2}) is False
    assert tem_foco({}) is False
    assert (
        focused_prior({"titulo": 1}, FASES, "FULL")
        == "\n\n## Enquadramento\nframe\n\n## Síntese\nsintese"
    )
    assert focused_prior({"bastidores": 1}, FASES, "FULL") == "FULL"
    assert focused_prior({"titulo": 1}, FASES, "FULL", focus=False) == "FULL"
    assert focused_prior({"brief": 1}, FASES[1:], "FULL") == "FULL"
    assert focused_prior({"titulo": 1}, FASES, "FULL", max_chars=10) == "\n\n## Enqua\n[…]"


def test_foco_da_decisao_poe_as_notas_cruas_primeiro() -> None:
    foco = foco_da_decisao(FASES, {"decisao": {}}, "FULL")
    assert foco == (
        "\n\n## Priorização — notas por lente (fonte primária)\n"
        "### Ana (lente)\nNOTA Cliente — X: 4"
        "\n\n## Priorização (consolidado)\nconsolidado"
    )
    assert foco_da_decisao(FASES[:1], {"titulo": 1}, "FULL") == "\n\n## Enquadramento\nframe"


# ── _ensure_decisao ──────────────────────────────────────────────────────────


def test_plano_da_decisao_semeia_criterios_e_pede_as_linhas_faltantes() -> None:
    analysis = finaliza(
        {"conceitos": [{"nome": "Antifraude"}, {"nome": "Onboarding"}], "decisao": {}}, EXAMPLE, {}
    ).analysis
    plano = plano_da_decisao(EXAMPLE, analysis, matrix_expected=True)
    assert plano is not None
    assert plano.criterios == [{"nome": "Cliente"}, {"nome": "Setorial"}]
    assert (plano.n_cols, plano.alvos, plano.lentes) == (
        2,
        ["Antifraude", "Onboarding"],
        "Cliente, Setorial",
    )
    assert plano.frag == {"decisao": {"matriz": [{"ideia": "x", "celulas": [1, 1], "total": 0}]}}
    assert plano_da_decisao(EXAMPLE, analysis, matrix_expected=False) is None

    linha = aceita_linha_da_matriz(
        {"decisao": {"matriz": [{"ideia": "Antifraude nova", "celulas": [5, 4], "total": 9}]}},
        "Antifraude",
        plano,
    )
    assert linha == {"ideia": "Antifraude nova", "celulas": [5, 4], "total": None}
    renomeada = aceita_linha_da_matriz(
        {"decisao": {"matriz": [{"ideia": "Outra coisa", "celulas": [3, 3]}]}}, "Onboarding", plano
    )
    assert renomeada == {"ideia": "Onboarding", "celulas": [3, 3], "total": None}
    eco = {"decisao": {"matriz": [{"ideia": "Antifraude", "celulas": [3, 3]}]}}
    assert aceita_linha_da_matriz(eco, "Onboarding", plano) is None
    assert (
        aceita_linha_da_matriz(
            {"decisao": {"matriz": [{"ideia": "x", "celulas": [9, 9]}]}}, "x", plano
        )
        is None
    )

    raw: dict[str, Any] = {"decisao": {"eliminados": [{"conceito": "Z"}]}}
    assert aplica_decisao(raw, plano, [linha, None, renomeada]) is True
    assert raw["decisao"]["eliminados"] == [{"conceito": "Z"}]
    assert raw["decisao"]["ranking"] == [
        {"ideia": "Antifraude nova", "score": None, "vencedora": False},
        {"ideia": "Onboarding", "score": None, "vencedora": False},
    ]
    assert aplica_decisao({}, plano, [None]) is False


# ── _ensure_parity ───────────────────────────────────────────────────────────


def test_paridade_de_cards() -> None:
    analysis = {
        "conceitos": [{"nome": "Antifraude"}],
        "decisao": {"matriz": [{"ideia": "Antifraude"}, {"ideia": "Onboarding digital"}]},
    }
    plano = plano_da_paridade(EXAMPLE, analysis)
    assert plano is not None
    assert plano.faltantes == ["Onboarding digital"]
    assert plano.have == ["Antifraude"]
    assert plano_da_paridade({}, analysis) is None
    assert plano_da_paridade(EXAMPLE, {"conceitos": [], "decisao": {}}) is None

    assert aceita_card({"conceitos": [{"nome": "Onboarding"}]}, "Onboarding digital", plano) == {
        "nome": "Onboarding"
    }
    assert aceita_card({"conceitos": [{"nome": "Coisa nova"}]}, "Onboarding digital", plano) == {
        "nome": "Onboarding digital"
    }
    assert aceita_card({"conceitos": [{"nome": "Antifraude"}]}, "Onboarding digital", plano) is None
    raw: dict[str, Any] = {"conceitos": [{"nome": "A"}]}
    assert aplica_cards(raw, [None, {"nome": "B"}]) is True
    assert raw["conceitos"] == [{"nome": "A"}, {"nome": "B"}]
    assert aplica_cards(raw, [None]) is False


# ── _ensure_matriz_parity ────────────────────────────────────────────────────

CRISE = {"matriz_impacto": [{"especialista": "Nome real", "impacto": "x"}]}
MEMBROS = ["Regulador / Compliance", "Analista de Mercado"]


def test_paridade_da_matriz_de_impacto() -> None:
    analysis = {
        "matriz_impacto": [{"especialista": "Regulador/Compliance"}, {"especialista": "(Inferido)"}]
    }
    plano = plano_da_matriz_de_impacto(CRISE, analysis, MEMBROS, matriz_expected=True)
    assert plano is not None
    assert plano.rows_ok == [{"especialista": "Regulador/Compliance"}]
    assert plano.faltantes == ["Analista de Mercado"]
    assert plano_da_matriz_de_impacto(CRISE, analysis, MEMBROS, matriz_expected=False) is None

    renomeada = aceita_linha_da_lente(
        {"matriz_impacto": [{"especialista": "Analista"}]}, MEMBROS[1], MEMBROS
    )
    assert renomeada == {"especialista": "Analista de Mercado"}
    eco = {"matriz_impacto": [{"especialista": "Regulador / Compliance"}]}
    assert aceita_linha_da_lente(eco, MEMBROS[1], MEMBROS) is None

    raw: dict[str, Any] = {}
    assert aplica_matriz_de_impacto(raw, plano, [renomeada], MEMBROS) is True
    assert raw["matriz_impacto"] == [
        {"especialista": "Regulador/Compliance"},
        {"especialista": "Analista de Mercado"},
    ]


# ── _repara_headline ─────────────────────────────────────────────────────────


def test_headline_diverge_do_vencedor() -> None:
    assert (
        headline_diverge({"sintese": {"nome_da_recomendacao": "Onboarding"}}, "Antifraude") is True
    )
    assert (
        headline_diverge({"sintese": {"nome_da_recomendacao": "Antifraude PIX"}}, "Antifraude PIX")
        is False
    )
    assert headline_diverge({"sintese": {"nome_da_recomendacao": MISSING}}, "Antifraude") is False
    assert headline_diverge({"sintese": "x"}, "Antifraude") is False
    assert headline_diverge({"sintese": {"nome_da_recomendacao": "Onboarding"}}, None) is False
    assert onda_de_reparo_da_headline({"sintese": 1, "plano": 2, "x": 3}) == [
        {"sintese": 1},
        {"plano": 2},
    ]

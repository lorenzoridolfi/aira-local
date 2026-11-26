"""Pure deliverable helpers without a legacy unit test (W2, DLV-05/DLV-06).

Expected values follow the legacy behaviour (cross-checked by
``scripts/legacy_deliverable_parity.py``).
"""

from datetime import UTC, datetime
from typing import Any

import pytest

from app.modules.orchestration.domain.deliverable.artefatos import PhaseRecord
from app.modules.orchestration.domain.deliverable.cap import cap, cap_prior
from app.modules.orchestration.domain.deliverable.claims import (
    extract_claims,
    legenda_da_matriz,
    projection,
)
from app.modules.orchestration.domain.deliverable.coercao import (
    coerce,
    e_opcional,
    merge,
    normalize,
    paths_opcionais,
    skeleton,
)
from app.modules.orchestration.domain.deliverable.comum import MISSING
from app.modules.orchestration.domain.deliverable.contexto import (
    build_meta,
    contexto_do_template,
    degradacao,
    fragmentos_do_exemplo,
    painel,
)
from app.modules.orchestration.domain.deliverable.dentes import (
    canon_enum,
    conceitos_parity_defect,
    mapa_integrity_defect,
    matriz_parity_defect,
    normalize_mapa_enums,
    seed_criterios,
)
from app.modules.orchestration.domain.deliverable.filtros import committee_order, lens_rank
from app.modules.orchestration.domain.deliverable.fontes import (
    fontes_do_acervo,
    inventario_de_fontes,
    refs_da_citacao,
    rotulo_curto,
    rotulo_de_fonte,
    slice_title,
    titulos_por_arquivo,
)
from app.modules.orchestration.domain.deliverable.json_tolerante import fim_do_objeto, loads_lenient
from app.modules.orchestration.domain.deliverable.legenda import cluster_legend
from app.modules.orchestration.domain.deliverable.lint import lint
from app.modules.orchestration.domain.deliverable.reconcilia import (
    chave_de_ordem,
    member_match,
    names_match,
    total_da_linha,
)
from app.modules.orchestration.domain.deliverable.reparo import (
    conta_altas,
    converteu,
    deve_reparar,
    instrucoes_de_reparo,
    motivo_da_reprovacao,
    motivo_de_falha_do_gate,
    motivos_de_dimensao,
    reprovado,
)


def _fase(**kw: Any) -> PhaseRecord:
    base: dict[str, Any] = {"phase_id": "p1", "name": "Fase 1", "primitive": "x", "text": ""}
    base.update(kw)
    return PhaseRecord(**base)


# ── json / cap ───────────────────────────────────────────────────────────────


def test_json_tolerante() -> None:
    assert loads_lenient('{"a": [1, 2,], }') == {"a": [1, 2]}
    s = 'x {"q": "chave } e { dentro", "e": "\\"}"} resto'
    assert fim_do_objeto(s, 2) == len(s) - len(" resto") - 1
    assert fim_do_objeto("{ sem fim", 0) is None


def test_cap_e_cap_prior() -> None:
    assert cap("abc", 3) == "abc"
    assert cap("abc  def", 5) == "abc\n[…]"
    prior = "".join(f"\n## Fase {i}\n" + "x" * 50 for i in range(3))
    sem_nomes = cap_prior(prior, None, section_max_chars=20, max_chars=1000)
    assert sem_nomes.count("[…]") == 3
    justo = cap_prior(prior, ["Fase 0", "Fase 1", "Fase 2"], section_max_chars=1000, max_chars=90)
    assert all(f"Fase {i}" in justo for i in range(3))
    assert len(justo) <= 90 + len("\n[…]")


# ── coercion / lint ──────────────────────────────────────────────────────────


def test_skeleton_merge_normalize() -> None:
    ex = {"a": {"b": [1], "c": "x"}, "d": 1}
    assert skeleton(ex) == {"a": {"b": [], "c": None}, "d": None}
    assert merge(skeleton(ex), {"a": {"c": "y", "z": 1}}) == {
        "a": {"b": [], "c": "y", "z": 1},
        "d": None,
    }
    assert merge(1, None) == 1
    faltando: list[str] = []
    assert normalize({"a": [None, " ", 0], "b": {"c": ""}}, faltando) == {
        "a": [MISSING, MISSING, 0],
        "b": {"c": MISSING},
    }
    assert faltando == ["a[0]", "a[1]", "b.c"]


def test_opcionais_e_eco_do_hint() -> None:
    assert paths_opcionais({"_opcionais": ["a.b", " ", 3]}) == frozenset({"a.b"})
    assert paths_opcionais({"_opcionais": "a.b"}) == frozenset()
    assert e_opcional("a[2].b", frozenset({"a.b"})) is True
    hint = "Descreva aqui o conceito em uma frase curta."
    assert coerce({"t": hint}, {"t": hint}) == {"t": None}
    assert coerce({"t": "curto"}, {"t": "curto"}) == {"t": "curto"}
    assert coerce({"t": "texto"}, {"t": 6000000}) == {"t": None}
    assert coerce({"viabilidade": "resumo"}, {"viabilidade": "ok"}) == {"viabilidade": "ok"}
    assert coerce({"ok": True}, {"ok": "Sim"}) == {"ok": True}


def test_lint_so_tira_sufixo_numerado_de_nome_de_conceito() -> None:
    valor = {
        "nome": "Microcrédito (4)",
        "criterios": [{"nome": "Viabilidade regulatória (5)"}],
        "texto": "[fonte: Síntese] Cluster 1: null proteção [hipótese].",
        "ideias": ["**Concepto sectorial**"],
    }
    assert lint(valor) == {
        "nome": "Microcrédito",
        "criterios": [{"nome": "Viabilidade regulatória (5)"}],
        "texto": "não disponível proteção.",
        "ideias": ["Conceito setorial"],
    }


# ── names / reconciliation helpers ───────────────────────────────────────────


def test_names_match_e_member_match() -> None:
    assert names_match("Mapa de Calor", "Mapa Calor") is True
    assert names_match("Conceito E", "Conceito A") is False
    assert names_match("Crédito v1", "Crédito v2") is False
    assert names_match("", "x") is False
    assert member_match("Regulador / Compliance", "regulador/compliance") is True
    assert member_match("Estrategista / Financeiro", "Estrategista de Negócio") is False


def test_total_e_chave_de_ordem() -> None:
    assert total_da_linha([5, 4], [3, 2], []) == 23
    assert total_da_linha([5, 4], [None, None], [{}, {}]) == 90
    assert total_da_linha([5], [], [{}, {}]) is None
    linhas = [
        {"score": 70, "impacto": 50, "esforco": 30},
        {"score": 70, "impacto": 80, "esforco": 40},
        {"score": 70, "impacto": 80, "esforco": 10},
        "x",
    ]
    assert sorted(linhas, key=chave_de_ordem) == [linhas[2], linhas[1], linhas[0], "x"]


# ── teeth ────────────────────────────────────────────────────────────────────


def test_dentes_de_paridade_e_seed() -> None:
    analysis = {"matriz_impacto": [{"especialista": "Ana"}]}
    assert matriz_parity_defect(analysis, ["Ana", "Bia"], expected=True).startswith(
        "matriz de impacto sem a autoria de 1 lente(s) do painel (Bia)"
    )
    assert matriz_parity_defect(analysis, ["Ana"], expected=True) == ""
    assert matriz_parity_defect(analysis, ["Bia"], expected=False) == ""
    cards = {
        "conceitos": [{}],
        "decisao": {"matriz": [], "ranking": [{"ideia": "A"}, {"ideia": "B"}]},
    }
    assert conceitos_parity_defect(cards).startswith(
        "seção de conceitos incompleta: 1 card(s) para 2"
    )
    assert seed_criterios({"criterios": [{"nome": "Cliente"}, {"nome": "Setorial"}]}) == [
        {"nome": "Cliente"},
        {"nome": "Setorial"},
    ]
    assert seed_criterios({"criterios": [{"nome": "Nome do critério"}, {"nome": "X"}]}) == []
    assert seed_criterios({"criterios": [{"nome": "A", "peso": 2}, {"nome": "B"}]}) == []
    assert seed_criterios(None) == []


def test_enums_da_crise() -> None:
    assert canon_enum("Alta, confiança da simulação", ("alta", "media", "baixa")) == "alta"
    assert canon_enum("baixa-média", ("alta", "media", "baixa")) == "baixa-média"
    analysis: dict[str, Any] = {
        "mapa_impactos": [{"horizonte": "Médio-longo prazo (12m)", "severidade": "ALTA"}, "x"],
        "recomendacao_estrategica": {
            "postura": "postura proativa",
            "acoes_prioritarias": [
                {"acao": "a", "responsavel": "r", "prazo": "p", "esforco": MISSING}
            ],
        },
    }
    normalize_mapa_enums(analysis)
    assert analysis["mapa_impactos"][0] == {
        "horizonte": "medio-longo prazo",
        "severidade": "alta",
        "probabilidade": None,
    }
    assert analysis["recomendacao_estrategica"]["postura"] == "Proativa"
    defeito = mapa_integrity_defect(analysis, expected=True)
    assert "mapa de impactos com 1 item(ns)" in defeito
    assert "1 ação(ões) prioritárias — o contrato exige de 3 a 5" in defeito
    assert "1 ação(ões) sem ação/responsável/prazo/esforço preenchidos" in defeito


# ── claims / projection ──────────────────────────────────────────────────────


def test_claims_dos_scores_sizings_e_riscos() -> None:
    analysis = {
        "decisao": {"ranking": [{"ideia": "A", "score": 90}, {"ideia": MISSING, "score": 1}]},
        "conceitos": [
            {"nome": "A", "sizing": {"estimativa": "R$ 1 mi"}},
            {"nome": "B", "sizing": "R$ 2"},
        ],
        "plano": {"riscos": ["r1", {"risco": "r2"}, MISSING]},
        "riscos": {"por_conceito": [{"conceito": "A", "mercado": {"risco": "m"}, "tecnico": "t"}]},
    }
    assert extract_claims(analysis) == [
        "Score na matriz: «A» = 90",
        "Sizing de «A»: R$ 1 mi",
        "Sizing de «B»: R$ 2",
        "Risco apontado: r1",
        "Risco apontado: r2",
        "Risco (mercado) de «A»: m",
        "Risco (tecnico) de «A»: t",
    ]
    muitos = {"plano": {"riscos": [f"r{i}" for i in range(20)]}}
    assert len(extract_claims(muitos)) == 10


def test_projection_e_legenda_da_matriz() -> None:
    decisao = {
        "criterios": [{"nome": "Cliente"}, {"nome": " "}, {"nome": "Setorial"}],
        "matriz": [
            {"ideia": "A", "celulas": [5, 4], "total": 90},
            {"ideia": "B", "celulas": [1]},
            "x",
        ],
    }
    legenda = legenda_da_matriz(decisao)
    assert "As colunas C1…C2 são, nesta ordem e com peso igual: C1=Cliente, C2=Setorial." in legenda
    assert "round(100 × Σ células / (5 × 2)) = round(100 × Σ células / 10)" in legenda  # noqa: RUF001
    assert legenda.endswith("- A: 5 + 4 = 9; round(100 × 9 / 10) = 90 (Total declarado: 90)")  # noqa: RUF001
    assert legenda_da_matriz({"criterios": []}) == ""
    texto = projection({"squad": "S", "question": "Q"}, {"titulo": "T", "decisao": decisao})
    assert texto.startswith('Entregável final da sessão do time «S».\nDesafio: Q\n\n## titulo\n"T"')
    assert texto.endswith(legenda)


# ── sources ──────────────────────────────────────────────────────────────────


def test_fontes_do_acervo_e_titulos() -> None:
    assert fontes_do_acervo([("setor", "a.md"), ("setor", "INDEX.txt")]) == {"a.md", "setor/a.md"}
    titulos = titulos_por_arquivo(
        [
            ("setor", "A.md", "---\nx: y\n---\n#  Setor — Players  \ncorpo"),
            ("setor", "b.md", "sem título"),
        ]
    )
    assert titulos == {"a.md": "Setor — Players"}
    assert slice_title("texto\n# Título\n") == "Título"


def test_rotulos_e_citacoes() -> None:
    assert (
        rotulo_curto("Setor Financeiro — Players e Movimentos", "setor-financeiro")
        == "Players e Movimentos"
    )
    assert rotulo_curto("Mercado para PMEs — Estrutura", "outro") == "Mercado para PMEs"
    assert rotulo_curto("Sem separador", "x") == "Sem separador"
    titulos = {"pme.md": "Setor Financeiro — Comportamento do Cliente PME"}
    assert rotulo_de_fonte("setor-financeiro/pme.md", titulos) == "Comportamento do Cliente PME"
    assert (
        rotulo_de_fonte("`setor/monetizacao-pos_consentimento.md`", {})
        == "Monetizacao pos consentimento"
    )
    assert refs_da_citacao("a.md; fonte: b.md; G2, partnership; ;`c.md`") == [
        "a.md",
        "b.md",
        "c.md",
    ]


def test_inventario_com_titulos_e_ancora() -> None:
    fases = [
        _fase(phase_id="p1", artifact="", text="nada"),
        _fase(phase_id="p2", artifact="04-refinamento", text="ver setor/a.md e SETOR/B.MD"),
    ]
    inv = inventario_de_fontes(
        {"x": "dado [fonte: setor/a.md; fonte: setor/b.md]"}, fases, {"a.md": "Setor — Título A"}
    )
    assert inv == [
        {
            "id": "setor-a-md",
            "rotulo": "Título A",
            "ref": "setor/a.md",
            "dossie": "setor",
            "arquivo": "a.md",
            "tipo": "dossie",
            "ancora": "04-refinamento",
        },
        {
            "id": "setor-b-md",
            "rotulo": "B",
            "ref": "setor/b.md",
            "dossie": "setor",
            "arquivo": "b.md",
            "tipo": "dossie",
            "ancora": "04-refinamento",
        },
    ]


# ── meta / degradation / template context ────────────────────────────────────

NOW = datetime(2026, 3, 9, 14, 5, tzinfo=UTC)


def test_build_meta() -> None:
    membros = [f"M{i}" for i in range(7)]
    meta = build_meta(
        squad_name="S",
        orchestrator_title="Facilitador",
        challenge="Q",
        member_names=membros,
        now=NOW,
    )
    assert meta == {
        "squad": "S",
        "question": "Q",
        "orchestrator": "Facilitador",
        "date": "9 de março de 2026",
        "timestamp": "2026-03-09 14:05 UTC",
        "members": [{"name": f"M{i}", "lens": f"p{min(i + 1, 6)}"} for i in range(7)],
    }
    com_receita = build_meta(
        squad_name="S",
        orchestrator_title="F",
        challenge="Q",
        member_names=[],
        now=NOW,
        recipe="opportunity-committee",
    )
    assert list(com_receita)[-1] == "recipe"
    assert com_receita["recipe"] == "opportunity-committee"


def test_painel_e_degradacao() -> None:
    fases = [
        _fase(contributors_ok=2, contributors_total=3),
        _fase(phase_id="p2", name="", phase_ok=False, contributors_ok=1, contributors_total=1),
    ]
    assert painel(fases) == (3, 4)
    degraded, motivos = degradacao(
        fases, 3, 4, synth_failed=True, gate_fail_reason="reprovado no quality-gate: X"
    )
    assert degraded is True
    assert motivos == [
        "reprovado no quality-gate: X",
        "estruturação falhou: nenhum fragmento voltou estruturado",
        "painel incompleto: 3 de 4 membros",
        "fase sem sucesso: p2",
    ]
    assert degradacao([_fase()], 0, 0, synth_failed=False, gate_fail_reason="") == (False, [])


def test_contexto_do_template() -> None:
    analysis = {
        "titulo": "T",
        "conceitos": [{"nome": "A", "sizing": "R$ 4 milhões [premissa: 1.000 × R$ 50 × 12]"}],  # noqa: RUF001
    }
    ctx = contexto_do_template(
        analysis=analysis,
        artifacts=[],
        missing=["a", "b"],
        meta={"squad": "S"},
        degraded=True,
        motivos=["painel incompleto: 1 de 2 membros"],
        gate_fail_reason="",
        panel_ok=1,
        panel_total=2,
        verificacao={"veredito": "pass"},
    )
    assert list(ctx) == [
        "meta",
        "titulo",
        "conceitos",
        "fontes",
        "avisos_deterministicos",
        "degradacao",
        "verificacao",
    ]
    assert ctx["fontes"] == []
    assert len(ctx["avisos_deterministicos"]) == 1
    assert ctx["degradacao"] == {
        "degraded": True,
        "panel_ok": 1,
        "panel_total": 2,
        "faltando": 2,
        "motivo": "painel incompleto: 1 de 2 membros",
        "motivos": ["painel incompleto: 1 de 2 membros"],
    }
    sem = contexto_do_template(
        analysis={},
        artifacts=[],
        missing=[],
        meta={},
        degraded=False,
        motivos=[],
        gate_fail_reason="reprovado",
        panel_ok=0,
        panel_total=0,
    )
    assert "verificacao" not in sem and "avisos_deterministicos" not in sem
    assert sem["degradacao"]["motivo"] == "reprovado"


def test_fragmentos_do_exemplo() -> None:
    ex = {"_opcionais": ["x"], "titulo": "t", "decisao": {}, "lista": [], "hmw": "h"}
    assert fragmentos_do_exemplo(ex) == [
        {"decisao": {}},
        {"lista": []},
        {"titulo": "t", "hmw": "h"},
    ]
    assert fragmentos_do_exemplo({"_opcionais": []}) == []


# ── filters ──────────────────────────────────────────────────────────────────


def test_committee_order() -> None:
    criterios = [
        {"nome": "Setorial"},
        {"nome": "Regulatório"},
        {"nome": "Cliente"},
        "Outro",
        {"nome": "Parceria"},
    ]
    assert [i for i, _ in committee_order(criterios)] == [2, 4, 1, 0, 3]
    assert lens_rank(None) == 6
    assert committee_order("x") == []


# ── repair helpers ───────────────────────────────────────────────────────────

VERIFICACAO: dict[str, Any] = {
    "veredito": "fail",
    "dimensoes": [
        {"dimensao": "Clareza", "status": "falha", "observacao": "confuso", "severidade": "baixa"},
        {"dimensao": "Grounding", "status": "não avaliado", "observacao": "", "severidade": ""},
        {"dimensao": "Ok", "status": "ok"},
        "x",
    ],
    "itens": [
        {"severidade": "ALTA", "item": " corrigir X "},
        {"severidade": "media", "item": "Y"},
        "z",
    ],
}


def test_reparo_helpers() -> None:
    assert conta_altas(VERIFICACAO) == 1
    assert reprovado(VERIFICACAO) is True
    assert reprovado({"veredito": "pass"}) is False
    motivos = motivos_de_dimensao(VERIFICACAO)
    assert motivos == [
        "dimensão «Clareza» reprovada: confuso",
        "dimensão «Grounding» reprovada, sem observação do verificador",
    ]
    fixes = instrucoes_de_reparo(
        VERIFICACAO["itens"],
        motivos,
        matrix_defect="M",
        parity_defect="P",
        mapa_defect="",
        fonte_defect="F",
    )
    assert fixes.startswith("corrigir X; Y; dimensão «Clareza» reprovada: confuso;")
    assert "; M: células SEMPRE de 1 a 5;" in fixes
    assert fixes.endswith("escreva [premissa: …] em vez de [fonte: …]")
    assert (
        instrucoes_de_reparo(
            [], [], matrix_defect="", parity_defect="", mapa_defect="", fonte_defect=""
        )
        == ""
    )
    assert (
        deve_reparar(
            reproved=True,
            itens=[],
            motivos_dim=[],
            matrix_defect="",
            parity_defect="",
            mapa_defect="",
            fonte_defect="",
        )
        is False
    )
    assert (
        deve_reparar(
            reproved=False,
            itens=[],
            motivos_dim=[],
            matrix_defect="",
            parity_defect="P",
            mapa_defect="",
            fonte_defect="",
        )
        is True
    )


def test_motivos_do_gate() -> None:
    # "Clareza" is declared ``baixa``: it does not fail, so it is not named
    assert motivo_da_reprovacao(VERIFICACAO, "", "", "") == "itens de severidade alta"
    falha_alta = {"dimensoes": [{"dimensao": "Clareza", "status": "falha", "severidade": ""}]}
    assert motivo_da_reprovacao(falha_alta, "M", "", "F") == "Clareza, M, F"
    assert motivo_de_falha_do_gate(VERIFICACAO, "", "", "") == (
        "reprovado no quality-gate: itens de severidade alta"
    )
    assert motivo_de_falha_do_gate({"veredito": "pass-com-ressalvas"}, "", "", "") == ""
    assert motivo_de_falha_do_gate({"veredito": "não disponível"}, "", "", "") == (
        "quality-gate indisponível: entregável não verificado"
    )
    assert (
        motivo_de_falha_do_gate(None, "", "", "")
        == "quality-gate indisponível: entregável não verificado"
    )


@pytest.mark.parametrize(
    ("antes", "depois", "esperado"),
    [("", {"veredito": "pass"}, None), ("fail", {"veredito": "pass"}, True), ("fail", None, False)],
)
def test_converteu(antes: str, depois: dict[str, Any] | None, esperado: bool | None) -> None:
    assert converteu(antes, depois) is esperado


def test_cluster_legend_dos_dois_formatos() -> None:
    fases = [
        _fase(text="### Antifraude no PIX\n**id:** G2\n## G3, Onboarding\n### Outro\n**ID:** G2"),
        _fase(text="## G2 — Nome tardio\n**id:** G9"),
    ]
    assert cluster_legend(fases) == {"2": "Antifraude no PIX", "3": "Onboarding"}

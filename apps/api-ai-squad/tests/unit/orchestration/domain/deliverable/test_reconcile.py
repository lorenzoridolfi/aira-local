"""Parity port of the legacy ``tests/test_v2_deliverable_reconcile.py`` (W2, DLV-05).

Reconciliation and the deterministic teeth of the v2 deliverable. Each tooth was born from a
real session where the defect passed clean; the cases below are the legacy ones, with only
the imports and names adapted to the v4 domain package.
"""

from typing import Any

from app.modules.orchestration.domain.deliverable.claims import extract_claims
from app.modules.orchestration.domain.deliverable.comum import MISSING
from app.modules.orchestration.domain.deliverable.dentes import (
    fonte_defect,
    mapa_integrity_defect,
    matrix_integrity_defect,
    numero_ptbr,
    sizing_premissa_avisos,
)
from app.modules.orchestration.domain.deliverable.fontes import inventario_de_fontes
from app.modules.orchestration.domain.deliverable.legenda import apply_cluster_legend
from app.modules.orchestration.domain.deliverable.reconcilia import (
    reconcile_conceitos,
    reconcile_decisao,
    reconcile_recomendacao,
    winner_name,
)


def _decisao(**campos: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "criterios": [{"nome": "Impacto", "peso": 3}, {"nome": "Esforço", "peso": 2}],
        "matriz": [
            {"ideia": "A", "celulas": [5, 4], "total": 23},
            {"ideia": "B", "celulas": [3, 3], "total": 15},
        ],
        "ranking": [
            {"ideia": "A", "score": 23, "vencedora": True},
            {"ideia": "B", "score": 15, "vencedora": False},
        ],
    }
    base.update(campos)
    return {"decisao": base}


# ── who won ──────────────────────────────────────────────────────────────────


def test_winner_name_prefere_o_score_ao_flag_do_modelo() -> None:
    analise = _decisao(
        ranking=[
            {"ideia": "A", "score": 10, "vencedora": True},
            {"ideia": "B", "score": 42, "vencedora": False},
        ]
    )
    assert winner_name(analise) == "B"


def test_winner_name_cai_para_o_flag_quando_nao_ha_score() -> None:
    analise = _decisao(
        ranking=[{"ideia": "A", "vencedora": False}, {"ideia": "B", "vencedora": True}]
    )
    assert winner_name(analise) == "B"


def test_winner_name_cai_para_a_matriz_quando_nao_ha_ranking() -> None:
    analise = _decisao(ranking=[])
    assert winner_name(analise) == "A"


def test_winner_name_cai_para_conceito_rank_1() -> None:
    analise = {"conceitos": [{"nome": "X", "rank": 2}, {"nome": "Y", "rank": 1}]}
    assert winner_name(analise) == "Y"


def test_winner_name_sem_base_devolve_none() -> None:
    assert winner_name({}) is None
    assert winner_name({"decisao": "não é dict"}) is None
    assert winner_name({"conceitos": []}) is None


# ── the matrix tooth ─────────────────────────────────────────────────────────


def test_matriz_integra_nao_acusa_defeito() -> None:
    assert matrix_integrity_defect(_decisao()) == ""


def test_matriz_ausente_so_e_defeito_quando_a_receita_a_declara() -> None:
    vazia: dict[str, Any] = {"decisao": {"criterios": [], "matriz": [], "ranking": []}}
    assert matrix_integrity_defect(vazia, expected=False) == ""
    assert "ausente" in matrix_integrity_defect(vazia, expected=True)


def test_celula_fora_da_escala_1_a_5_e_defeito() -> None:
    ruim = _decisao(matriz=[{"ideia": "A", "celulas": [4, 8], "total": 30}])
    assert "fora da escala 1-5" in matrix_integrity_defect(ruim)


def test_linha_sem_total_numerico_e_defeito() -> None:
    ruim = _decisao(matriz=[{"ideia": "A", "celulas": [5, 4], "total": "vinte"}])
    assert "sem células/total numéricos" in matrix_integrity_defect(ruim)


def test_numero_de_celulas_tem_de_bater_com_o_de_criterios() -> None:
    ruim = _decisao(matriz=[{"ideia": "A", "celulas": [5], "total": 15}])
    assert "sem células/total numéricos" in matrix_integrity_defect(ruim)


def test_ranking_sem_score_numerico_e_defeito() -> None:
    ruim = _decisao(ranking=[{"ideia": "A", "score": "alto"}])
    assert "sem score numérico" in matrix_integrity_defect(ruim)


def test_peso_parcialmente_numerico_e_defeito_mas_ausencia_total_nao() -> None:
    sem_peso = _decisao(criterios=[{"nome": "Impacto"}, {"nome": "Esforço"}])
    assert matrix_integrity_defect(sem_peso) == ""
    meio = _decisao(criterios=[{"nome": "Impacto", "peso": 3}, {"nome": "Esforço"}])
    assert "parcialmente numéricos" in matrix_integrity_defect(meio)


def test_defeitos_sao_resumidos_em_no_maximo_tres() -> None:
    muitos = _decisao(matriz=[{"ideia": f"C{i}", "celulas": [], "total": None} for i in range(5)])
    saida = matrix_integrity_defect(muitos)
    assert saida.endswith("; …)")
    assert saida.count("sem células/total numéricos") == 3


def test_decisao_que_nao_e_dict_nao_quebra() -> None:
    assert matrix_integrity_defect({"decisao": ["lista"]}) == ""
    assert matrix_integrity_defect({}) == ""


# ── reconciliation ───────────────────────────────────────────────────────────


def test_reconcile_decisao_recomputa_o_total_e_devolve_a_vencedora() -> None:
    analise = _decisao(
        matriz=[
            {"ideia": "A", "celulas": [5, 4], "total": 999},
            {"ideia": "B", "celulas": [3, 3], "total": 1},
        ]
    )
    vencedora = reconcile_decisao(analise)
    assert vencedora in ("A", "B")
    totais = [m["total"] for m in analise["decisao"]["matriz"]]
    assert 999 not in totais


def test_reconcile_decisao_marca_UMA_vencedora() -> None:  # noqa: N802 (legacy name)
    analise = _decisao(
        ranking=[
            {"ideia": "A", "score": 1, "vencedora": True},
            {"ideia": "B", "score": 2, "vencedora": True},
        ]
    )
    reconcile_decisao(analise)
    vencedoras = [r for r in analise["decisao"]["ranking"] if r.get("vencedora")]
    assert len(vencedoras) == 1


def test_reconcile_decisao_sem_decisao_nao_quebra() -> None:
    assert reconcile_decisao({}) is None
    assert reconcile_decisao({"decisao": None}) is None


def test_reconcile_conceitos_copia_o_numerico_da_matriz_sem_inventar() -> None:
    analise = _decisao()
    analise["conceitos"] = [{"nome": "A"}, {"nome": "B"}]
    reconcile_decisao(analise)
    reconcile_conceitos(analise)
    a = next(c for c in analise["conceitos"] if c["nome"] == "A")
    assert "score" in a or "rank" in a


def test_reconcile_conceitos_sem_conceitos_nao_quebra() -> None:
    reconcile_conceitos({})
    analise = _decisao()
    reconcile_conceitos(analise)
    assert analise == _decisao()


# ── cluster legend in the prose ──────────────────────────────────────────────


def test_apply_cluster_legend_troca_o_id_solto_na_PROSA() -> None:  # noqa: N802 (legacy name)
    analise: dict[str, Any] = {
        "titulo": "G2 lidera a fila",
        "conceitos": [{"nome": "A", "justificativa": "G8 fica para depois"}],
    }
    # ⚠ the legend is indexed by the DIGIT ("2"), not by "G2".
    apply_cluster_legend(analise, {"2": "Antifraude no PIX", "8": "Onboarding"})
    assert analise["titulo"] == "Antifraude no PIX lidera a fila"
    assert analise["conceitos"][0]["justificativa"] == "Onboarding fica para depois"


def test_apply_cluster_legend_nao_toca_em_campo_de_NOME() -> None:  # noqa: N802 (legacy name)
    analise = {"conceitos": [{"nome": "G2, Antifraude"}]}
    apply_cluster_legend(analise, {"2": "Antifraude no PIX"})
    assert analise["conceitos"][0]["nome"] == "G2, Antifraude"


def test_apply_cluster_legend_engole_o_eco_do_proprio_nome() -> None:
    analise = {"titulo": "G6, Antifraude no PIX lidera"}
    apply_cluster_legend(analise, {"6": "Antifraude no PIX"})
    assert analise["titulo"] == "Antifraude no PIX lidera"


def test_apply_cluster_legend_ignora_id_que_a_legenda_nao_conhece() -> None:
    analise = {"titulo": "G9 apareceu do nada."}
    apply_cluster_legend(analise, {"2": "x"})
    assert "G9" in analise["titulo"]


def test_apply_cluster_legend_com_legenda_vazia_e_no_op() -> None:
    analise = {"titulo": "G2 lidera."}
    apply_cluster_legend(analise, {})
    assert analise["titulo"] == "G2 lidera."


# ── sizing warnings ──────────────────────────────────────────────────────────


def _conceito_com_sizing(sizing: str) -> dict[str, Any]:
    return {"conceitos": [{"nome": "Antifraude no PIX", "sizing": sizing}]}


def test_sizing_sem_premissa_nao_gera_aviso() -> None:
    assert sizing_premissa_avisos({}) == []
    assert sizing_premissa_avisos(_conceito_com_sizing("texto sem tag")) == []


def test_sizing_com_cadeia_QUE_FECHA_nao_gera_aviso() -> None:  # noqa: N802 (legacy name)
    fecha = "R$ 600 mil de receita [premissa: 1.000 × R$ 50 × 12]"  # noqa: RUF001
    assert sizing_premissa_avisos(_conceito_com_sizing(fecha)) == []


def test_sizing_com_cadeia_QUE_NAO_FECHA_gera_aviso() -> None:  # noqa: N802 (legacy name)
    nao_fecha = "R$ 4 milhões de receita [premissa: 1.000 × R$ 50 × 12]"  # noqa: RUF001
    avisos = sizing_premissa_avisos(_conceito_com_sizing(nao_fecha))
    assert len(avisos) == 1
    assert "Antifraude no PIX" in avisos[0]
    assert "nenhum valor do sizing corresponde" in avisos[0]


def test_sizing_exige_cadeia_de_tres_ou_mais_fatores() -> None:
    assert sizing_premissa_avisos(_conceito_com_sizing("R$ 100 [premissa: 10 × 20]")) == []  # noqa: RUF001


def test_sizing_com_fator_que_nao_parseia_e_ignorado() -> None:
    sujo = "R$ 4 milhões [premissa: 1.000 × alguns clientes × 12]"  # noqa: RUF001
    assert sizing_premissa_avisos(_conceito_com_sizing(sujo)) == []


def test_sizing_sem_valor_anunciado_nao_tem_com_que_comparar() -> None:
    sem_valor = "Sem número [premissa: 1.000 × 50 × 12]"  # noqa: RUF001
    assert sizing_premissa_avisos(_conceito_com_sizing(sem_valor)) == []


def test_numero_ptbr_le_as_formas_do_texto_brasileiro() -> None:
    assert numero_ptbr("4,5", "milhões") == 4_500_000
    assert numero_ptbr("3.000", None) == 3_000
    assert numero_ptbr("3,0", "%") == 0.03
    assert numero_ptbr("2", "bi") == 2_000_000_000
    assert numero_ptbr("7", "mil") == 7_000
    assert numero_ptbr("12", None) == 12


# ── the source tooth ─────────────────────────────────────────────────────────


def test_fonte_injetada_nao_acusa() -> None:
    analise = {"texto": "Afirmação [fonte: setor-financeiro/bnpl.md]."}
    assert fonte_defect(analise, {"bnpl.md"}, {"bnpl.md"}) == ""


def test_fonte_que_o_agente_nao_podia_ter_lido_acusa() -> None:
    analise = {"texto": "Afirmação [fonte: setor-financeiro/pix.md]."}
    defeito = fonte_defect(analise, {"bnpl.md"}, {"bnpl.md", "pix.md"})
    assert "não injetada neste spawn: pix.md" in defeito


def test_fonte_inexistente_no_dossie_e_a_outra_classe() -> None:
    analise = {"texto": "Afirmação [fonte: setor-financeiro/inventado.md]."}
    assert "inexistente no dossiê: inventado.md" in fonte_defect(analise, {"bnpl.md"}, {"bnpl.md"})


def test_fonte_casa_pelo_nome_base_e_pelo_caminho_inteiro() -> None:
    analise = {"texto": "x [fonte: setor-financeiro/bnpl.md]"}
    assert fonte_defect(analise, {"setor-financeiro/bnpl.md"}, set()) == ""
    assert fonte_defect(analise, {"bnpl.md"}, set()) == ""


def test_fonte_sem_conjunto_injetado_desliga_a_regua() -> None:
    analise = {"texto": "Afirmação [fonte: setor-financeiro/qualquer.md]."}
    assert fonte_defect(analise, None) == ""


def test_fonte_defect_varre_estrutura_aninhada() -> None:
    analise = {"secao": {"itens": [{"texto": "x [fonte: setor-financeiro/a.md]"}]}}
    assert "a.md" in fonte_defect(analise, set(), {"a.md"})


# ── the crisis deliverable tooth ─────────────────────────────────────────────


def _mapa(n: int = 5, **over: Any) -> list[dict[str, Any]]:
    item: dict[str, Any] = {
        "area": "Regulatório",
        "horizonte": "curto prazo",
        "severidade": "alta",
        "probabilidade": "alta",
    }
    item.update(over)
    return [dict(item, area=f"Área {i}") for i in range(n)]


def test_mapa_so_e_avaliado_quando_a_receita_o_declara() -> None:
    assert mapa_integrity_defect({"mapa_impactos": []}, expected=False) == ""


def test_mapa_fora_da_faixa_de_5_a_8_e_defeito() -> None:
    assert "o contrato exige de 5 a 8" in mapa_integrity_defect(
        {"mapa_impactos": _mapa(3)}, expected=True
    )
    assert "o contrato exige de 5 a 8" in mapa_integrity_defect(
        {"mapa_impactos": _mapa(9)}, expected=True
    )


def test_mapa_integro_nao_acusa() -> None:
    assert mapa_integrity_defect({"mapa_impactos": _mapa(5)}, expected=True) == ""


def test_impacto_com_enum_invalido_e_defeito() -> None:
    ruim = {"mapa_impactos": _mapa(5) + _mapa(1, horizonte="daqui a pouco")}
    saida = mapa_integrity_defect(ruim, expected=True)
    assert "sem horizonte/severidade/probabilidade classificáveis" in saida


def test_postura_fora_do_enum_e_defeito() -> None:
    ruim = {"mapa_impactos": _mapa(5), "recomendacao_estrategica": {"postura": "Agressiva"}}
    assert "fora do enum" in mapa_integrity_defect(ruim, expected=True)


# ── the claims that go to grounding ──────────────────────────────────────────


def test_extract_claims_colhe_a_recomendacao_nas_tres_variantes() -> None:
    for secao, nome_k in (
        ("sintese", "nome_da_recomendacao"),
        ("recomendacao", "principal"),
        ("veredito", "opcao_recomendada"),
    ):
        claims = extract_claims({secao: {nome_k: "Corte seletivo", "racional": "Estende runway."}})
        assert any("Corte seletivo" in c and "Estende runway" in c for c in claims)


def test_extract_claims_colhe_a_recomendacao_estrategica_e_o_custo() -> None:
    claims = extract_claims(
        {
            "recomendacao_estrategica": {
                "postura": "Proativa",
                "sintese_executiva": "Antecipar o ajuste.",
                "custo_de_inacao": "R$ 4,2 mi em 12 meses",
            }
        }
    )
    junto = " | ".join(claims)
    assert "Proativa" in junto and "Antecipar o ajuste" in junto
    assert "4,2 mi" in junto


def test_extract_claims_ignora_o_rotulo_de_faltante() -> None:
    claims = extract_claims({"recomendacao": {"principal": MISSING, "racional": MISSING}})
    assert claims == []


def test_extract_claims_de_analise_vazia() -> None:
    assert extract_claims({}) == []


# ── navigable source inventory ───────────────────────────────────────────────


def test_inventario_monta_a_referencia_navegavel() -> None:
    analise = {"texto": "Afirmação [fonte: setor-financeiro/bnpl.md]."}
    inv = inventario_de_fontes(analise, None)
    assert len(inv) == 1
    ref = inv[0]
    assert ref["ref"] == "setor-financeiro/bnpl.md"
    assert (ref["dossie"], ref["arquivo"]) == ("setor-financeiro", "bnpl.md")
    assert ref["tipo"] == "dossie"
    assert ref["id"] and " " not in ref["id"]


def test_inventario_deduplica_e_preserva_a_ordem_de_aparicao() -> None:
    analise = {"a": "x [fonte: d/b.md]", "b": "y [fonte: d/a.md]", "c": "z [fonte: d/b.md]"}
    refs = [r["ref"] for r in inventario_de_fontes(analise, None)]
    assert refs == ["d/b.md", "d/a.md"]


def test_inventario_marca_como_registro_o_que_nao_parece_arquivo() -> None:
    inv = inventario_de_fontes({"t": "x [fonte: fase 3 do debate]"}, None)
    assert inv == [] or inv[0]["tipo"] == "registro"


def test_inventario_de_analise_sem_fonte_e_vazio() -> None:
    assert inventario_de_fontes({"texto": "sem tag nenhuma"}, None) == []


# ── names in the recommendation ──────────────────────────────────────────────


def _analise_com_cards() -> dict[str, Any]:
    return {
        "conceitos": [{"nome": "Antifraude no PIX"}, {"nome": "Onboarding digital"}],
        "decisao": {"eliminados": [{"conceito": "Cashback progressivo"}]},
        "recomendacao": {
            "principal": "G2 é a aposta.",
            "racional": "G2 resolve o gargalo; G9 fica de fora.",
            "recomendados": [{"conceito": "G2, Antifraude no PIX"}],
            "descartados": [{"conceito": "G7, Cashback progressivo"}],
            "plano_de_acao": [
                {"oportunidade": "G3, Onboarding digital", "acao": "Rodar piloto de G3."}
            ],
        },
    }


def test_recomendacao_perde_o_prefixo_nos_campos_estruturados() -> None:
    analise = _analise_com_cards()
    reconcile_recomendacao(analise)
    rec = analise["recomendacao"]
    assert rec["recomendados"][0]["conceito"] == "Antifraude no PIX"
    assert rec["descartados"][0]["conceito"] == "Cashback progressivo"
    assert rec["plano_de_acao"][0]["oportunidade"] == "Onboarding digital"


def test_recomendacao_troca_o_id_na_prosa_usando_o_mapa_aprendido() -> None:
    analise = _analise_com_cards()
    reconcile_recomendacao(analise)
    rec = analise["recomendacao"]
    assert rec["principal"] == "Antifraude no PIX é a aposta."
    assert "Antifraude no PIX resolve o gargalo" in rec["racional"]
    assert rec["plano_de_acao"][0]["acao"] == "Rodar piloto de Onboarding digital."


def test_id_sem_par_no_mapa_fica_intacto() -> None:
    analise = _analise_com_cards()
    reconcile_recomendacao(analise)
    assert "G9" in analise["recomendacao"]["racional"]


def test_prefixo_sem_card_correspondente_nao_e_removido() -> None:
    analise: dict[str, Any] = {
        "conceitos": [{"nome": "Antifraude no PIX"}],
        "recomendacao": {"recomendados": [{"conceito": "G5, Coisa que não existe"}]},
    }
    reconcile_recomendacao(analise)
    assert analise["recomendacao"]["recomendados"][0]["conceito"] == "G5, Coisa que não existe"


def test_receita_sem_recomendacao_dict_nao_e_tocada() -> None:
    analise = {"recomendacao": "texto solto"}
    reconcile_recomendacao(analise)
    assert analise["recomendacao"] == "texto solto"
    reconcile_recomendacao({})

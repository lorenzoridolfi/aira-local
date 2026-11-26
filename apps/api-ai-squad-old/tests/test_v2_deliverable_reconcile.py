"""Caracterização da reconciliação e dos detectores de defeito do entregável da v2.

A camada do meio de `v2/engine/deliverable.py`: depois da coerção e antes do render.
São funções **determinísticas** que recomputam em Python o que o modelo devolveu — a
espinha numérica da decisão, os cards de conceito, os nomes da recomendação — e um
conjunto de "dentes" que reprovam o entregável por defeito medido, sem depender de o juiz
enxergar nada.

⭐ **Cada dente aqui nasceu de uma sessão real em que o defeito passou limpo.** Os
comentários do módulo citam as sessões (`730a62a55dc1`, `q18-opp-fast`), e os testes abaixo
reproduzem exatamente esses casos. É por isso que eles são a rede certa para a Fase E: se
um refactor apagar um ramo, o que volta não é uma métrica pior — é um entregável errado
sendo aprovado.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

from v2.engine.deliverable import (
    _apply_cluster_legend,
    _fonte_defect,
    _matrix_integrity_defect,
    _reconcile_conceitos,
    _reconcile_decisao,
    _sizing_premissa_avisos,
    _winner_name,
)


def _decisao(**campos):
    base = {
        "criterios": [{"nome": "Impacto", "peso": 3}, {"nome": "Esforço", "peso": 2}],
        "matriz": [
            {"ideia": "A", "celulas": [5, 4], "total": 23},
            {"ideia": "B", "celulas": [3, 3], "total": 15},
        ],
        "ranking": [{"ideia": "A", "score": 23, "vencedora": True},
                    {"ideia": "B", "score": 15, "vencedora": False}],
    }
    base.update(campos)
    return {"decisao": base}


# ── quem venceu ──────────────────────────────────────────────────────────────


def test_winner_name_prefere_o_score_ao_flag_do_modelo():
    """Pós-reconciliação o score é o total determinístico da matriz; `vencedora` é
    palpite do modelo. Quando os dois discordam, o número ganha."""
    analise = _decisao(ranking=[{"ideia": "A", "score": 10, "vencedora": True},
                                {"ideia": "B", "score": 42, "vencedora": False}])
    assert _winner_name(analise) == "B"


def test_winner_name_cai_para_o_flag_quando_nao_ha_score():
    analise = _decisao(ranking=[{"ideia": "A", "vencedora": False},
                                {"ideia": "B", "vencedora": True}])
    assert _winner_name(analise) == "B"


def test_winner_name_cai_para_a_matriz_quando_nao_ha_ranking():
    analise = _decisao(ranking=[])
    assert _winner_name(analise) == "A"


def test_winner_name_cai_para_conceito_rank_1():
    analise = {"conceitos": [{"nome": "X", "rank": 2}, {"nome": "Y", "rank": 1}]}
    assert _winner_name(analise) == "Y"


def test_winner_name_sem_base_devolve_none():
    assert _winner_name({}) is None
    assert _winner_name({"decisao": "não é dict"}) is None
    assert _winner_name({"conceitos": []}) is None


# ── o dente da matriz ────────────────────────────────────────────────────────


def test_matriz_integra_nao_acusa_defeito():
    assert _matrix_integrity_defect(_decisao()) == ""


def test_matriz_ausente_so_e_defeito_quando_a_receita_a_declara():
    """Sessão `730a62a55dc1`: decisão VAZIA passou com "Completude ok" pelo juiz.
    O `expected` é o que separa 'a estruturação falhou' de 'a receita não tem matriz'."""
    vazia = {"decisao": {"criterios": [], "matriz": [], "ranking": []}}
    assert _matrix_integrity_defect(vazia, expected=False) == ""
    assert "ausente" in _matrix_integrity_defect(vazia, expected=True)


def test_celula_fora_da_escala_1_a_5_e_defeito():
    """Sessão real `q18-opp-fast`: [4,5,8,9,7,6] passava pelo dente e o recompute /100
    produzia total 130. Nota fora da escala é defeito tanto quanto nota ausente."""
    ruim = _decisao(matriz=[{"ideia": "A", "celulas": [4, 8], "total": 30}])
    assert "fora da escala 1-5" in _matrix_integrity_defect(ruim)


def test_linha_sem_total_numerico_e_defeito():
    ruim = _decisao(matriz=[{"ideia": "A", "celulas": [5, 4], "total": "vinte"}])
    assert "sem células/total numéricos" in _matrix_integrity_defect(ruim)


def test_numero_de_celulas_tem_de_bater_com_o_de_criterios():
    ruim = _decisao(matriz=[{"ideia": "A", "celulas": [5], "total": 15}])
    assert "sem células/total numéricos" in _matrix_integrity_defect(ruim)


def test_ranking_sem_score_numerico_e_defeito():
    ruim = _decisao(ranking=[{"ideia": "A", "score": "alto"}])
    assert "sem score numérico" in _matrix_integrity_defect(ruim)


def test_peso_parcialmente_numerico_e_defeito_mas_ausencia_total_nao():
    """Peso é OPCIONAL (a convenção de peso igual /100 não declara pesos). O defeito é
    só o meio-termo: alguns numéricos e outros não — nem legado íntegro, nem peso-igual
    limpo."""
    sem_peso = _decisao(criterios=[{"nome": "Impacto"}, {"nome": "Esforço"}])
    assert _matrix_integrity_defect(sem_peso) == ""
    meio = _decisao(criterios=[{"nome": "Impacto", "peso": 3}, {"nome": "Esforço"}])
    assert "parcialmente numéricos" in _matrix_integrity_defect(meio)


def test_defeitos_sao_resumidos_em_no_maximo_tres():
    muitos = _decisao(matriz=[{"ideia": f"C{i}", "celulas": [], "total": None}
                              for i in range(5)])
    saida = _matrix_integrity_defect(muitos)
    assert saida.endswith("; …)")
    assert saida.count("sem células/total numéricos") == 3


def test_decisao_que_nao_e_dict_nao_quebra():
    assert _matrix_integrity_defect({"decisao": ["lista"]}) == ""
    assert _matrix_integrity_defect({}) == ""


# ── reconciliação ────────────────────────────────────────────────────────────


def test_reconcile_decisao_recomputa_o_total_e_devolve_a_vencedora():
    """O total vem do recompute em Python, não do que o modelo escreveu — a auditoria
    real pegou 'total fabricado passando limpo'."""
    analise = _decisao(matriz=[{"ideia": "A", "celulas": [5, 4], "total": 999},
                               {"ideia": "B", "celulas": [3, 3], "total": 1}])
    vencedora = _reconcile_decisao(analise)
    assert vencedora in ("A", "B")
    totais = [m["total"] for m in analise["decisao"]["matriz"]]
    assert 999 not in totais


def test_reconcile_decisao_marca_UMA_vencedora():
    analise = _decisao(ranking=[{"ideia": "A", "score": 1, "vencedora": True},
                                {"ideia": "B", "score": 2, "vencedora": True}])
    _reconcile_decisao(analise)
    vencedoras = [r for r in analise["decisao"]["ranking"] if r.get("vencedora")]
    assert len(vencedoras) == 1


def test_reconcile_decisao_sem_decisao_nao_quebra():
    assert _reconcile_decisao({}) is None
    assert _reconcile_decisao({"decisao": None}) is None


def test_reconcile_conceitos_copia_o_numerico_da_matriz_sem_inventar():
    analise = _decisao()
    analise["conceitos"] = [{"nome": "A"}, {"nome": "B"}]
    _reconcile_decisao(analise)
    _reconcile_conceitos(analise)
    a = next(c for c in analise["conceitos"] if c["nome"] == "A")
    assert "score" in a or "rank" in a


def test_reconcile_conceitos_sem_conceitos_nao_quebra():
    assert _reconcile_conceitos({}) is None
    assert _reconcile_conceitos(_decisao()) is None


# ── legenda de cluster na prosa ──────────────────────────────────────────────


def test_apply_cluster_legend_troca_o_id_solto_na_PROSA():
    analise = {"titulo": "G2 lidera a fila",
               "conceitos": [{"nome": "A", "justificativa": "G8 fica para depois"}]}
    # ⚠ a legenda é indexada pelo DÍGITO ("2"), não por "G2": o `_cluster_id_sub`
    # casa `\bG(\d+)\b` e busca pelo grupo capturado.
    _apply_cluster_legend(analise, {"2": "Antifraude no PIX", "8": "Onboarding"})
    assert analise["titulo"] == "Antifraude no PIX lidera a fila"
    assert analise["conceitos"][0]["justificativa"] == "Onboarding fica para depois"


def test_apply_cluster_legend_nao_toca_em_campo_de_NOME():
    """Nome e join ficam de fora: lá o prefixo é estrutura, não prosa — trocar
    quebraria o casamento entre conceitos, matriz e ranking."""
    analise = {"conceitos": [{"nome": "G2, Antifraude"}]}
    _apply_cluster_legend(analise, {"2": "Antifraude no PIX"})
    assert analise["conceitos"][0]["nome"] == "G2, Antifraude"


def test_apply_cluster_legend_engole_o_eco_do_proprio_nome():
    """Sessão `3a59d1cbbaf3`: trocar só o id publicava "Nome Nome" em 5 campos.
    Quando a prosa já escreveu o nome logo depois do id, o eco é engolido."""
    analise = {"titulo": "G6, Antifraude no PIX lidera"}
    _apply_cluster_legend(analise, {"6": "Antifraude no PIX"})
    assert analise["titulo"] == "Antifraude no PIX lidera"


def test_apply_cluster_legend_ignora_id_que_a_legenda_nao_conhece():
    analise = {"titulo": "G9 apareceu do nada."}
    _apply_cluster_legend(analise, {"2": "x"})
    assert "G9" in analise["titulo"]


def test_apply_cluster_legend_com_legenda_vazia_e_no_op():
    analise = {"titulo": "G2 lidera."}
    _apply_cluster_legend(analise, {})
    assert analise["titulo"] == "G2 lidera."


# ── avisos de sizing ─────────────────────────────────────────────────────────


def _conceito_com_sizing(sizing):
    return {"conceitos": [{"nome": "Antifraude no PIX", "sizing": sizing}]}


def test_sizing_sem_premissa_nao_gera_aviso():
    assert _sizing_premissa_avisos({}) == []
    assert _sizing_premissa_avisos(_conceito_com_sizing("texto sem tag")) == []


def test_sizing_com_cadeia_QUE_FECHA_nao_gera_aviso():
    """1.000 × 50 × 12 = 600.000, e o texto anuncia R$ 600 mil. Fecha dentro dos 5%
    de tolerância — nada a avisar."""
    fecha = "R$ 600 mil de receita [premissa: 1.000 × R$ 50 × 12]"
    assert _sizing_premissa_avisos(_conceito_com_sizing(fecha)) == []


def test_sizing_com_cadeia_QUE_NAO_FECHA_gera_aviso():
    """O caso que a régua existe para pegar: a conta declarada dá 600 mil e o texto
    anuncia 4 milhões. Um dos dois está errado, e nenhum juiz de LLM pegaria isso de
    forma confiável — é aritmética, não julgamento."""
    nao_fecha = "R$ 4 milhões de receita [premissa: 1.000 × R$ 50 × 12]"
    avisos = _sizing_premissa_avisos(_conceito_com_sizing(nao_fecha))
    assert len(avisos) == 1
    assert "Antifraude no PIX" in avisos[0]
    assert "nenhum valor do sizing corresponde" in avisos[0]


def test_sizing_exige_cadeia_de_tres_ou_mais_fatores():
    """Conservador por construção: com dois fatores a chance de coincidência é alta
    demais para acusar."""
    assert _sizing_premissa_avisos(_conceito_com_sizing("R$ 100 [premissa: 10 × 20]")) == []


def test_sizing_com_fator_que_nao_parseia_e_ignorado():
    """Só opina quando TODOS os fatores parseiam limpos."""
    sujo = "R$ 4 milhões [premissa: 1.000 × alguns clientes × 12]"
    assert _sizing_premissa_avisos(_conceito_com_sizing(sujo)) == []


def test_sizing_sem_valor_anunciado_nao_tem_com_que_comparar():
    assert _sizing_premissa_avisos(
        _conceito_com_sizing("Sem número [premissa: 1.000 × 50 × 12]")) == []


def test_numero_ptbr_le_as_formas_do_texto_brasileiro():
    from v2.engine.deliverable import _numero_ptbr

    assert _numero_ptbr("4,5", "milhões") == 4_500_000
    assert _numero_ptbr("3.000", None) == 3_000
    assert _numero_ptbr("3,0", "%") == 0.03
    assert _numero_ptbr("2", "bi") == 2_000_000_000
    assert _numero_ptbr("7", "mil") == 7_000
    assert _numero_ptbr("12", None) == 12


# ── o dente da fonte ─────────────────────────────────────────────────────────


def test_fonte_injetada_nao_acusa():
    analise = {"texto": "Afirmação [fonte: setor-financeiro/bnpl.md]."}
    assert _fonte_defect(analise, {"bnpl.md"}, {"bnpl.md"}) == ""


def test_fonte_que_o_agente_nao_podia_ter_lido_acusa():
    """94% das tags do corpus histórico caíam nesta classe: o arquivo existe, mas não
    estava entre as slices daquele spawn."""
    analise = {"texto": "Afirmação [fonte: setor-financeiro/pix.md]."}
    defeito = _fonte_defect(analise, {"bnpl.md"}, {"bnpl.md", "pix.md"})
    assert "não injetada neste spawn: pix.md" in defeito


def test_fonte_inexistente_no_dossie_e_a_outra_classe():
    """16 dos 347 casos do corpus: o arquivo não existe em dossiê nenhum."""
    analise = {"texto": "Afirmação [fonte: setor-financeiro/inventado.md]."}
    assert "inexistente no dossiê: inventado.md" in _fonte_defect(
        analise, {"bnpl.md"}, {"bnpl.md"})


def test_fonte_casa_pelo_nome_base_e_pelo_caminho_inteiro():
    """A tag vem com caminho; o inventário às vezes só tem o nome do arquivo."""
    analise = {"texto": "x [fonte: setor-financeiro/bnpl.md]"}
    assert _fonte_defect(analise, {"setor-financeiro/bnpl.md"}, set()) == ""
    assert _fonte_defect(analise, {"bnpl.md"}, set()) == ""


def test_fonte_sem_conjunto_injetado_desliga_a_regua():
    """`fontes_injetadas=None` é sessão sem captura de dossiê: não se inventa
    reprovação sem inventário."""
    analise = {"texto": "Afirmação [fonte: setor-financeiro/qualquer.md]."}
    assert _fonte_defect(analise, None) == ""


def test_fonte_defect_varre_estrutura_aninhada():
    analise = {"secao": {"itens": [{"texto": "x [fonte: setor-financeiro/a.md]"}]}}
    assert "a.md" in _fonte_defect(analise, set(), {"a.md"})


# ── o dente do entregável de crise ───────────────────────────────────────────
#
# Análogo do `_matrix_integrity_defect` para as receitas de crise/simulação: o
# contrato é 5–8 impactos com enums válidos, postura no enum e 3–5 ações completas.


def _mapa(n=5, **over):
    item = {"area": "Regulatório", "horizonte": "curto prazo", "severidade": "alta",
            "probabilidade": "alta"}
    item.update(over)
    return [dict(item, area=f"Área {i}") for i in range(n)]


def test_mapa_so_e_avaliado_quando_a_receita_o_declara():
    from v2.engine.deliverable import _mapa_integrity_defect

    assert _mapa_integrity_defect({"mapa_impactos": []}, expected=False) == ""


def test_mapa_fora_da_faixa_de_5_a_8_e_defeito():
    from v2.engine.deliverable import _mapa_integrity_defect

    assert "o contrato exige de 5 a 8" in _mapa_integrity_defect(
        {"mapa_impactos": _mapa(3)}, expected=True)
    assert "o contrato exige de 5 a 8" in _mapa_integrity_defect(
        {"mapa_impactos": _mapa(9)}, expected=True)


def test_mapa_integro_nao_acusa():
    from v2.engine.deliverable import _mapa_integrity_defect

    assert _mapa_integrity_defect({"mapa_impactos": _mapa(5)}, expected=True) == ""


def test_impacto_com_enum_invalido_e_defeito():
    from v2.engine.deliverable import _mapa_integrity_defect

    ruim = {"mapa_impactos": _mapa(5) + _mapa(1, horizonte="daqui a pouco")}
    saida = _mapa_integrity_defect(ruim, expected=True)
    assert "sem horizonte/severidade/probabilidade classificáveis" in saida


def test_postura_fora_do_enum_e_defeito():
    from v2.engine.deliverable import _mapa_integrity_defect

    ruim = {"mapa_impactos": _mapa(5),
            "recomendacao_estrategica": {"postura": "Agressiva"}}
    assert "fora do enum" in _mapa_integrity_defect(ruim, expected=True)


# ── as afirmações que vão ao grounding ───────────────────────────────────────


def test_extract_claims_colhe_a_recomendacao_nas_tres_variantes():
    from v2.engine.deliverable import _extract_claims

    for secao, nome_k in (("sintese", "nome_da_recomendacao"),
                          ("recomendacao", "principal"),
                          ("veredito", "opcao_recomendada")):
        claims = _extract_claims({secao: {nome_k: "Corte seletivo",
                                          "racional": "Estende runway."}})
        assert any("Corte seletivo" in c and "Estende runway" in c for c in claims)


def test_extract_claims_colhe_a_recomendacao_estrategica_e_o_custo():
    """A peça central do entregável de crise: postura, síntese e o custo de inação —
    o número que o cliente vai citar."""
    from v2.engine.deliverable import _extract_claims

    claims = _extract_claims({"recomendacao_estrategica": {
        "postura": "Proativa", "sintese_executiva": "Antecipar o ajuste.",
        "custo_de_inacao": "R$ 4,2 mi em 12 meses"}})
    junto = " | ".join(claims)
    assert "Proativa" in junto and "Antecipar o ajuste" in junto
    assert "4,2 mi" in junto


def test_extract_claims_ignora_o_rotulo_de_faltante():
    """`não disponível` é ausência declarada — mandá-la ao grounding faria o
    verificador procurar lastro para um campo que ninguém preencheu."""
    from v2.engine.deliverable import _MISSING, _extract_claims

    claims = _extract_claims({"recomendacao": {"principal": _MISSING,
                                               "racional": _MISSING}})
    assert claims == []


def test_extract_claims_de_analise_vazia():
    from v2.engine.deliverable import _extract_claims

    assert _extract_claims({}) == []


# ── inventário de fontes navegáveis ──────────────────────────────────────────


def test_inventario_monta_a_referencia_navegavel():
    from v2.engine.deliverable import _inventario_de_fontes

    analise = {"texto": "Afirmação [fonte: setor-financeiro/bnpl.md]."}
    inv = _inventario_de_fontes(analise, None)
    assert len(inv) == 1
    ref = inv[0]
    assert ref["ref"] == "setor-financeiro/bnpl.md"
    assert (ref["dossie"], ref["arquivo"]) == ("setor-financeiro", "bnpl.md")
    assert ref["tipo"] == "dossie"
    assert ref["id"] and " " not in ref["id"]


def test_inventario_deduplica_e_preserva_a_ordem_de_aparicao():
    """Ordem estável entre builds: o front não reordena."""
    from v2.engine.deliverable import _inventario_de_fontes

    analise = {"a": "x [fonte: d/b.md]", "b": "y [fonte: d/a.md]",
               "c": "z [fonte: d/b.md]"}
    refs = [r["ref"] for r in _inventario_de_fontes(analise, None)]
    assert refs == ["d/b.md", "d/a.md"]


def test_inventario_marca_como_registro_o_que_nao_parece_arquivo():
    from v2.engine.deliverable import _inventario_de_fontes

    inv = _inventario_de_fontes({"t": "x [fonte: fase 3 do debate]"}, None)
    assert inv == [] or inv[0]["tipo"] == "registro"


def test_inventario_de_analise_sem_fonte_e_vazio():
    from v2.engine.deliverable import _inventario_de_fontes

    assert _inventario_de_fontes({"texto": "sem tag nenhuma"}, None) == []


# ── normalização dos nomes na recomendação ───────────────────────────────────
#
# O prefixo "G<n>," tem semântica de JOIN nos campos estruturados e é ruído na
# prosa. Esta função separa as duas coisas: tira o prefixo onde ele casa com um
# card, aprende o par ID→nome no caminho, e usa esse mapa para trocar o ID solto
# na prosa. ID sem par fica intacto — código visível é melhor que nome errado.


def _analise_com_cards():
    return {
        "conceitos": [{"nome": "Antifraude no PIX"}, {"nome": "Onboarding digital"}],
        "decisao": {"eliminados": [{"conceito": "Cashback progressivo"}]},
        "recomendacao": {
            "principal": "G2 é a aposta.",
            "racional": "G2 resolve o gargalo; G9 fica de fora.",
            "recomendados": [{"conceito": "G2, Antifraude no PIX"}],
            "descartados": [{"conceito": "G7, Cashback progressivo"}],
            "plano_de_acao": [{"oportunidade": "G3, Onboarding digital",
                               "acao": "Rodar piloto de G3."}],
        },
    }


def test_recomendacao_perde_o_prefixo_nos_campos_estruturados():
    from v2.engine.deliverable import _reconcile_recomendacao

    analise = _analise_com_cards()
    _reconcile_recomendacao(analise)
    rec = analise["recomendacao"]
    assert rec["recomendados"][0]["conceito"] == "Antifraude no PIX"
    assert rec["descartados"][0]["conceito"] == "Cashback progressivo"
    assert rec["plano_de_acao"][0]["oportunidade"] == "Onboarding digital"


def test_recomendacao_troca_o_id_na_prosa_usando_o_mapa_aprendido():
    """O mapa ID→nome sai das ocorrências prefixadas dos campos estruturados — não é
    tabela fixa nem palpite."""
    from v2.engine.deliverable import _reconcile_recomendacao

    analise = _analise_com_cards()
    _reconcile_recomendacao(analise)
    rec = analise["recomendacao"]
    assert rec["principal"] == "Antifraude no PIX é a aposta."
    assert "Antifraude no PIX resolve o gargalo" in rec["racional"]
    assert rec["plano_de_acao"][0]["acao"] == "Rodar piloto de Onboarding digital."


def test_id_sem_par_no_mapa_fica_intacto():
    """Código visível < nome errado: G9 não aparece em card nenhum e não é adivinhado."""
    from v2.engine.deliverable import _reconcile_recomendacao

    analise = _analise_com_cards()
    _reconcile_recomendacao(analise)
    assert "G9" in analise["recomendacao"]["racional"]


def test_prefixo_sem_card_correspondente_nao_e_removido():
    from v2.engine.deliverable import _reconcile_recomendacao

    analise = {"conceitos": [{"nome": "Antifraude no PIX"}],
               "recomendacao": {"recomendados": [{"conceito": "G5, Coisa que não existe"}]}}
    _reconcile_recomendacao(analise)
    assert analise["recomendacao"]["recomendados"][0]["conceito"] == "G5, Coisa que não existe"


def test_receita_sem_recomendacao_dict_nao_e_tocada():
    from v2.engine.deliverable import _reconcile_recomendacao

    analise = {"recomendacao": "texto solto"}
    _reconcile_recomendacao(analise)
    assert analise["recomendacao"] == "texto solto"
    assert _reconcile_recomendacao({}) is None

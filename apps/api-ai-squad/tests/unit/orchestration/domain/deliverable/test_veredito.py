"""The verdict rules (W2, QG-01 pure part).

The first block is the parity port of the PURE tests of the legacy
``tests/test_v2_verification.py`` (the judge/grounding calls with a provider belong to W5 and
``_response_format`` to W3). The second block covers what the legacy left untested:
consolidation of samples, grounding accusation with the cut proof, the verdict dump.
"""

from dataclasses import replace

from app.modules.orchestration.domain.deliverable.veredito import (
    CANONICAL_DIMENSIONS,
    JUDGE_SAMPLE_TEMPERATURE,
    JUDGE_TEMPERATURE,
    VERDICT_RULES,
    Verdict,
    VerdictClaim,
    VerdictDimension,
    VerdictItem,
    acusa_claims,
    aplica_grounding,
    citacao_confere,
    claims_do_grounding,
    consolida_amostras,
    corpus_para_grounding,
    derive_verdict,
    dimensoes_da_rubrica,
    dimensoes_do_enum,
    finaliza_veredito,
    item_sem_lastro,
    maior_corrida,
    majority,
    norm_dimensao,
    norm_txt,
    o_corte_escondeu,
    rebaixa_acusacao_sem_lastro,
    severidade_das_dimensoes,
    severidades_da_rubrica,
    temperatura_do_juiz,
    to_verdict,
    verdict_indisponivel,
)

RUBRICA = """
| Dimensão | Como avaliar | Severidade se violada |
|---|---|---|
| Aderência ao briefing | ... | alta |
| Rastreabilidade | ... | media |
| Clareza | ... | baixa |
"""

# ── legacy parity: dimension name normalization ──────────────────────────────


def test_norm_dimensao_tira_acento_caixa_e_cauda() -> None:
    assert norm_dimensao("Aderência ao briefing") == norm_dimensao("aderencia ao briefing")
    assert norm_dimensao("Clareza: o texto") == norm_dimensao("clareza")


def test_norm_dimensao_colapsa_espaco() -> None:
    assert norm_dimensao("  Duas   palavras  ") == norm_dimensao("duas palavras")


# ── legacy parity: reading the rubric ────────────────────────────────────────


def test_dimensoes_da_rubrica_le_a_tabela() -> None:
    nomes = dimensoes_da_rubrica(RUBRICA)
    assert "Aderência ao briefing" in nomes
    assert len(nomes) == 3


def test_rubrica_ausente_devolve_lista_vazia() -> None:
    assert dimensoes_da_rubrica(None) == []
    assert dimensoes_da_rubrica("") == []
    assert dimensoes_da_rubrica("texto sem tabela") == []


# ── legacy parity: the derived verdict ───────────────────────────────────────


def test_dimensao_em_falha_reprova() -> None:
    assert derive_verdict([VerdictDimension(dimensao="X", status="falha")], []) == "fail"


def test_dimensao_nao_avaliada_reprova_tanto_quanto_falha() -> None:
    for status in ("nao avaliado", "não avaliado"):
        assert derive_verdict([VerdictDimension(dimensao="X", status=status)], []) == "fail"


def test_item_de_severidade_alta_reprova() -> None:
    dims = [VerdictDimension(dimensao="X", status="ok")]
    assert derive_verdict(dims, [VerdictItem(severidade="alta", item="y")]) == "fail"


def test_item_de_severidade_baixa_vira_pass_COM_RESSALVAS() -> None:  # noqa: N802 (legacy name)
    dims = [VerdictDimension(dimensao="X", status="ok")]
    assert derive_verdict(dims, [VerdictItem(severidade="baixa", item="y")]) == "pass-com-ressalvas"


def test_tudo_ok_aprova() -> None:
    assert derive_verdict([VerdictDimension(dimensao="X", status="ok")], []) == "pass"


def test_severidade_da_rubrica_promove_o_item() -> None:
    dims = [VerdictDimension(dimensao="Clareza", status="falha")]
    assert derive_verdict(dims, []) == "fail"
    com_regua = derive_verdict(dims, [], severidades={norm_dimensao("Clareza"): "baixa"})
    assert com_regua == "pass-com-ressalvas"


def test_majority_decide_por_voto() -> None:
    assert majority(["pass", "pass", "fail"]) == "pass"
    assert majority(["fail", "fail", "pass"]) == "fail"
    assert majority(["pass"]) == "pass"


# ── legacy parity: grounding corpus and quotes ───────────────────────────────


def test_corpus_para_grounding_recorta_as_secoes_pedidas() -> None:
    texto = "## A\nconteúdo A\n## B\nconteúdo B\n"
    assert "conteúdo A" in corpus_para_grounding(texto, ["A"])


def test_corpus_para_grounding_sem_secoes_devolve_o_inteiro() -> None:
    assert "conteúdo A" in corpus_para_grounding("## A\nconteúdo A\n", None)


def test_citacao_confere_quando_o_trecho_esta_no_corpus() -> None:
    assert (
        citacao_confere("bnpl cresce 12%", "o mercado de bnpl cresce 12% ao ano no brasil") is True
    )


def test_citacao_nao_confere_quando_o_trecho_nao_existe() -> None:
    assert citacao_confere("o pix parcelado dobrou", "o mercado de bnpl cresce 12% ao ano") is False


def test_rebaixa_acusacao_sem_lastro_vira_media() -> None:
    verdict = Verdict(veredito="fail", claims=(VerdictClaim(claim="x"),))
    saida = rebaixa_acusacao_sem_lastro(verdict, "corpus qualquer")
    assert isinstance(saida, Verdict)


# ── new: the verdict model and the judge JSON ────────────────────────────────


def test_model_dump_tem_as_chaves_e_a_ordem_do_legado() -> None:
    v = Verdict(
        veredito="pass",
        dimensoes=(VerdictDimension(dimensao="X", status="ok"),),
        itens=(VerdictItem(severidade="baixa", item="y"),),
        claims=(VerdictClaim(claim="c", suporte="parcial"),),
        vereditos_por_amostra=("pass",),
        itens_por_amostra=(1,),
    )
    dump = v.model_dump()
    assert list(dump) == [
        "veredito",
        "dimensoes",
        "itens",
        "ok",
        "veredito_llm",
        "claims",
        "grounding_ok",
        "itens_rebaixados",
        "citacoes_conferiveis",
        "itens_alta",
        "itens_alta_grounding",
        "corpus_grounding_cortado",
        "claims_rebaixadas_por_corte",
        "amostras_perdidas",
        "amostras_perdidas_motivo",
        "amostras_relidas",
        "vereditos_por_amostra",
        "itens_por_amostra",
    ]
    assert dump["dimensoes"] == [
        {"dimensao": "X", "status": "ok", "observacao": "", "severidade": ""}
    ]
    assert dump["itens"] == [{"severidade": "baixa", "item": "y", "citacao": ""}]
    assert dump["claims"] == [{"claim": "c", "suporte": "parcial", "fonte": ""}]
    assert dump["vereditos_por_amostra"] == ["pass"]


def test_to_verdict_normaliza_e_descarta_entradas_sem_nome() -> None:
    v = to_verdict(
        {
            "veredito": " PASS ",
            "dimensoes": [
                {"dimensao": " A ", "status": " OK", "observacao": " o "},
                {"dimensao": ""},
                "x",
            ],
            "itens": [{"severidade": "ALTA", "item": " i ", "citacao": " c "}, {"item": "  "}],
        }
    )
    assert v.veredito == "pass"
    assert v.ok is True
    assert v.dimensoes == (VerdictDimension(dimensao="A", status="ok", observacao="o"),)
    assert v.itens == (VerdictItem(severidade="alta", item="i", citacao="c"),)


def test_claims_do_grounding() -> None:
    claims = claims_do_grounding(
        {"claims": [{"claim": " a ", "suporte": " SEM-LASTRO ", "fonte": " f "}, {"claim": ""}, 3]}
    )
    assert claims == [VerdictClaim(claim="a", suporte="sem-lastro", fonte="f")]
    assert claims_do_grounding({}) == []


def test_derive_verdict_aceita_dicts() -> None:
    assert derive_verdict([{"dimensao": "X", "status": "ok"}], [{"severidade": "media"}]) == (
        "pass-com-ressalvas"
    )
    assert derive_verdict([{"dimensao": "X", "status": "ressalva"}], None) == "pass-com-ressalvas"
    assert derive_verdict(None, None) == "pass"


def test_majority_empate_vai_para_o_mais_severo_e_rotulo_estranho_cai_no_primeiro() -> None:
    assert majority(["pass", "fail"]) == "fail"
    assert majority(["pass-com-ressalvas", "pass"]) == "pass-com-ressalvas"
    assert majority(["x", "y"]) == "x"


def test_severidades_e_enum_combinam_canonicas_e_rubrica() -> None:
    sev = severidades_da_rubrica(RUBRICA)
    assert sev[norm_dimensao("Acionabilidade")] == "alta"
    assert sev[norm_dimensao("Rastreabilidade")] == "media"
    assert severidade_das_dimensoes("| X | y | Média |") == {"x": "media"}
    enum = dimensoes_do_enum(None, RUBRICA)
    assert enum[: len(CANONICAL_DIMENSIONS)] == list(CANONICAL_DIMENSIONS)
    assert enum[len(CANONICAL_DIMENSIONS) :] == [
        "Aderência ao briefing",
        "Rastreabilidade",
        "Clareza",
    ]
    assert dimensoes_do_enum(["Clareza"], RUBRICA) == [
        "Clareza",
        "Aderência ao briefing",
        "Rastreabilidade",
    ]


def test_temperatura_do_juiz() -> None:
    assert temperatura_do_juiz(0) == JUDGE_TEMPERATURE
    assert temperatura_do_juiz(1) == JUDGE_TEMPERATURE
    assert temperatura_do_juiz(3) == JUDGE_SAMPLE_TEMPERATURE


# ── new: accuser grounding ───────────────────────────────────────────────────

CORPUS = "Entregável: o mercado de bnpl cresce 12% ao ano no brasil."


def _alta(citacao: str, item: str = "acusação") -> VerdictItem:
    return VerdictItem(severidade="alta", item=item, citacao=citacao)


def test_rebaixa_sem_alta_so_conta() -> None:
    v = rebaixa_acusacao_sem_lastro(
        Verdict(itens=(VerdictItem(severidade="media", item="m"),)), CORPUS
    )
    assert v.itens_alta == 0
    assert v.citacoes_conferiveis is None


def test_rebaixa_quando_ninguem_cita_nao_desarma_o_gate() -> None:
    v = rebaixa_acusacao_sem_lastro(Verdict(itens=(_alta(""),), citacoes_conferiveis=3), CORPUS)
    assert v.itens[0].severidade == "alta"
    assert v.itens_alta == 1
    assert v.citacoes_conferiveis is None


def test_rebaixa_so_o_alta_cuja_citacao_nao_confere() -> None:
    v = rebaixa_acusacao_sem_lastro(
        Verdict(
            itens=(
                _alta("bnpl cresce 12% ao ano", "boa"),
                VerdictItem(severidade="baixa", item="b", citacao="x"),
                _alta("o pix parcelado dobrou de tamanho", "ruim"),
            )
        ),
        CORPUS,
    )
    assert [i.severidade for i in v.itens] == ["alta", "baixa", "media"]
    assert v.itens[2].item == "ruim [rebaixado: citação não confere com o material julgado]"
    assert (v.itens_alta, v.itens_rebaixados, v.citacoes_conferiveis) == (2, 1, 1)


def test_citacao_curta_nunca_confere_e_parafrase_com_80_por_cento_confere() -> None:
    assert citacao_confere("bnpl", norm_txt(CORPUS)) is False
    assert citacao_confere("mercado bnpl cresce brasil", norm_txt(CORPUS)) is True


def test_consolida_amostras_pela_maioria_derivada() -> None:
    ok = Verdict(
        veredito="pass",
        dimensoes=(VerdictDimension(dimensao="Clareza", status="ok"),),
        citacoes_conferiveis=1,
        itens_rebaixados=1,
    )
    falha = Verdict(
        veredito="pass",
        dimensoes=(VerdictDimension(dimensao="Clareza", status="falha"),),
        itens=(_alta("x"),),
        itens_rebaixados=2,
    )
    sev = severidades_da_rubrica(RUBRICA)
    v = consolida_amostras([falha, ok, ok], ["Timeout: x"], 1, VERDICT_RULES, sev)
    assert v.vereditos_por_amostra == ("fail", "pass", "pass")
    assert v.veredito_llm == "pass"
    assert v.dimensoes == (VerdictDimension(dimensao="Clareza", status="ok", severidade="baixa"),)
    assert v.itens_por_amostra == (1, 0, 0)
    assert v.itens_rebaixados == 4
    assert v.itens_alta == 0
    assert (v.amostras_perdidas, v.amostras_perdidas_motivo, v.amostras_relidas) == (
        1,
        "Timeout: x",
        1,
    )
    assert v.citacoes_conferiveis == 2


def test_verdict_indisponivel() -> None:
    v = verdict_indisponivel(["A: b", "C: d"], 1)
    assert (v.veredito, v.ok, v.amostras_perdidas, v.amostras_perdidas_motivo) == (
        "não disponível",
        False,
        2,
        "A: b",
    )
    assert verdict_indisponivel([], 0).amostras_perdidas_motivo == ""


def test_item_sem_lastro() -> None:
    assert item_sem_lastro("c", rebaixado=False) == VerdictItem(
        severidade="alta", item="afirmação sem lastro nos registros da sessão: «c»"
    )
    rebaixado = item_sem_lastro("c", rebaixado=True)
    assert rebaixado.severidade == "media"
    assert rebaixado.item.endswith("no trecho que o corte tirou do verificador]")


FRASE = "o mercado de bnpl cresce muito rapido entre empresas pequenas brasileiras"


def test_o_corte_escondeu_so_quando_o_trecho_existe_e_saiu_do_recorte() -> None:
    inteiro = "## A\nnada\n## B\n" + FRASE
    assert maior_corrida(FRASE, "mercado bnpl cresce muito rapido") == 5
    assert o_corte_escondeu(FRASE, inteiro, "## A\nnada") is True
    assert o_corte_escondeu(FRASE, inteiro, inteiro) is False
    assert o_corte_escondeu("algo que ninguem escreveu aqui", inteiro, "") is False


def test_acusa_claims_rebaixa_pelo_corte_e_conta_o_que_ficou_alta() -> None:
    artefatos = "\n## Fase 1\n" + "x " * 200 + "\n## Fase 2\n" + "y " * 200 + FRASE
    graded = [
        VerdictClaim(claim=FRASE, suporte="sem-lastro"),
        VerdictClaim(claim="afirmação inventada pelo modelo", suporte="sem-lastro"),
        VerdictClaim(claim="ok", suporte="suportada"),
    ]
    v = acusa_claims(
        Verdict(), graded, artefatos, ["Fase 1", "Fase 2"], section_max_chars=100, max_chars=150
    )
    assert v.grounding_ok is False
    assert v.corpus_grounding_cortado > 0
    assert v.claims_rebaixadas_por_corte == 1
    assert [i.severidade for i in v.itens] == ["media", "alta"]
    assert v.itens_alta_grounding == 1


def test_aplica_grounding_sem_claims_so_grava_a_lista_vazia() -> None:
    v = aplica_grounding(Verdict(itens=(_alta("x"),)), [], "texto", None)
    assert v.claims == ()
    assert v.grounding_ok is None


def test_aplica_grounding_e_finaliza_veredito() -> None:
    graded = [VerdictClaim(claim="inventada", suporte="sem-lastro")]
    v = aplica_grounding(Verdict(veredito="pass"), graded, "## A\ntexto", None)
    assert v.claims == tuple(graded)
    assert v.itens[0].severidade == "alta"
    assert finaliza_veredito(v).veredito == "fail"
    assert finaliza_veredito(replace(v, itens=())).veredito == "pass"

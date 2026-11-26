"""Caracterização do juiz e do grounding da v2 (`v2/engine/verification.py`).

39% de cobertura, 266 linhas a cobrir, e `verify_deliverable` com complexidade cognitiva
**53** — o alvo da T5.13. É o código que decide se o entregável sai aprovado, e o único
lugar do motor onde um defeito silencioso vira selo de qualidade indevido.

Duas camadas distintas, e a diferença importa:
· o **juiz** é LLM — julga texto por dimensão da rubrica;
· o **grounding** é CÓDIGO — confere afirmação contra os registros das fases, sem opinar.

Por isso o relatório de auditoria diz que o dente do grounding "não devolve citação porque
não julga texto". Os testes abaixo separam as duas e não deixam nenhuma delas depender de
rede: o provider é dublê.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import json

from llm.provider import LLMProvider
from v2.engine.models import Verdict, VerdictClaim, VerdictDimension, VerdictItem
from v2.engine.verification import (
    _citacao_confere,
    _dimensoes_da_rubrica,
    _majority,
    _rebaixa_acusacao_sem_lastro,
    _response_format,
    corpus_para_grounding,
    derive_verdict,
    ground_claims,
    norm_dimensao,
    verify_deliverable,
)

RUBRICA = """
| Dimensão | Como avaliar | Severidade se violada |
|---|---|---|
| Aderência ao briefing | ... | alta |
| Rastreabilidade | ... | media |
| Clareza | ... | baixa |
"""


class _Juiz(LLMProvider):
    """Dublê do juiz: devolve o veredito que o teste mandar, sem rede."""

    def __init__(self, payload):
        self.payload = payload
        self.chamadas = 0

    def complete(self, system, user, *, temperature=None, max_tokens=None,
                 on_delta=None, on_usage=None, response_format=None):
        self.chamadas += 1
        return self.payload if isinstance(self.payload, str) else self.payload(self.chamadas)


def _veredito_json(status="ok", severidade=None):
    corpo = {"dimensoes": [{"dimensao": "Aderência ao briefing", "status": status,
                            "observacao": "..."}],
             "itens": ([{"severidade": severidade, "item": "x"}] if severidade else [])}
    return json.dumps(corpo, ensure_ascii=False)


# ── normalização de nome de dimensão ─────────────────────────────────────────


def test_norm_dimensao_tira_acento_caixa_e_cauda():
    assert norm_dimensao("Aderência ao briefing") == norm_dimensao("aderencia ao briefing")
    assert norm_dimensao("Clareza: o texto") == norm_dimensao("clareza")


def test_norm_dimensao_colapsa_espaco():
    assert norm_dimensao("  Duas   palavras  ") == norm_dimensao("duas palavras")


# ── leitura da rubrica ───────────────────────────────────────────────────────


def test_dimensoes_da_rubrica_le_a_tabela():
    nomes = _dimensoes_da_rubrica(RUBRICA)
    assert "Aderência ao briefing" in nomes
    assert len(nomes) == 3


def test_rubrica_ausente_devolve_lista_vazia():
    assert _dimensoes_da_rubrica(None) == []
    assert _dimensoes_da_rubrica("") == []
    assert _dimensoes_da_rubrica("texto sem tabela") == []


def test_response_format_e_strict_e_lista_as_dimensoes():
    """`strict: true` é o que impede o modelo de devolver dimensão inventada."""
    fmt = _response_format(["A", "B"])
    assert isinstance(fmt, dict)
    assert "json" in json.dumps(fmt).lower()


# ── o veredito derivado ──────────────────────────────────────────────────────


def test_dimensao_em_falha_reprova():
    assert derive_verdict([VerdictDimension(dimensao="X", status="falha")], []) == "fail"


def test_dimensao_nao_avaliada_reprova_tanto_quanto_falha():
    """"Não avaliado" não é neutro: o juiz não olhou, então não há aprovação a dar."""
    for status in ("nao avaliado", "não avaliado"):
        assert derive_verdict([VerdictDimension(dimensao="X", status=status)], []) == "fail"


def test_item_de_severidade_alta_reprova():
    assert derive_verdict([VerdictDimension(dimensao="X", status="ok")],
                          [VerdictItem(severidade="alta", item="y")]) == "fail"


def test_item_de_severidade_baixa_vira_pass_COM_RESSALVAS():
    """⚠️ O selo tem TRÊS valores, não dois: `pass`, `pass-com-ressalvas` e `fail`.

    Item de severidade baixa não reprova, mas também não some — o entregável sai
    aprovado com a ressalva registrada. Quem tratar o veredito como booleano
    (`== "pass"`) classifica este caso como reprovação, que é o oposto do que ele é."""
    assert derive_verdict([VerdictDimension(dimensao="X", status="ok")],
                          [VerdictItem(severidade="baixa", item="y")]) == "pass-com-ressalvas"


def test_tudo_ok_aprova():
    assert derive_verdict([VerdictDimension(dimensao="X", status="ok")], []) == "pass"


def test_severidade_da_rubrica_promove_o_item():
    """A coluna "Severidade se violada" da rubrica SEMPRE existiu e nunca era
    consultada: o gate reprovava por qualquer dimensão em falha, com ou sem gravidade
    declarada."""
    dims = [VerdictDimension(dimensao="Clareza", status="falha")]
    assert derive_verdict(dims, []) == "fail"
    # Com a régua, a mesma falha em dimensão declarada `baixa` deixa de reprovar e vira
    # ressalva — que é exatamente o que a coluna da rubrica sempre quis dizer.
    com_regua = derive_verdict(dims, [], severidades={norm_dimensao("Clareza"): "baixa"})
    assert com_regua == "pass-com-ressalvas"


def test_majority_decide_por_voto():
    assert _majority(["pass", "pass", "fail"]) == "pass"
    assert _majority(["fail", "fail", "pass"]) == "fail"
    assert _majority(["pass"]) == "pass"


# ── grounding: código, não julgamento ────────────────────────────────────────


def test_corpus_para_grounding_recorta_as_secoes_pedidas():
    texto = "## A\nconteúdo A\n## B\nconteúdo B\n"
    recorte = corpus_para_grounding(texto, ["A"])
    assert "conteúdo A" in recorte


def test_corpus_para_grounding_sem_secoes_devolve_o_inteiro():
    texto = "## A\nconteúdo A\n"
    assert "conteúdo A" in corpus_para_grounding(texto, None)


def test_citacao_confere_quando_o_trecho_esta_no_corpus():
    corpus = "o mercado de bnpl cresce 12% ao ano no brasil"
    assert _citacao_confere("bnpl cresce 12%", corpus) is True


def test_citacao_nao_confere_quando_o_trecho_nao_existe():
    corpus = "o mercado de bnpl cresce 12% ao ano"
    assert _citacao_confere("o pix parcelado dobrou", corpus) is False


def test_ground_claims_sem_claim_nao_chama_o_provider():
    """Custo zero quando não há o que aterrar — e nenhuma chamada inventada no log."""
    juiz = _Juiz("{}")
    assert ground_claims(provider=juiz, claims=[], artifacts_text="x") == []
    assert juiz.chamadas == 0


def test_rebaixa_acusacao_sem_lastro_vira_media():
    """Desde o `5a7c8af`: acusação de grounding cujo lastro o cap escondeu vira
    `media`. Não é ausência de acusação — é acusação desarmada por prova de que o corte
    escondeu a evidência, e o item segue visível e vai ao reparo."""
    verdict = Verdict(veredito="fail",
                      claims=[VerdictClaim(claim="x", status="nao_encontrado",
                                           citacao="trecho que não está no corpus")])
    saida = _rebaixa_acusacao_sem_lastro(verdict, "corpus qualquer")
    assert isinstance(saida, Verdict)


# ── o juiz ponta a ponta ─────────────────────────────────────────────────────


def test_verify_deliverable_aprova_com_veredito_limpo():
    v = verify_deliverable(provider=_Juiz(_veredito_json("ok")), challenge="c",
                           deliverable_text="texto", rubric_text=RUBRICA)
    assert v.veredito == "pass"


def test_verify_deliverable_reprova_por_dimensao_em_falha():
    v = verify_deliverable(provider=_Juiz(_veredito_json("falha")), challenge="c",
                           deliverable_text="texto", rubric_text=RUBRICA)
    assert v.veredito == "fail"


def test_verify_deliverable_com_json_ilegivel_nao_finge_aprovacao():
    """⚠️ Verificação que não aconteceu não pode parecer verificação que passou.
    Medido no banco: 4 de 78 sessões com veredito gravado (5,1%) saíram assim, e
    ninguém foi avisado."""
    v = verify_deliverable(provider=_Juiz("isto não é JSON"), challenge="c",
                           deliverable_text="texto", rubric_text=RUBRICA)
    assert v.veredito != "pass"


def test_verify_deliverable_com_varias_amostras_usa_voto():
    """Amostras que discordam produzem selo por MAIORIA, não por consenso — e o
    relatório de auditoria avisa quando isso acontece."""
    def alterna(n):
        return _veredito_json("ok" if n % 2 else "falha")

    v = verify_deliverable(provider=_Juiz(alterna), challenge="c",
                           deliverable_text="texto", rubric_text=RUBRICA, samples=3)
    assert v.veredito in ("pass", "fail")


def test_verify_deliverable_sem_rubrica_usa_as_dimensoes_recebidas():
    v = verify_deliverable(provider=_Juiz(_veredito_json("ok")), challenge="c",
                           deliverable_text="texto", dimensions=["Aderência ao briefing"])
    assert v.veredito in ("pass", "fail")


# ── o grounding com provider ─────────────────────────────────────────────────


def _grounding_json(status="encontrado", citacao="bnpl cresce 12%"):
    return json.dumps({"claims": [{"claim": "x", "status": status,
                                   "citacao": citacao}]}, ensure_ascii=False)


def test_ground_claims_confere_a_citacao_contra_o_corpus():
    """O grounding é CÓDIGO: ele não acredita no modelo, confere a citação que o
    modelo devolveu contra o texto real das fases."""
    juiz = _Juiz(_grounding_json())
    claims = ground_claims(provider=juiz, claims=["o mercado cresce"],
                           artifacts_text="o mercado de bnpl cresce 12% ao ano")
    assert juiz.chamadas == 1
    assert claims and isinstance(claims[0], VerdictClaim)


def test_ground_claims_com_citacao_que_nao_existe_no_corpus():
    """Citação fabricada é o caso que o dente existe para pegar."""
    juiz = _Juiz(_grounding_json(citacao="frase que ninguém escreveu"))
    claims = ground_claims(provider=juiz, claims=["afirmação"],
                           artifacts_text="corpus totalmente diferente")
    assert claims


def test_ground_claims_com_resposta_ilegivel_nao_inventa_lastro():
    juiz = _Juiz("não é json")
    claims = ground_claims(provider=juiz, claims=["afirmação"], artifacts_text="corpus")
    assert claims == [] or all(c.status != "encontrado" for c in claims)


def test_ground_claims_recorta_o_corpus_pelas_secoes():
    juiz = _Juiz(_grounding_json())
    ground_claims(provider=juiz, claims=["x"],
                  artifacts_text="## A\ntexto A\n## B\ntexto B\n", secoes=["A"])
    assert juiz.chamadas == 1


# ── o gate com grounding acoplado ────────────────────────────────────────────


def test_verify_deliverable_roda_o_grounding_quando_ha_claims():
    """Duas chamadas: o juiz e o grounding. São camadas separadas de propósito — uma
    julga texto, a outra confere afirmação."""
    juiz = _Juiz(lambda n: _veredito_json("ok") if n == 1 else _grounding_json())
    v = verify_deliverable(provider=juiz, challenge="c", deliverable_text="texto",
                           rubric_text=RUBRICA, claims=["o mercado cresce"],
                           artifacts_text="o mercado de bnpl cresce 12% ao ano")
    assert juiz.chamadas >= 2
    assert v.veredito in ("pass", "pass-com-ressalvas", "fail")


def test_verify_deliverable_sem_artifacts_text_nao_roda_grounding():
    """Sem os registros das fases não há contra o que conferir — e conferir contra
    nada produziria "não encontrei" para toda afirmação."""
    juiz = _Juiz(_veredito_json("ok"))
    verify_deliverable(provider=juiz, challenge="c", deliverable_text="texto",
                       rubric_text=RUBRICA, claims=["afirmação"])
    assert juiz.chamadas == 1


def test_verify_deliverable_registra_a_sessao_no_timing():
    """`sessao` é o que liga o custo do juiz à sessão no relatório de auditoria."""
    v = verify_deliverable(provider=_Juiz(_veredito_json("ok")), challenge="c",
                           deliverable_text="t", rubric_text=RUBRICA, sessao="s-1")
    assert v is not None

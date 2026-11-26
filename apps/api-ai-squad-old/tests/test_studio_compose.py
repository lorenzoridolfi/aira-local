"""`studio_compose`: o pedido e a conferência do elenco, sem banco e sem LLM.

A rota (`test_pg_routes_studio_experts.py`) prova que os dados saem do banco; aqui é o que
o porte do mock garante sobre o texto do prompt e sobre o que o modelo devolve.
"""

from __future__ import annotations

import studio_compose as sc
from ai_crew.scoping import ExpertVisivel

ENTRADA = sc.Entrada(
    nome="Comitê de precificação",
    decisao="Entrar ou não no mercado B2B?",
    objetivo="Crescer receita recorrente",
    verdade="",
    contexto="Fintech regulada pelo BCB",
)
PAPEIS = [
    sc.Papel(role_id="analista", arquetipo="expert", hint="lê números"),
    sc.Papel(role_id="cetico", arquetipo="evaluator", hint="procura o furo"),
]


def _agente(slug: str, nome: str = "", desc: str = "um agente", tenant: str | None = None):
    return ExpertVisivel(
        expert_id=hash(slug) & 0xFFFF, slug=slug, name=nome or slug, archetype="expert",
        description=desc, tensions=("custo x prazo",), tenant_id=tenant,
    )


AGENTES = [_agente("analista-de-precos", "Analista de preços"), _agente("advogado-do-diabo")]


def _escolhas(*itens: dict) -> sc.EscolhasModel:
    return sc.EscolhasModel(escolhas=list(itens))


# ── O pedido ─────────────────────────────────────────────────────────────────


def test_o_system_traz_as_regras_de_elenco_do_mock():
    """SES-01."""
    for regra in (
        "Comece pela decisão",
        "O contexto escolhe o domínio",
        "Só slugs do acervo",
        "deixe `agente` nulo e descreva em `novo` a lente que falta",
        "Um agente ocupa no máximo um papel",
        "motivo",
    ):
        assert regra in sc.SYSTEM, regra


def test_o_system_nao_pede_fases_nem_entregavel():
    """D-1: só o elenco. Pedir processo à LLM produziria um JSON que ninguém lê."""
    assert "synthesis" not in sc.SYSTEM and "entregável" not in sc.SYSTEM.lower()


def test_o_prompt_leva_o_bloco_1_e_omite_o_vazio():
    """SES-02: `verdade` vazia não vira linha com rótulo e nada depois."""
    prompt = sc.prompt_do_usuario(ENTRADA, PAPEIS, AGENTES)

    assert "Decisão que o squad ajuda a tomar: Entrar ou não no mercado B2B?" in prompt
    assert "Objetivo maior: Crescer receita recorrente" in prompt
    assert "Contexto (domínio, situação, vocabulário): Fintech regulada pelo BCB" in prompt
    assert "O que precisa ser verdade" not in prompt


def test_decisao_nao_declarada_e_dita():
    prompt = sc.prompt_do_usuario(sc.Entrada(nome="X"), PAPEIS, AGENTES)

    assert "Decisão que o squad ajuda a tomar: (não declarada)" in prompt


def test_uma_linha_por_agente_e_por_papel_na_ordem():
    """SES-03/04."""
    prompt = sc.prompt_do_usuario(ENTRADA, PAPEIS, AGENTES)

    assert (
        "- analista-de-precos — Analista de preços [expert]: um agente · tensões: custo x prazo"
        in prompt
    )
    assert prompt.index("- analista [expert]: lê números") < prompt.index(
        "- cetico [evaluator]: procura o furo"
    )


def test_descricao_longa_e_cortada_em_uma_linha():
    longa = "palavra " * 100
    prompt = sc.prompt_do_usuario(ENTRADA, PAPEIS, [_agente("prolixo", desc=longa)])

    (linha,) = [x for x in prompt.splitlines() if x.startswith("- prolixo")]
    assert "…" in linha and len(linha) < 300


# ── A conferência ────────────────────────────────────────────────────────────


def test_agente_do_acervo_senta_com_o_objeto_do_banco():
    """SES-08: o nome é o do acervo, não um texto do modelo."""
    (s,), lacunas = sc.validar(
        _escolhas({"role_id": "analista", "agente": "analista-de-precos", "motivo": " lê preço "}),
        PAPEIS, AGENTES, ENTRADA,
    )

    assert (s.role_id, s.agente.name, s.motivo) == ("analista", "Analista de preços", "lê preço")
    assert lacunas == []


def test_slug_desconhecido_vira_lacuna_com_o_hint_do_papel():
    """SES-09."""
    sugestoes, (g,) = sc.validar(
        _escolhas({"role_id": "cetico", "agente": "inventado"}), PAPEIS, AGENTES, ENTRADA
    )

    assert sugestoes == []
    assert (g.role_id, g.nome, g.descricao) == (
        "cetico", "procura o furo", "Proposto para: Entrar ou não no mercado B2B?",
    )


def test_agente_ja_sentado_vira_lacuna_no_segundo_papel():
    """SES-09: ninguém senta duas vezes."""
    sugestoes, lacunas = sc.validar(
        _escolhas(
            {"role_id": "analista", "agente": "analista-de-precos"},
            {"role_id": "cetico", "agente": "analista-de-precos"},
        ),
        PAPEIS, AGENTES, ENTRADA,
    )

    assert [s.role_id for s in sugestoes] == ["analista"]
    assert [g.role_id for g in lacunas] == ["cetico"]


def test_lacuna_declarada_usa_o_novo():
    """SES-10."""
    _, (g,) = sc.validar(
        _escolhas({
            "role_id": "cetico", "agente": None, "motivo": "falta regulador",
            "novo": {"nome": " Regulador BCB ", "descricao": "Lê a norma."},
        }),
        PAPEIS, AGENTES, ENTRADA,
    )

    assert (g.nome, g.descricao, g.motivo) == ("Regulador BCB", "Lê a norma.", "falta regulador")


def test_papel_fora_do_processo_e_papel_repetido_sao_descartados():
    """SES-11: vale a primeira escolha do papel."""
    sugestoes, lacunas = sc.validar(
        _escolhas(
            {"role_id": "inventado", "agente": "advogado-do-diabo"},
            {"role_id": "analista", "agente": "analista-de-precos"},
            {"role_id": "analista", "agente": "advogado-do-diabo"},
        ),
        PAPEIS, AGENTES, ENTRADA,
    )

    assert [(s.role_id, s.agente.slug) for s in sugestoes] == [("analista", "analista-de-precos")]
    assert lacunas == []


def test_papel_nao_citado_nao_vira_lacuna():
    """SES-12."""
    _, lacunas = sc.validar(
        _escolhas({"role_id": "analista", "agente": "analista-de-precos"}), PAPEIS, AGENTES, ENTRADA
    )

    assert lacunas == []


def test_a_resposta_do_modelo_tolera_campo_a_mais_e_a_menos():
    m = sc.EscolhasModel.model_validate(
        {"escolhas": [{"role_id": "analista"}], "fases": [], "resumo": "x"}
    )

    assert m.escolhas[0].agente is None and m.escolhas[0].motivo == ""

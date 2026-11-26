"""Testes da taxonomia de `operation` (RN-001)."""

from personas_sinteticas_quali.application import llm_usage_context as ctx
from personas_sinteticas_quali.application.llm_usage_context import OPERACOES_CONHECIDAS

# Copia literal de scripts/smoke_persona_token_usage.py:28. Duplicado de proposito:
# se alguem mudar a constante e o smoke ao mesmo tempo, este teste ainda acusa.
EXPECTED_OPERATIONS_DO_SMOKE = {
    "persona_profiles",
    "persona_narrative",
    "persona_personality_axioms",
    "persona_knowledge_ignorance",
    "persona_anchors_media",
    "persona_summary",
}


def test_constantes_de_persona_batem_com_o_smoke():
    """Os valores gravados em producao nao podem mudar."""
    do_codigo = {
        ctx.OP_PERSONA_PROFILES,
        ctx.OP_PERSONA_NARRATIVE,
        ctx.OP_PERSONA_PERSONALITY_AXIOMS,
        ctx.OP_PERSONA_KNOWLEDGE_IGNORANCE,
        ctx.OP_PERSONA_ANCHORS_MEDIA,
        ctx.OP_PERSONA_SUMMARY,
    }

    assert do_codigo == EXPECTED_OPERATIONS_DO_SMOKE


def test_taxonomia_tem_doze_valores_unicos():
    """As 12 operacoes da spec, sem duplicata."""
    assert len(OPERACOES_CONHECIDAS) == 12
    assert len(set(OPERACOES_CONHECIDAS)) == 12


def test_taxonomia_cobre_geracao_e_quali():
    """Sete etapas de persona, cinco de pesquisa qualitativa."""
    personas = [op for op in OPERACOES_CONHECIDAS if op.startswith("persona_")]
    quali = [op for op in OPERACOES_CONHECIDAS if op.startswith("quali_")]

    assert len(personas) == 7
    assert len(quali) == 5
    assert len(personas) + len(quali) == len(OPERACOES_CONHECIDAS)

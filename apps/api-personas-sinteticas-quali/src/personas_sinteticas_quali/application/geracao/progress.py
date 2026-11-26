"""
Módulo de cálculo de progresso granular para geração de personas.
Define pesos por sub-etapa e calcula progresso_percentual normalizado.
"""

from typing import Optional


ETAPAS_PADRAO = [
    ("perfis", "Gerando perfis demográficos...", 8),
    ("voz", "Definindo perfil de voz...", 2),
    ("narrativa", "Compondo narrativa e arco na categoria...", 18),
    ("personalidade_axiomas", "Gerando personalidade e axiomas...", 20),
    ("conhecimento_ignorancia", "Mapeando conhecimento e ignorância...", 18),
    ("ancoras_midia", "Criando âncoras e hierarquia de mídia...", 20),
    ("resumo", "Gerando resumo...", 10),
    ("prompt", "Finalizando persona...", 4),
]

ETAPAS_ARQUIVO = [
    ("extracao_arquivo", "Lendo arquivo...", 4),
    ("extracao_perfil", "Extraindo perfil com IA...", 8),
    ("narrativa", "Compondo narrativa...", 13),
    ("personalidade", "Mapeando personalidade...", 11),
    ("axiomas", "Definindo axiomas e valores...", 11),
    ("conhecimento", "Mapeando conhecimento...", 9),
    ("voz", "Definindo perfil de voz...", 2),
    ("ancoras", "Criando âncoras de contexto...", 12),
    ("ignorancia", "Mapeando ignorância...", 8),
    ("midia", "Definindo hierarquia de mídia...", 8),
    ("resumo", "Gerando resumo...", 8),
    ("prompt", "Finalizando persona...", 6),
]

_ETAPAS_SEM_PERFIS = [e for e in ETAPAS_PADRAO if e[0] != "perfis"]


def _build_index(etapas):
    acumulado = 0
    index = {}
    for i, (key, label, peso) in enumerate(etapas):
        index[key] = {
            "label": label,
            "peso": peso,
            "acumulado_antes": acumulado,
            "posicao": i,
            "total": len(etapas),
        }
        acumulado += peso
    return index


_INDEX_PADRAO = _build_index(ETAPAS_PADRAO)
_INDEX_ARQUIVO = _build_index(ETAPAS_ARQUIVO)
_INDEX_SEM_PERFIS = _build_index(_ETAPAS_SEM_PERFIS)


def calcular_progresso(
    persona_atual: int,
    total_personas: int,
    sub_etapa_key: str,
    persona_nome: Optional[str] = None,
    *,
    skip_perfis: bool = False,
    modo_arquivo: bool = False,
) -> dict:
    """
    Calcula o evento de progresso completo para uma sub-etapa.

    Args:
        persona_atual: índice 0-based da persona em andamento (0 = primeira persona ou fase de perfis)
        total_personas: total de personas a gerar
        sub_etapa_key: chave da sub-etapa (ex: "narrativa", "perfis")
        persona_nome: nome da persona atual (None na fase de perfis)
        skip_perfis: True para fluxo confirmar-preview (sem fase de perfis)
        modo_arquivo: True para fluxo gerar-de-arquivo (etapas extras)

    Returns:
        dict pronto para emitir como evento SSE
    """
    if modo_arquivo:
        etapas = ETAPAS_ARQUIVO
        index = _INDEX_ARQUIVO
    elif skip_perfis:
        etapas = _ETAPAS_SEM_PERFIS
        index = _INDEX_SEM_PERFIS
    else:
        etapas = ETAPAS_PADRAO
        index = _INDEX_PADRAO

    info = index.get(sub_etapa_key)
    etapas_por_persona = len(etapas)
    total_etapas = total_personas * etapas_por_persona

    posicao = info["posicao"] if info else 0
    etapa_global_atual = (persona_atual * etapas_por_persona) + posicao
    progresso = (etapa_global_atual / total_etapas) * 100 if total_etapas > 0 else 0
    progresso = round(min(progresso, 99.9), 1)

    if not info:
        return {
            "tipo": "progresso",
            "etapa": "persona",
            "progresso_percentual": progresso,
            "persona_atual": persona_atual,
            "total_personas": total_personas,
            "persona_nome": persona_nome,
            "sub_etapa": sub_etapa_key,
            "sub_etapa_label": sub_etapa_key,
            "sub_etapa_atual": 0,
            "total_sub_etapas": etapas_por_persona,
            "etapa_global_atual": etapa_global_atual,
            "total_etapas": total_etapas,
            "atual": persona_atual,
            "total": total_personas,
        }

    return {
        "tipo": "progresso",
        "etapa": "perfis" if sub_etapa_key == "perfis" else "persona",
        "progresso_percentual": progresso,
        "persona_atual": persona_atual,
        "total_personas": total_personas,
        "persona_nome": persona_nome,
        "sub_etapa": sub_etapa_key,
        "sub_etapa_label": info["label"],
        "sub_etapa_atual": info["posicao"],
        "total_sub_etapas": etapas_por_persona,
        "etapa_global_atual": etapa_global_atual,
        "total_etapas": total_etapas,
        "atual": persona_atual,
        "total": total_personas,
    }


def evento_concluido(personas_salvas: list, total_personas: int) -> dict:
    quantidade = len(personas_salvas)
    return {
        "tipo": "concluido",
        "progresso_percentual": 100,
        "quantidade": quantidade,
        "total_personas": total_personas,
        "mensagem": f"{quantidade} personas geradas com sucesso!",
        "personas": personas_salvas,
    }

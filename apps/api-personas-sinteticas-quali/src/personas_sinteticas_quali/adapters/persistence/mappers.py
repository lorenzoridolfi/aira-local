"""Tradução ORM ⇄ domínio na fronteira do hexágono.

Nenhum objeto SQLAlchemy vaza para dentro. O JSON das colunas Text é
desserializado com `safe_json_load` (tolerante a dados corrompidos).
"""

from __future__ import annotations

import json
from typing import Any

from personas_sinteticas_quali.adapters.persistence.models import (
    DEV_TENANT_ID,
    Entrevista as EntrevistaORM,
    EntrevistaPersonaStatus as StatusORM,
    GrupoPersona as GrupoORM,
    Persona as PersonaORM,
    PreviewPersona as PreviewORM,
    RespostaEntrevista as RespostaORM,
    SinteseEntrevista as SinteseORM,
    SintesePergunta as SintesePerguntaORM,
)
from personas_sinteticas_quali.domain import (
    Entrevista,
    EntrevistaPersonaStatus,
    GrupoPersona,
    Persona,
    PreviewPersona,
    RespostaEntrevista,
    SinteseEntrevista,
    SintesePergunta,
)
from personas_sinteticas_quali.domain.persona_dados import safe_json_load, sem_nul


def _dumps(obj: Any) -> str | None:
    """Serializa para as colunas JSON-em-texto.

    NÃO precisa de `sem_nul`: `json.dumps` re-escapa o byte NUL como a sequência
    `\\u0000`, então a coluna nunca recebe o byte cru. Quem precisa de saneamento
    são as colunas de TEXTO PURO abaixo, que não passam por aqui — foi por
    `prompt_simulacao` que o incidente de 19/08/2026 entrou.
    """
    if obj is None:
        return None
    return json.dumps(obj, ensure_ascii=False)


# --- Persona -----------------------------------------------------------------

def persona_to_domain(row: PersonaORM) -> Persona:
    return Persona(
        id=row.id,
        nome=row.nome,
        criado_em=row.criado_em,
        dados=safe_json_load(row.dados) or {},
        grupo=row.grupo,
        grupo_id=row.grupo_id,
        prompt_simulacao=row.prompt_simulacao,
        user_id=row.user_id,
        tenant_id=row.tenant_id,
    )


def persona_to_orm(p: Persona) -> PersonaORM:
    prompt = p.prompt_simulacao
    if prompt is None and isinstance(p.dados, dict):
        prompt = p.dados.get("prompt_simulacao")
    return PersonaORM(
        id=p.id,
        nome=sem_nul(p.nome),
        criado_em=p.criado_em,
        dados=_dumps(p.dados),
        grupo=sem_nul(p.grupo),
        grupo_id=p.grupo_id,
        prompt_simulacao=sem_nul(prompt),
        user_id=p.user_id,
        # Sem fallback para DEV_TENANT_ID: quem decide o tenant efetivo (o do
        # request, ou o do dono em public.users) é o repositório, que tem sessão
        # para consultar. Um `or DEV_TENANT_ID` aqui gravava no tenant de dev em
        # silêncio — é a causa de 100% do acervo estar no tenant 0000…
        tenant_id=p.tenant_id,
    )


# --- Grupo -------------------------------------------------------------------

def grupo_to_domain(row: GrupoORM) -> GrupoPersona:
    return GrupoPersona(
        id=row.id,
        label=row.label,
        tipo=row.tipo,
        user_id=row.user_id,
        criado_em=row.criado_em,
        description=row.description,
        tags=row.tags,
        attributes=safe_json_load(row.attributes),
        participantes=row.participantes,
        briefing=safe_json_load(row.briefing),
        tenant_id=row.tenant_id,
        atualizado_em=row.atualizado_em,
    )


def grupo_to_orm(g: GrupoPersona) -> GrupoORM:
    return GrupoORM(
        id=g.id,
        label=sem_nul(g.label),
        description=sem_nul(g.description),
        tipo=g.tipo,
        tags=g.tags,
        attributes=_dumps(g.attributes),
        participantes=g.participantes,
        briefing=_dumps(g.briefing),
        user_id=g.user_id,
        tenant_id=g.tenant_id or DEV_TENANT_ID,
        criado_em=g.criado_em,
        atualizado_em=g.atualizado_em,
    )


# --- Entrevista --------------------------------------------------------------

def entrevista_to_domain(row: EntrevistaORM) -> Entrevista:
    return Entrevista(
        id=row.id,
        nome=row.nome,
        arquivo_path=row.arquivo_path,
        status=row.status,
        criado_em=row.criado_em,
        total_personas=row.total_personas or 0,
        processadas=row.processadas or 0,
        roteiro=safe_json_load(row.roteiro),
        objetivo=row.objetivo,
        user_id=row.user_id,
        tenant_id=row.tenant_id,
        deletado_em=row.deletado_em,
        tags=row.tags,
        questionario=row.questionario,
        grupo_id=row.grupo_id,
        lote_id=row.lote_id,
        foco=row.foco,
        introducao=row.introducao,
        guia=row.guia,
    )


def entrevista_to_orm(e: Entrevista) -> EntrevistaORM:
    return EntrevistaORM(
        id=e.id,
        nome=sem_nul(e.nome),
        arquivo_path=sem_nul(e.arquivo_path),
        status=e.status,
        criado_em=e.criado_em,
        total_personas=e.total_personas or 0,
        processadas=e.processadas or 0,
        roteiro=_dumps(e.roteiro),
        objetivo=sem_nul(e.objetivo),
        user_id=e.user_id,
        tenant_id=e.tenant_id,
        deletado_em=e.deletado_em,
        tags=e.tags,
        questionario=e.questionario,
        grupo_id=e.grupo_id,
        lote_id=e.lote_id,
        foco=sem_nul(e.foco),
        introducao=sem_nul(e.introducao),
        guia=sem_nul(e.guia),
    )


# --- Resposta / Status / Síntese ---------------------------------------------

def resposta_to_domain(row: RespostaORM) -> RespostaEntrevista:
    return RespostaEntrevista(
        id=row.id,
        entrevista_id=row.entrevista_id,
        persona_id=row.persona_id,
        bloco=row.bloco,
        pergunta=row.pergunta,
        resposta=row.resposta,
        criado_em=row.criado_em,
    )


def status_persona_to_domain(row: StatusORM) -> EntrevistaPersonaStatus:
    return EntrevistaPersonaStatus(
        id=row.id,
        entrevista_id=row.entrevista_id,
        persona_id=row.persona_id,
        persona_nome=row.persona_nome,
        status=row.status,
        iniciado_em=row.iniciado_em,
        concluido_em=row.concluido_em,
        erro=row.erro,
    )


def sintese_to_domain(row: SinteseORM) -> SinteseEntrevista:
    cit = safe_json_load(row.citacoes)
    return SinteseEntrevista(
        id=row.id,
        entrevista_id=row.entrevista_id,
        bloco=row.bloco,
        sintese=row.sintese,
        citacoes=cit if isinstance(cit, list) else None,
        criado_em=row.criado_em,
    )


def sintese_pergunta_to_domain(row: SintesePerguntaORM) -> SintesePergunta:
    return SintesePergunta(
        id=row.id,
        entrevista_id=row.entrevista_id,
        bloco=row.bloco,
        pergunta=row.pergunta,
        sintese=row.sintese,
        criado_em=row.criado_em,
    )


# --- Preview -----------------------------------------------------------------

def preview_to_domain(row: PreviewORM) -> PreviewPersona:
    return PreviewPersona(
        id=row.id,
        perfil=safe_json_load(row.perfil) or {},
        criado_em=row.criado_em,
        instrucoes=row.instrucoes,
        grupo=row.grupo,
        user_id=row.user_id,
        tenant_id=row.tenant_id,
    )

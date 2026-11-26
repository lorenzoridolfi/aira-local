"""Rotas de grupos de personas (CRUD + agregações). Montadas sob /personas.

Paridade com o serviço original, exceto: a publicação em tempo real
(persona_grupos_stream.publicar_mudanca) e /grupos/stream/ticket ficam para a
P3 (SSE de grupos). 404/409 vêm dos erros de domínio via error_handlers.
"""

from __future__ import annotations

from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.responses import Response

from personas_sinteticas_quali.adapters.http.auth import (
    get_current_user,
    get_current_user_id,
    get_resolved_tenant_id,
    require_mjv_admin,
)
from personas_sinteticas_quali.adapters.http.capacidade import CapacidadeDoRequest, get_capacidade
from personas_sinteticas_quali.adapters.http.schemas import (
    CurrentUser,
    GrupoPersonaPayload,
    GrupoPersonaUpdatePayload,
    TicketStreamPayload,
)
from personas_sinteticas_quali.application.grupo_service import GrupoService
from personas_sinteticas_quali.application.grupos_stream_service import GruposStreamService
from personas_sinteticas_quali.application.llm_usage_report_service import LlmUsageReportService
from personas_sinteticas_quali.dependencies import (
    get_grupo_service,
    get_grupos_stream_service,
    get_llm_usage_report_service,
)
from personas_sinteticas_quali.domain.errors import GrupoNaoEncontrado, RelatorioIndisponivel

MARKDOWN_MEDIA_TYPE = "text/markdown; charset=utf-8"

router = APIRouter()


@router.post("/grupos/stream/ticket")
async def emitir_ticket_stream_grupos(
    payload: TicketStreamPayload = Body(default=TicketStreamPayload()),
    user: CurrentUser = Depends(get_current_user),
    user_id: str = Depends(get_current_user_id),
    stream: GruposStreamService = Depends(get_grupos_stream_service),
):
    # O canal de push é `personas_grupos:{user_id}` (public.users.id, mesma
    # identidade do publicar_mudanca em criar/atualizar/deletar) — usar user.sub
    # aqui subscreveria num canal sem publicadores. O tenant vai embutido no
    # ticket: o EventSource não envia headers, então o snapshot por tenant do
    # stream depende do claim.
    return stream.emitir(user_id, payload.tab_id, tenant_id=user.tenant_id)


@router.get("/grupos")
async def listar_grupos(
    user: CurrentUser = Depends(get_current_user),
    svc: GrupoService = Depends(get_grupo_service),
):
    tenant_id = user.tenant_id
    return await svc.listar(tenant_id)


@router.post("/grupos", status_code=201)
async def criar_grupo(
    payload: GrupoPersonaPayload,
    user: CurrentUser = Depends(get_current_user),
    user_id: str = Depends(get_current_user_id),
    svc: GrupoService = Depends(get_grupo_service),
    capacidade: CapacidadeDoRequest = Depends(get_capacidade),
):
    # Teto de grupos do tenant (Capacidade): 422 antes de gravar.
    await capacidade.novo_grupo()
    # user_id é public.users.id (por email), a mesma identidade usada em
    # atualizar/deletar e no user_id das personas — usar user.sub aqui grava um
    # dono que o DELETE (get_current_user_id) nunca casa → 404, e quebra o join
    # PersonaORM.user_id == GrupoORM.user_id do GET /grupos.
    return await svc.criar(
        label=payload.label,
        tipo=payload.tipo,
        user_id=user_id,
        description=payload.description,
        tags=payload.tags,
        attributes=payload.attributes,
        participantes=payload.participantes,
        briefing=payload.briefing,
        tenant_id=user.tenant_id,
    )


@router.patch("/grupos/{grupo_id}")
async def atualizar_grupo(
    grupo_id: str,
    payload: GrupoPersonaUpdatePayload,
    user: CurrentUser = Depends(get_current_user),
    user_id: str = Depends(get_current_user_id),
    svc: GrupoService = Depends(get_grupo_service),
):
    # Escopo por tenant: grupo é compartilhado no tenant, qualquer membro edita.
    return await svc.atualizar(
        grupo_id,
        user.tenant_id,
        user_id,
        label=payload.label,
        description=payload.description,
        tags=payload.tags,
        attributes=payload.attributes,
    )


@router.get("/grupos/{grupo_id}/llm-report", dependencies=[Depends(require_mjv_admin)])
async def exportar_relatorio_llm(
    grupo_id: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: LlmUsageReportService = Depends(get_llm_usage_report_service),
):
    """Relatório de uso da LLM do grupo, em Markdown (PRL-16..20). Só mjv-admin.

    Sem modelo/deployment e com o erro reduzido à classe (`for_client=True`). Grupo
    de outro tenant ou inexistente → 404; grupo sem chamadas → 404 com o motivo.
    """
    try:
        relatorio = await svc.gerar(grupo_id, tenant_id, for_client=True)
    except (GrupoNaoEncontrado, RelatorioIndisponivel) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(
        content=relatorio.markdown,
        media_type=MARKDOWN_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{relatorio.filename}"'},
    )


@router.get("/grupos/{grupo_id}/personas")
async def listar_personas_grupo(
    grupo_id: str,
    svc: GrupoService = Depends(get_grupo_service),
):
    return await svc.listar_personas_grupo(grupo_id)


@router.delete("/grupos/{grupo_id}", status_code=204)
async def deletar_grupo(
    grupo_id: str,
    user: CurrentUser = Depends(get_current_user),
    user_id: str = Depends(get_current_user_id),
    svc: GrupoService = Depends(get_grupo_service),
):
    # Escopo por tenant: qualquer membro do tenant pode excluir, não só o criador.
    await svc.deletar(grupo_id, user.tenant_id, user_id)

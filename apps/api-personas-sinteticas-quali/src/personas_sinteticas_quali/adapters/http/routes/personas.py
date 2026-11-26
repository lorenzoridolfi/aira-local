"""Rotas de personas (CRUD, preview, geração via SSE, bulk). Montadas sob /personas.

Paridade com o serviço original. Diferido p/ etapas seguintes: /interpretar-pesquisa
e /gerar-de-arquivo (geração por arquivo). A rota curinga /{persona_id} é
registrada por ÚLTIMO (Starlette resolve por ordem de registro).
"""

from __future__ import annotations

import io
import json
import zipfile
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from starlette.responses import StreamingResponse

from personas_sinteticas_quali.adapters.http.auth import (
    get_current_user_id,
    get_current_user_name,
    get_resolved_tenant_id,
)
from personas_sinteticas_quali.adapters.http.capacidade import CapacidadeDoRequest, get_capacidade
from personas_sinteticas_quali.adapters.http.schemas import (
    AtributosPayload,
    AtualizarGrupoPayload,
    BulkDeletePayload,
    BulkExportPayload,
    BulkGrupoPayload,
    GeradorPayload,
    PersonaDetalheResponse,
    PersonaSavePayload,
    PreviewUpdatePayload,
)
from personas_sinteticas_quali.adapters.http.sse import sse_response
from personas_sinteticas_quali.application.llm_usage_context import (
    generation_usage_scope,
    llm_call_scope,
    stream_com_escopo_de_uso,
)
from personas_sinteticas_quali.application.gerar_direto_stream_service import GerarDiretoStreamService
from personas_sinteticas_quali.application.persona_generation import PersonaGenerationService
from personas_sinteticas_quali.application.persona_service import PersonaService
from personas_sinteticas_quali.application.preview_service import PreviewService
from personas_sinteticas_quali.config import get_settings
from personas_sinteticas_quali.dependencies import (
    get_gerar_direto_stream_service,
    get_llm,
    get_persona_generation_service,
    get_persona_service,
    get_preview_service,
)
from personas_sinteticas_quali.ports import LLMClient

# Payload de operação em massa (bulk-delete/-export/-grupo) chegou com a lista de
# ids vazia. 400, não 404: a requisição é malformada, nada foi procurado.
MSG_NENHUM_ID_INFORMADO = "Nenhum ID informado"

router = APIRouter()

MAX_PERSONAS_POR_REQUISICAO = 20


def _validar_quantidade(quantidade: int) -> None:
    if quantidade < 1 or quantidade > MAX_PERSONAS_POR_REQUISICAO:
        raise HTTPException(
            status_code=400,
            detail=f"Quantidade de personas deve ser entre 1 e {MAX_PERSONAS_POR_REQUISICAO}.",
        )


def _safe_persona_filename(nome: str, fallback: str) -> str:
    raw = (nome or "").strip()
    if not raw:
        return fallback
    safe = "".join(ch for ch in raw if ch not in '<>:"/\\|?*')
    safe = "_".join(safe.split())[:60]
    return safe or fallback


# --- Listagem / criação (com anti-307: "" e "/") ----------------------------

@router.get("")
@router.get("/")
async def listar_personas(
    user_id: str = Depends(get_current_user_id),
    svc: PersonaService = Depends(get_persona_service),
):
    return await svc.listar(user_id)


@router.post("")
@router.post("/")
async def salvar_persona(
    payload: PersonaSavePayload,
    user_id: str = Depends(get_current_user_id),
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: PersonaService = Depends(get_persona_service),
):
    return await svc.salvar(payload.nome, payload.dados, user_id, tenant_id)


# --- Preview -----------------------------------------------------------------

@router.get("/preview")
async def listar_preview(
    user_id: str = Depends(get_current_user_id),
    pv: PreviewService = Depends(get_preview_service),
):
    return await pv.listar(user_id)


@router.delete("/preview")
async def limpar_preview(
    user_id: str = Depends(get_current_user_id),
    pv: PreviewService = Depends(get_preview_service),
):
    return await pv.limpar(user_id)


@router.put("/preview/{preview_id}")
async def atualizar_preview(
    preview_id: str,
    payload: PreviewUpdatePayload,
    user_id: str = Depends(get_current_user_id),
    pv: PreviewService = Depends(get_preview_service),
):
    return await pv.atualizar(preview_id, payload.perfil, user_id)


@router.delete("/preview/{preview_id}")
async def deletar_preview_item(
    preview_id: str,
    user_id: str = Depends(get_current_user_id),
    pv: PreviewService = Depends(get_preview_service),
):
    return await pv.deletar(preview_id, user_id)


# --- Geração (LLM / SSE) -----------------------------------------------------

@router.post("/gerar-atributos")
async def gerar_atributos(
    payload: AtributosPayload,
    user_id: str = Depends(get_current_user_id),
    tenant_id: str = Depends(get_resolved_tenant_id),
    user_name: str | None = Depends(get_current_user_name),
    svc: PersonaService = Depends(get_persona_service),
    llm: LLMClient = Depends(get_llm),
):
    _validar_quantidade(payload.quantidade)
    with (
        generation_usage_scope(tenant_id, user_id, str(uuid4())),
        llm_call_scope(user_name=user_name),
    ):
        return await svc.gerar_atributos(
            payload.quantidade,
            payload.instrucoes,
            llm=llm,
            tipo_publico=payload.tipo_publico,
            nome_grupo=payload.nome_grupo,
            perfil_personas=payload.perfil_personas,
            contexto_produto=payload.contexto_produto,
        )


@router.post("/gerar-preview")
async def gerar_preview(
    payload: GeradorPayload,
    user_id: str = Depends(get_current_user_id),
    tenant_id: str = Depends(get_resolved_tenant_id),
    user_name: str | None = Depends(get_current_user_name),
    pv: PreviewService = Depends(get_preview_service),
    llm: LLMClient = Depends(get_llm),
):
    _validar_quantidade(payload.quantidade)
    with (
        generation_usage_scope(tenant_id, user_id, str(uuid4())),
        llm_call_scope(user_name=user_name),
    ):
        perfis = await pv.gerar_preview(
            payload.quantidade,
            payload.instrucoes,
            llm=llm,
            grupo=payload.grupo,
            atributos=payload.atributos,
            user_id=user_id,
            tenant_id=tenant_id,
        )
    return {"perfis": perfis, "total": len(perfis)}


@router.post("/gerar-direto")
async def gerar_direto(
    payload: GeradorPayload,
    request: Request,
    user_id: str = Depends(get_current_user_id),
    tenant_id: str = Depends(get_resolved_tenant_id),
    user_name: str | None = Depends(get_current_user_name),
    gen: PersonaGenerationService = Depends(get_persona_generation_service),
    llm: LLMClient = Depends(get_llm),
    capacidade: CapacidadeDoRequest = Depends(get_capacidade),
):
    _validar_quantidade(payload.quantidade)
    await capacidade.personas_no_grupo(payload.grupo_id, payload.quantidade)
    agen = gen.gerar_direto_sse(
        payload.quantidade,
        payload.instrucoes,
        llm=llm,
        atributos=payload.atributos,
        grupo=payload.grupo,
        user_id=user_id,
        grupo_id=payload.grupo_id,
        contexto_produto=payload.contexto_produto,
        tenant_id=tenant_id,
        resumo_grupo=payload.resumo_grupo,
        nome_grupo=payload.nome_grupo,
        resumo_contexto_produto=payload.resumo_contexto_produto,
    )
    return sse_response(
        stream_com_escopo_de_uso(
            agen,
            tenant_id=tenant_id,
            user_id=user_id,
            correlation_id=str(uuid4()),
            user_name=user_name,
            grupo_id=payload.grupo_id,
        ),
        request,
        heartbeat=get_settings().sse_heartbeat_interval_seconds,
    )


@router.post("/gerar-direto/ticket")
async def emitir_ticket_gerar_direto(
    payload: GeradorPayload,
    user_id: str = Depends(get_current_user_id),
    tenant_id: str = Depends(get_resolved_tenant_id),
    user_name: str | None = Depends(get_current_user_name),
    svc: GerarDiretoStreamService = Depends(get_gerar_direto_stream_service),
    capacidade: CapacidadeDoRequest = Depends(get_capacidade),
):
    """Emite um ticket de uso único e guarda o payload p/ o EventSource nativo.

    O stream real acontece em GET /gerar-direto/stream?ticket=… (sem guard). O
    teto de personas por grupo é checado AQUI: o stream confia no ticket.
    """
    _validar_quantidade(payload.quantidade)
    await capacidade.personas_no_grupo(payload.grupo_id, payload.quantidade)
    # `user_name` vai junto no Redis: o EventSource do stream não manda header.
    return await svc.emitir(user_id, tenant_id, payload.model_dump(), user_name=user_name)


@router.post("/confirmar-preview")
async def confirmar_preview(
    user_id: str = Depends(get_current_user_id),
    tenant_id: str = Depends(get_resolved_tenant_id),
    user_name: str | None = Depends(get_current_user_name),
    gen: PersonaGenerationService = Depends(get_persona_generation_service),
    llm: LLMClient = Depends(get_llm),
):
    return sse_response(
        stream_com_escopo_de_uso(
            gen.confirmar_preview_sse(user_id, llm=llm, tenant_id=tenant_id),
            tenant_id=tenant_id,
            user_id=user_id,
            correlation_id=str(uuid4()),
            user_name=user_name,
        ),
        heartbeat=get_settings().sse_heartbeat_interval_seconds,
    )


@router.post("/gerar")
async def gerar_personas_automaticamente(
    payload: GeradorPayload,
    user_id: str = Depends(get_current_user_id),
    tenant_id: str = Depends(get_resolved_tenant_id),
    user_name: str | None = Depends(get_current_user_name),
    gen: PersonaGenerationService = Depends(get_persona_generation_service),
    llm: LLMClient = Depends(get_llm),
    capacidade: CapacidadeDoRequest = Depends(get_capacidade),
):
    _validar_quantidade(payload.quantidade)
    await capacidade.personas_no_grupo(payload.grupo_id, payload.quantidade)
    agen = gen.gerar_personas_sse(
        payload.quantidade,
        payload.instrucoes,
        llm=llm,
        grupo=payload.grupo,
        user_id=user_id,
        grupo_id=payload.grupo_id,
        contexto_produto=payload.contexto_produto,
        tenant_id=tenant_id,
        resumo_grupo=payload.resumo_grupo,
        nome_grupo=payload.nome_grupo,
        resumo_contexto_produto=payload.resumo_contexto_produto,
    )
    return sse_response(
        stream_com_escopo_de_uso(
            agen,
            tenant_id=tenant_id,
            user_id=user_id,
            correlation_id=str(uuid4()),
            user_name=user_name,
            grupo_id=payload.grupo_id,
        ),
        heartbeat=get_settings().sse_heartbeat_interval_seconds,
    )


# --- Operações em massa ------------------------------------------------------

@router.post("/bulk-delete")
async def deletar_personas_em_massa(
    payload: BulkDeletePayload,
    user_id: str = Depends(get_current_user_id),
    svc: PersonaService = Depends(get_persona_service),
):
    if not payload.ids:
        raise HTTPException(status_code=400, detail=MSG_NENHUM_ID_INFORMADO)
    return await svc.bulk_delete(payload.ids, user_id)


@router.post("/bulk-grupo")
async def atualizar_grupo_em_massa(
    payload: BulkGrupoPayload,
    user_id: str = Depends(get_current_user_id),
    svc: PersonaService = Depends(get_persona_service),
):
    if not payload.ids:
        raise HTTPException(status_code=400, detail=MSG_NENHUM_ID_INFORMADO)
    return await svc.bulk_grupo(payload.ids, payload.grupo, user_id)


@router.post("/bulk-export")
async def exportar_personas_em_massa(
    payload: BulkExportPayload,
    user_id: str = Depends(get_current_user_id),
    svc: PersonaService = Depends(get_persona_service),
):
    if not payload.ids:
        raise HTTPException(status_code=400, detail=MSG_NENHUM_ID_INFORMADO)
    personas = await svc.por_ids(payload.ids, user_id)
    if not personas:
        raise HTTPException(status_code=404, detail="Nenhuma persona encontrada para exportação")

    if len(personas) == 1:
        p = personas[0]
        filename = _safe_persona_filename(p.nome, "persona_identidade")
        payload_json = json.dumps(p.dados, ensure_ascii=False, indent=2).encode("utf-8")
        return StreamingResponse(
            io.BytesIO(payload_json),
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="persona_{filename}.json"'},
        )

    zip_buffer = io.BytesIO()
    used_names: set[str] = set()
    with zipfile.ZipFile(zip_buffer, mode="w", compression=zipfile.ZIP_DEFLATED) as zip_file:
        for idx, p in enumerate(personas, start=1):
            base = _safe_persona_filename(p.nome, f"persona_{idx}")
            file_name = f"persona_{base}.json"
            suffix = 2
            while file_name in used_names:
                file_name = f"persona_{base}_{suffix}.json"
                suffix += 1
            used_names.add(file_name)
            zip_file.writestr(file_name, json.dumps(p.dados, ensure_ascii=False, indent=2))

    zip_buffer.seek(0)
    return StreamingResponse(
        zip_buffer,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="personas_export.zip"'},
    )


# --- Rotas curinga (POR ÚLTIMO) ---------------------------------------------

@router.get("/{persona_id}", response_model=PersonaDetalheResponse)
async def obter_persona(
    persona_id: str,
    user_id: str = Depends(get_current_user_id),
    svc: PersonaService = Depends(get_persona_service),
):
    return await svc.obter(persona_id, user_id)


@router.delete("/{persona_id}")
async def deletar_persona(
    persona_id: str,
    user_id: str = Depends(get_current_user_id),
    svc: PersonaService = Depends(get_persona_service),
):
    return await svc.deletar(persona_id, user_id)


@router.patch("/{persona_id}/grupo")
async def atualizar_grupo_persona(
    persona_id: str,
    payload: AtualizarGrupoPayload,
    user_id: str = Depends(get_current_user_id),
    svc: PersonaService = Depends(get_persona_service),
):
    return await svc.atualizar_grupo_persona(persona_id, payload.grupo, user_id)

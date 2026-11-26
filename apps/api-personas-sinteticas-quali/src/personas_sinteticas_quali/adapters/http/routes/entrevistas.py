"""Rotas de entrevistas (v1/v2, resultados, síntese SSE, PDF, CRUD). Sob /personas.

Paridade com o serviço original. A extração de texto do upload (v1) é feita aqui
(fronteira HTTP); o EntrevistaService recebe o texto já extraído.
"""

from __future__ import annotations

import io
import json
import logging
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from starlette.responses import Response

from personas_sinteticas_quali.adapters.http.auth import (
    get_current_user_id,
    get_current_user_name,
    get_resolved_tenant_id,
    require_mjv_admin,
)
from personas_sinteticas_quali.adapters.http.capacidade import (
    CapacidadeDoRequest,
    get_capacidade,
)
from personas_sinteticas_quali.adapters.http.schemas import (
    AtualizarEntrevistaPayload,
    GerarEntrevistaBody,
    IniciarEntrevistaV2Body,
)
from personas_sinteticas_quali.adapters.http.sse import sse_response
from personas_sinteticas_quali.adapters.pdf import pdf_export
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from personas_sinteticas_quali.application.llm_usage_context import (
    generation_usage_scope,
    llm_call_scope,
    stream_com_escopo_de_uso,
)
from personas_sinteticas_quali.application.llm_usage_report_service import (
    PesquisaLlmUsageReportService,
)
from personas_sinteticas_quali.application.roteiro import perguntas_de_roteiro_estruturado
from personas_sinteticas_quali.application.sintese_service import SinteseService
from personas_sinteticas_quali.config import get_settings
from personas_sinteticas_quali.dependencies import (
    get_entrevista_service,
    get_llm,
    get_pesquisa_llm_usage_report_service,
    get_pesquisa_setup_store,
    get_sintese_service,
)
from personas_sinteticas_quali.domain.errors import EntrevistaNaoEncontrada, RelatorioIndisponivel
from personas_sinteticas_quali.ports import LLMClient

logger = logging.getLogger(__name__)

router = APIRouter()

MARKDOWN_MEDIA_TYPE = "text/markdown; charset=utf-8"


def _heartbeat() -> int:
    """Intervalo do `: ping` dos streams de entrevista.

    Uma única chamada LLM entrevista a persona inteira e pode passar de 1 min
    sem emitir evento. Sem ping, o ALB (idle timeout de 60s) fecha a conexão
    no meio — o gateway loga "stream closed prematurely" e a síntese nunca roda.
    """
    return get_settings().sse_heartbeat_interval_seconds


def _logar_escopo_do_request(
    rota: str, request: Request, entrevista_id: str, user_id: str, tenant_id: str
) -> None:
    """De onde veio o tenant desta pesquisa. Para MJV o tenant certo é o cliente
    selecionado (`x-customer-id`); sem esse header ele cai no customer default ou
    no tenant de origem do token — e as personas do cliente ficam de fora.
    Par do log `entrevista_personas` (mesmo `entrevista_id`)."""
    h = request.headers
    logger.info(
        "entrevista_escopo rota=%s entrevista_id=%s user_id=%s roles=%s "
        "x_customer_id=%s x_tenant_id=%s tenant_resolvido=%s",
        rota, entrevista_id, user_id, h.get("x-app-roles") or "-",
        h.get("x-customer-id") or "AUSENTE", h.get("x-tenant-id") or "-", tenant_id,
    )


async def _motivo_de_rejeicao(
    pesquisa_id: str | None, tenant_id: str, svc: EntrevistaService, store
) -> str | None:
    """`None` quando o id pode ser adotado; senão o motivo, para o log.

    As três condições de RN-008, nesta ordem de propósito:

    1. **formato** — barato, e um id malformado nunca chegaria ao Redis;
    2. **PK livre** — antes do CAS, para que um id impossível de inserir não
       deixe a chave marcada como adotada sem ninguém para encerrá-la;
    3. **CAS** — por último, porque é ele que *reivindica* o id. Quem o vence
       adota; quem perde cai no fallback. É o que impede dois inícios
       concorrentes de reivindicarem a mesma PK.
    """
    if not pesquisa_id:
        return "ausente"
    try:
        UUID(pesquisa_id)
    except (ValueError, AttributeError, TypeError):
        return "formato_invalido"
    # O rascunho deste tenant não conta: ele é promovido, não inserido de novo.
    if await svc.entrevista_existe(pesquisa_id, tenant_id):
        return "id_ja_e_entrevista"
    if not await store.adotar(pesquisa_id, tenant_id):
        # Chave inexistente, de outro tenant, já adotada, ou Redis fora do ar —
        # o store não distingue, e para o fallback dá no mesmo.
        return "nao_registrado_ou_ja_adotado"
    return None


async def _entrevista_id_adotado(
    pesquisa_id: str | None, tenant_id: str, svc: EntrevistaService, store
) -> str:
    """Id da pesquisa quando ele passa nas condições de RN-008; `uuid4()` senão.

    Nunca levanta e nunca vira erro HTTP (RN-009). Uma rejeição custa apenas a
    agregação: o custo do roteiro fica num `correlation_id` separado — que é
    exatamente o comportamento anterior a esta feature.

    Roda na borda HTTP, ANTES de abrir o stream: o `correlation_id` do escopo de
    uso precisa ser o id definitivo desde o primeiro evento.
    """
    motivo = await _motivo_de_rejeicao(pesquisa_id, tenant_id, svc, store)
    if motivo is None:
        return pesquisa_id  # type: ignore[return-value]
    if motivo != "ausente":  # front antigo não é anomalia, não polui o log
        logger.warning(
            "pesquisa_id_rejeitado motivo=%s pesquisa_id=%s", motivo, pesquisa_id
        )
    return str(uuid4())


async def _com_encerramento(agen, store, pesquisa_id: str):
    """Envolve o stream que FECHA a pesquisa, apagando a chave de setup no fim.

    O `finally` cobre os três desfechos — fim normal, exceção no meio e
    desconexão do cliente (o `aclose()` de `sse._wrap` fecha este gerador, e o
    `finally` roda). Encerrar só no caminho feliz deixaria chave viva em toda
    pesquisa que morre no meio.

    O wrapper entra por FORA de `stream_com_escopo_de_uso`: o encerramento não é
    uma chamada LLM e não precisa do contexto de medição.

    Fail-safe (RN-021): o `encerrar` do store engole erro de Redis, então nada
    daqui vira evento de erro no stream. A chave que sobrar expira pelo TTL.
    """
    try:
        async for chunk in agen:
            yield chunk
    finally:
        await store.encerrar(pesquisa_id)


def _extrair_texto_roteiro(raw: bytes, filename: str) -> str:
    if (filename or "").lower().endswith(".pdf"):
        try:
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(raw))
            return "\n".join((p.extract_text() or "") for p in reader.pages).strip()
        except Exception:
            return ""
    for enc in ("utf-8", "utf-8-sig", "latin-1"):
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return ""


@router.post("/entrevistas/iniciar")
async def iniciar_entrevista(
    arquivo: UploadFile = File(...),
    nome: str = Form("Pesquisa sem nome"),
    persona_ids: str = Form(""),
    objetivo: str = Form(""),
    user_id: str = Depends(get_current_user_id),
    user_name: str | None = Depends(get_current_user_name),
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
    llm: LLMClient = Depends(get_llm),
    capacidade: CapacidadeDoRequest = Depends(get_capacidade),
):
    # Fluxo legado: sem setup nem rascunho, cada início é uma pesquisa nova.
    await capacidade.nova_pesquisa()
    raw = await arquivo.read()
    texto = _extrair_texto_roteiro(raw, arquivo.filename or "")
    # O id nasce aqui, e nao dentro do service, porque ele e o `correlation_id`
    # que agrega o custo LLM desta pesquisa (D-01) — o escopo precisa dele antes.
    entrevista_id = str(uuid4())
    with (
        generation_usage_scope(tenant_id, user_id, entrevista_id),
        llm_call_scope(user_name=user_name, entrevista_id=entrevista_id),
    ):
        return await svc.iniciar_entrevista(
            texto, nome, persona_ids, user_id, tenant_id,
            llm=llm, entrevista_id=entrevista_id, objetivo=objetivo,
        )


@router.post("/entrevistas/v2/iniciar")
async def iniciar_entrevista_v2(
    body: IniciarEntrevistaV2Body,
    request: Request,
    user_id: str = Depends(get_current_user_id),
    user_name: str | None = Depends(get_current_user_name),
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
    llm: LLMClient = Depends(get_llm),
    store=Depends(get_pesquisa_setup_store),
    capacidade: CapacidadeDoRequest = Depends(get_capacidade),
):
    perguntas = perguntas_de_roteiro_estruturado(body.questionario)  # 422 já validado
    # ANTES da adoção: recusar depois do CAS deixaria a chave marcada como
    # adotada por uma pesquisa que não aconteceu.
    await capacidade.inicio_pesquisa(body.pesquisa_id)
    entrevista_id = await _entrevista_id_adotado(body.pesquisa_id, tenant_id, svc, store)
    _logar_escopo_do_request("v2/iniciar", request, entrevista_id, user_id, tenant_id)
    # Sem encerramento aqui: esta rota só faz a geração. A pesquisa termina no
    # `/sintetizar` que vem depois, e é lá que a chave morre (RN-020).
    return sse_response(
        stream_com_escopo_de_uso(
            svc.iniciar_entrevista_v2_stream(
                perguntas, body.nome, body.persona_ids, user_id, tenant_id,
                llm=llm, entrevista_id=entrevista_id,
            ),
            tenant_id=tenant_id,
            user_id=user_id,
            correlation_id=entrevista_id,
            user_name=user_name,
            entrevista_id=entrevista_id,
        ),
        heartbeat=_heartbeat(),
    )


@router.post("/entrevistas/v2/gerar")
async def gerar_entrevista_v2(
    body: GerarEntrevistaBody,
    request: Request,
    user_id: str = Depends(get_current_user_id),
    user_name: str | None = Depends(get_current_user_name),
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
    sintese: SinteseService = Depends(get_sintese_service),
    llm: LLMClient = Depends(get_llm),
    store=Depends(get_pesquisa_setup_store),
    capacidade: CapacidadeDoRequest = Depends(get_capacidade),
):
    perguntas = perguntas_de_roteiro_estruturado(body.questionario)
    await capacidade.inicio_pesquisa(body.pesquisa_id)  # antes da adoção, como no v2/iniciar
    entrevista_id = await _entrevista_id_adotado(body.pesquisa_id, tenant_id, svc, store)
    _logar_escopo_do_request("v2/gerar", request, entrevista_id, user_id, tenant_id)
    # Este stream vai ate a sintese geral: e o fim da pesquisa, e onde a chave
    # de setup morre (RN-020).
    return sse_response(
        _com_encerramento(
            stream_com_escopo_de_uso(
                sintese.gerar_entrevista_stream(
                    svc, perguntas, body.nome, body.persona_ids, body.objetivo or "",
                    user_id, tenant_id, llm=llm, entrevista_id=entrevista_id,
                    foco=body.foco, introducao=body.introducao, guia=body.guia,
                ),
                tenant_id=tenant_id,
                user_id=user_id,
                correlation_id=entrevista_id,
                user_name=user_name,
                entrevista_id=entrevista_id,
            ),
            store,
            entrevista_id,
        ),
        heartbeat=_heartbeat(),
    )


@router.get("/entrevistas/{entrevista_id}/progresso")
async def progresso_entrevista(
    entrevista_id: str,
    user_id: str = Depends(get_current_user_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
):
    return await svc.progresso_entrevista(entrevista_id, user_id)


@router.get("/entrevistas/{entrevista_id}/resultados")
async def resultados_entrevista(
    entrevista_id: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
):
    return await svc.resultados_entrevista(entrevista_id, tenant_id)


@router.get("/entrevistas/{entrevista_id}/resultados-por-persona")
async def resultados_por_persona(
    entrevista_id: str,
    user_id: str = Depends(get_current_user_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
):
    return await svc.resultados_por_persona(entrevista_id, user_id)


@router.post("/entrevistas/{entrevista_id}/sintetizar")
async def sintetizar_entrevista(
    entrevista_id: str,
    user_id: str = Depends(get_current_user_id),
    user_name: str | None = Depends(get_current_user_name),
    tenant_id: str = Depends(get_resolved_tenant_id),
    sintese: SinteseService = Depends(get_sintese_service),
    llm: LLMClient = Depends(get_llm),
    store=Depends(get_pesquisa_setup_store),
):
    # Fim do caminho de duas etapas iniciado por `/v2/iniciar`: e aqui que a
    # pesquisa daquele fluxo acaba, e a chave de setup com ela (RN-020). Quando
    # o id nao veio de um setup (fluxo v1, ou `pesquisa_id` rejeitado), o
    # `encerrar` cai num DEL de chave inexistente — no-op.
    return sse_response(
        _com_encerramento(
            stream_com_escopo_de_uso(
                sintese.sintetizar_entrevista_stream(entrevista_id, user_id, llm=llm),
                tenant_id=tenant_id,
                user_id=user_id,
                correlation_id=entrevista_id,
                user_name=user_name,
                entrevista_id=entrevista_id,
            ),
            store,
            entrevista_id,
        ),
        heartbeat=_heartbeat(),
    )


# Dois segmentos depois de `/entrevistas/`: não colide com `GET /entrevistas/{id}`
# (um segmento só). Fica antes das rotas genéricas por clareza.
@router.get(
    "/entrevistas/{entrevista_id}/llm-report", dependencies=[Depends(require_mjv_admin)]
)
async def exportar_relatorio_llm_pesquisa(
    entrevista_id: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: PesquisaLlmUsageReportService = Depends(get_pesquisa_llm_usage_report_service),
):
    """Relatório de uso da LLM da pesquisa, em Markdown (PRP-07/08). Só mjv-admin.

    Sem modelo/deployment e com o erro reduzido à classe (`for_client=True`).
    Pesquisa de outro tenant (o tenant resolvido do request) ou inexistente → 404;
    pesquisa sem chamadas → 404 com o motivo.
    """
    try:
        relatorio = await svc.gerar(entrevista_id, tenant_id, for_client=True)
    except (EntrevistaNaoEncontrada, RelatorioIndisponivel) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(
        content=relatorio.markdown,
        media_type=MARKDOWN_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{relatorio.filename}"'},
    )


@router.get("/entrevistas/{entrevista_id}/pdf")
async def exportar_pdf(
    entrevista_id: str,
    user_id: str = Depends(get_current_user_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
):
    row, respostas, sinteses, sinteses_perguntas = await svc.dados_para_pdf(entrevista_id, user_id)
    pdf_bytes = await pdf_export.gerar_pdf_async(row, respostas, sinteses, sinteses_perguntas)
    filename = pdf_export.nome_arquivo_pdf(row.get("nome") if isinstance(row, dict) else None)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.delete("/entrevistas/{entrevista_id}")
async def excluir_entrevista(
    entrevista_id: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
):
    return await svc.excluir_entrevista(entrevista_id, tenant_id)


@router.get("/entrevistas/{entrevista_id}")
async def obter_entrevista(
    entrevista_id: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
):
    return await svc.obter_entrevista_para_edicao(entrevista_id, tenant_id)


@router.put("/entrevistas/{entrevista_id}")
async def atualizar_entrevista(
    entrevista_id: str,
    payload: AtualizarEntrevistaPayload,
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
):
    roteiro = json.loads(payload.roteiro) if payload.roteiro else None
    return await svc.atualizar_entrevista(
        entrevista_id, tenant_id, nome=payload.nome, roteiro=roteiro, tags=payload.tags
    )


@router.get("/entrevistas")
async def listar_entrevistas(
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
):
    return await svc.listar_entrevistas(tenant_id)

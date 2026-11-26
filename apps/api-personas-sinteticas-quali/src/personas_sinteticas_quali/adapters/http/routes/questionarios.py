"""Rota de geração de questionário/roteiro qualitativo via IA. Sob /personas.

Com `pesquisa_id`, o roteiro gerado sobrescreve o questionário do rascunho da
pesquisa (aberto no `POST /pesquisas/setup`). Sem ele, a geração é efêmera.
"""

from __future__ import annotations

import json
import logging
from typing import AsyncGenerator, Callable
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request

from personas_sinteticas_quali.adapters.http.auth import (
    get_current_user_id,
    get_current_user_name,
    get_resolved_tenant_id,
)
from personas_sinteticas_quali.adapters.http.schemas import (
    GerarQuestionarioPayload,
    RoteiroEstruturadoInput,
    RoteiroGeradoOut,
)
from personas_sinteticas_quali.adapters.http.sse import sse_response
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from personas_sinteticas_quali.application.grupo_service import GrupoService
from personas_sinteticas_quali.application.llm_usage_context import (
    generation_usage_scope,
    llm_call_scope,
    stream_com_escopo_de_uso,
)
from personas_sinteticas_quali.application.questionario_focos import obter_foco
from personas_sinteticas_quali.application.questionario_prompts import DadosDoGrupo
from personas_sinteticas_quali.application.questionario_service import QuestionarioService
from personas_sinteticas_quali.config import get_settings
from personas_sinteticas_quali.dependencies import (
    get_entrevista_service_factory,
    get_grupo_service_factory,
    get_llm,
    get_questionario_service,
)
from personas_sinteticas_quali.ports import LLMClient

logger = logging.getLogger(__name__)

router = APIRouter()


def _correlation_id(pesquisa_id: str | None) -> str:
    """Usa o `pesquisa_id` do body quando for UUID; senão gera um id próprio.

    Nunca levanta: um `pesquisa_id` malformado degrada a agregação do custo do
    roteiro, mas não pode impedir o usuário de gerá-lo.

    ⚠️ Deliberadamente NÃO consulta o Redis (RN-006). Aqui o id só agrupa custo;
    exigir registro válido faria uma chave ausente — Redis fora, setup já
    descartado, rede de segurança vencida — bloquear a geração do roteiro. A
    validação forte roda só onde o id vira PK, em `/entrevistas/v2/*` (RN-008).
    Esta assimetria é o oposto da que existia antes, em que a rota validava o
    formato e a persistência gravava a string crua.
    """
    if pesquisa_id:
        try:
            return str(UUID(pesquisa_id))
        except (ValueError, AttributeError, TypeError):
            pass
    return str(uuid4())


def _entrevista_id(pesquisa_id: str | None) -> str | None:
    """Pesquisa do roteiro para o log da LLM (PRP-02): o `pesquisa_id` quando é UUID.

    É o id do rascunho aberto no setup — o mesmo que vira a PK da entrevista quando
    `/entrevistas/v2/*` o adota. Sem `pesquisa_id` válido (cliente antigo, geração
    efêmera) não há pesquisa: a chamada é gravada sem `entrevista_id` e com um
    `correlation_id` aleatório, e fica fora do relatório por pesquisa.
    """
    if not pesquisa_id:
        return None
    try:
        return str(UUID(pesquisa_id))
    except (ValueError, AttributeError, TypeError):
        return None


async def _dados_do_grupo(
    payload: GerarQuestionarioPayload, tenant_id: str, grupos: Callable[[], GrupoService]
) -> DadosDoGrupo:
    """Os dados do grupo para o roteiro por foco; falha de banco vira só o nome.

    Ler o grupo enriquece o prompt, mas não pode impedir o roteiro de sair. O
    serviço só é montado aqui, porque montá-lo já lê as settings do banco.
    """
    if not payload.grupo_id:
        return DadosDoGrupo(nome=payload.grupo_nome)
    try:
        return await grupos().dados_para_roteiro(
            payload.grupo_id, tenant_id, nome=payload.grupo_nome
        )
    except Exception:
        logger.warning("roteiro por foco: grupo %s ilegivel", payload.grupo_id, exc_info=True)
        return DadosDoGrupo(nome=payload.grupo_nome)


async def _gravar_no_rascunho(
    payload: GerarQuestionarioPayload,
    tenant_id: str,
    rascunhos: Callable[[], EntrevistaService],
    roteiro: RoteiroGeradoOut,
) -> None:
    """Sobrescreve o questionário do rascunho com o roteiro recém-gerado.

    Nunca levanta: o roteiro já foi pago e tem de chegar à tela. Sem `pesquisa_id`
    válido não há rascunho a gravar; sem rascunho vivo deste tenant (pesquisa já
    iniciada, setup descartado, Redis/banco fora no setup) o UPDATE não acha linha.
    Uma falha aqui só deixa o questionário fora do banco até a próxima edição.
    """
    if not payload.pesquisa_id:
        return
    try:
        pesquisa_id = str(UUID(payload.pesquisa_id))
    except (ValueError, AttributeError, TypeError):
        return
    blocos = [b.model_dump() for b in roteiro.blocos]
    # Foco, introdução e guia vão junto (PC-04): o `/v2/gerar` adota este rascunho e
    # usa o que está gravado quando o front não os manda. O foco é o do payload
    # (o roteiro sem foco reconhecido não o devolve, mas o texto ainda orienta).
    roteiro_gerado = {
        "foco": roteiro.foco or payload.foco,
        "introducao": roteiro.introducao,
        "guia": roteiro.guia,
    }
    try:
        await rascunhos().salvar_questionario_rascunho(
            pesquisa_id, tenant_id, blocos, roteiro_gerado=roteiro_gerado
        )
    except Exception:
        logger.warning(
            "questionario: falha ao gravar no rascunho pesquisa_id=%s", pesquisa_id,
            exc_info=True,
        )


# Mensagem fixa: a exceção do provider carrega endpoint, deployment e modelo, e
# nada disso pode chegar ao cliente. A causa completa vai só para o log.
_FALHA_AO_GERAR = "Falha ao gerar questionário."


async def _gerar_roteiro(
    payload: GerarQuestionarioPayload,
    tenant_id: str,
    svc: QuestionarioService,
    grupos: Callable[[], GrupoService],
    llm: LLMClient,
) -> RoteiroGeradoOut:
    foco = obter_foco(payload.foco)
    if foco is None:
        # Sem foco reconhecido, o texto do campo (o rótulo do card, por
        # exemplo) ainda orienta o roteiro genérico como uma linha do prompt.
        # Com grupo, o roteiro lê os mesmos dados do caminho com foco (PC-11).
        grupo = await _dados_do_grupo(payload, tenant_id, grupos) if payload.grupo_id else None
        roteiro = await svc.gerar(
            payload.objetivo, payload.grupo_nome, payload.contexto,
            foco=payload.foco, llm=llm, schema=RoteiroEstruturadoInput, grupo=grupo,
        )
        return RoteiroGeradoOut(blocos=roteiro.blocos)
    grupo = await _dados_do_grupo(payload, tenant_id, grupos)
    gerado = await svc.gerar_por_foco(payload.objetivo, foco, grupo, llm=llm)
    return RoteiroGeradoOut(foco=payload.foco, **gerado)


@router.post("/questionarios/gerar", response_model=RoteiroGeradoOut)
async def gerar_questionario(
    payload: GerarQuestionarioPayload,
    user_id: str = Depends(get_current_user_id),
    user_name: str | None = Depends(get_current_user_name),
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: QuestionarioService = Depends(get_questionario_service),
    grupos: Callable[[], GrupoService] = Depends(get_grupo_service_factory),
    llm: LLMClient = Depends(get_llm),
    rascunhos: Callable[[], EntrevistaService] = Depends(get_entrevista_service_factory),
):
    """Versão JSON, mantida para clientes antigos durante o deploy.

    ⚠️ Com foco exploratório são três chamadas LLM em série, que passam fácil
    do idle timeout de 60s do ALB e voltam 504. O front usa `/gerar/stream`.
    """
    correlation_id = _correlation_id(payload.pesquisa_id)
    try:
        with (
            generation_usage_scope(tenant_id, user_id, correlation_id),
            llm_call_scope(
                user_name=user_name, entrevista_id=_entrevista_id(payload.pesquisa_id)
            ),
        ):
            roteiro = await _gerar_roteiro(payload, tenant_id, svc, grupos, llm)
    except Exception:
        logger.warning("questionario: falha ao gerar", exc_info=True)
        raise HTTPException(status_code=502, detail=_FALHA_AO_GERAR)
    await _gravar_no_rascunho(payload, tenant_id, rascunhos, roteiro)
    return roteiro


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


async def _stream_do_roteiro(
    payload: GerarQuestionarioPayload,
    tenant_id: str,
    svc: QuestionarioService,
    grupos: Callable[[], GrupoService],
    llm: LLMClient,
    rascunhos: Callable[[], EntrevistaService],
) -> AsyncGenerator[str, None]:
    try:
        roteiro = await _gerar_roteiro(payload, tenant_id, svc, grupos, llm)
    except Exception:
        logger.warning("questionario (stream): falha ao gerar", exc_info=True)
        yield _sse({"tipo": "erro", "mensagem": _FALHA_AO_GERAR})
        return
    await _gravar_no_rascunho(payload, tenant_id, rascunhos, roteiro)
    yield _sse({"tipo": "concluido", "roteiro": roteiro.model_dump(mode="json")})


@router.post("/questionarios/gerar/stream")
async def gerar_questionario_stream(
    payload: GerarQuestionarioPayload,
    request: Request,
    user_id: str = Depends(get_current_user_id),
    user_name: str | None = Depends(get_current_user_name),
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: QuestionarioService = Depends(get_questionario_service),
    grupos: Callable[[], GrupoService] = Depends(get_grupo_service_factory),
    llm: LLMClient = Depends(get_llm),
    rascunhos: Callable[[], EntrevistaService] = Depends(get_entrevista_service_factory),
):
    """O mesmo roteiro, em SSE: `: ping` enquanto o LLM trabalha e um evento
    terminal — `concluido` com o roteiro, ou `erro`.

    O ping existe por causa do ALB (idle timeout de 60s): o exploratório encadeia
    três chamadas LLM e a resposta JSON ficava muda tempo demais (504).
    """
    return sse_response(
        stream_com_escopo_de_uso(
            _stream_do_roteiro(payload, tenant_id, svc, grupos, llm, rascunhos),
            tenant_id=tenant_id,
            user_id=user_id,
            correlation_id=_correlation_id(payload.pesquisa_id),
            user_name=user_name,
            entrevista_id=_entrevista_id(payload.pesquisa_id),
        ),
        request,
        heartbeat=get_settings().sse_heartbeat_interval_seconds,
    )

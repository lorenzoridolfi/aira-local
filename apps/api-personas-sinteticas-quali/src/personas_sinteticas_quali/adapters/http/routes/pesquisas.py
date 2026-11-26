"""Sessão de setup da pesquisa qualitativa — cunhagem e descarte do id. Sob /personas.

O id nasce aqui, no começo do setup, e não no momento em que a entrevista é
criada. Essa inversão é o que faz `quali_questionnaire` cair no mesmo
`correlation_id` das quatro etapas da pesquisa: o roteiro é gerado antes de a
entrevista existir, então quem tem de existir antes é o id.

Ele é cunhado no servidor, e não no front, porque vira a PK de
`personas.entrevistas` — um id escolhido pelo cliente poderia colidir com
entrevista existente, inclusive de outro tenant (D-01).

A linha já nasce aqui, como rascunho: o questionário fica gravado nela desde a
geração, e o início da pesquisa promove o rascunho em vez de inserir.

Antes do setup vem o LOTE (`POST /pesquisas/lote`), no clique em "Criar
questionário"/"Usar questionário salvo": é ali que o teto "Pesquisas quali" da
Capacidade é checado, e o lote junta os rascunhos dos grupos daquele clique —
o teto conta 1 por clique, não 1 por grupo.
"""

from __future__ import annotations

import logging
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException

from personas_sinteticas_quali.adapters.http.auth import (
    get_current_user_id,
    get_resolved_tenant_id,
)
from personas_sinteticas_quali.adapters.http.capacidade import (
    CapacidadeDoRequest,
    get_capacidade,
)
from personas_sinteticas_quali.adapters.http.schemas import (
    CriarPesquisaSetupBody,
    LoteResponse,
    PesquisaSetupResponse,
    QuestionarioDePesquisaOut,
    ReservarLoteBody,
    RoteiroEstruturadoInput,
)
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from personas_sinteticas_quali.dependencies import (
    get_entrevista_service,
    get_pesquisa_setup_store,
)

logger = logging.getLogger(__name__)

router = APIRouter()


async def _lote_valido(
    lote_id: str, tenant_id: str, store, capacidade: CapacidadeDoRequest
) -> bool:
    """Lote cunhado pelo servidor para este tenant e ainda sem pesquisa iniciada."""
    return (
        len(lote_id) <= 36
        and await store.lote_do_tenant(lote_id, tenant_id)
        and await capacidade.svc.lote_em_aberto(tenant_id, lote_id)
    )


@router.post("/pesquisas/lote", response_model=LoteResponse)
async def reservar_lote(
    body: ReservarLoteBody,
    tenant_id: str = Depends(get_resolved_tenant_id),
    store=Depends(get_pesquisa_setup_store),
    capacidade: CapacidadeDoRequest = Depends(get_capacidade),
):
    """Clique em "Criar questionário"/"Usar questionário salvo".

    422 `limite_capacidade` quando o cliente já usou todas as pesquisas quali do
    teto. Senão devolve o lote: o mesmo que veio no body, se ainda vale (o
    questionário foi regerado — mesmo clique), ou um novo.

    Falha no registro do lote não vira erro: o setup segue, e os rascunhos sem
    lote contam 1 cada (mais restritivo, nunca mais permissivo).
    """
    await capacidade.nova_pesquisa()
    if body.lote_id and await _lote_valido(body.lote_id, tenant_id, store, capacidade):
        return LoteResponse(lote_id=body.lote_id)
    lote_id = str(uuid4())
    await store.registrar_lote(lote_id, tenant_id)
    return LoteResponse(lote_id=lote_id)


@router.post("/pesquisas/setup", response_model=PesquisaSetupResponse)
async def abrir_pesquisa_setup(
    body: CriarPesquisaSetupBody,
    user_id: str = Depends(get_current_user_id),
    tenant_id: str = Depends(get_resolved_tenant_id),
    store=Depends(get_pesquisa_setup_store),
    svc: EntrevistaService = Depends(get_entrevista_service),
    capacidade: CapacidadeDoRequest = Depends(get_capacidade),
):
    """Cunha o id da pesquisa, o registra para este tenant e abre o rascunho.

    Falha no registro NÃO vira erro: o id volta igual e o setup segue. O
    registro serve à auditoria, não à autorização — barrar o setup por causa
    dele trocaria uma perda de agregação de custo por uma pesquisa que não
    acontece. O efeito prático de uma falha aqui é o id não ser adotado depois
    (RN-009): a pesquisa roda, com o custo do roteiro separado — exatamente o
    comportamento anterior a esta feature.
    """
    pesquisa_id = str(uuid4())
    # O `logger.warning("pesquisa_setup_registro_falhou")` de RN-003 é emitido
    # pelo próprio store, que é quem tem o traceback do Redis. Repeti-lo aqui
    # só duplicaria a linha.
    await store.registrar(pesquisa_id, tenant_id)
    # O rascunho segue a mesma regra: sem ele, o questionário só não fica salvo
    # antes do início, e a pesquisa nasce no INSERT de sempre.
    grupo_id = body.grupo_id if body.grupo_id and len(body.grupo_id) <= 36 else None
    # Só lote válido (ver `_lote_valido`); o resto vale "sem lote" e conta sozinho.
    lote_id = (
        body.lote_id
        if body.lote_id and await _lote_valido(body.lote_id, tenant_id, store, capacidade)
        else None
    )
    try:
        await svc.abrir_rascunho(pesquisa_id, tenant_id, user_id, grupo_id, lote_id)
    except Exception:
        logger.exception("pesquisa_rascunho_falhou pesquisa_id=%s", pesquisa_id)
    return PesquisaSetupResponse(pesquisa_id=pesquisa_id)


@router.delete("/pesquisas/setup/{pesquisa_id}", status_code=204)
async def descartar_pesquisa_setup(
    pesquisa_id: str,
    user_id: str = Depends(get_current_user_id),
    tenant_id: str = Depends(get_resolved_tenant_id),
    store=Depends(get_pesquisa_setup_store),
    svc: EntrevistaService = Depends(get_entrevista_service),
) -> None:
    """Limpa um setup abandonado — roteiro gerado, pesquisa nunca iniciada.

    Apaga somente a chave ainda não adotada deste tenant. Chave inexistente, de
    outro tenant ou já adotada é no-op: uma pesquisa em curso é encerrada pelo
    fim do seu stream (RN-020), e tirá-la daquele controle aqui não traria
    ganho nenhum. Nunca responde erro — o descarte da review é best-effort do
    lado do front (RN-023).
    """
    await store.descartar(pesquisa_id, tenant_id)
    try:
        await svc.descartar_rascunho(pesquisa_id, tenant_id)
    except Exception:
        logger.exception("pesquisa_rascunho_descarte_falhou pesquisa_id=%s", pesquisa_id)


@router.put("/pesquisas/{pesquisa_id}/questionario", status_code=204)
async def salvar_questionario_do_rascunho(
    pesquisa_id: str,
    body: RoteiroEstruturadoInput,
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
) -> None:
    """Sobrescreve o questionário do rascunho (edição ou questionário reaproveitado).

    404 quando o id não é rascunho vivo deste tenant: já iniciado, descartado, de
    outro tenant ou inexistente. A distinção fica invisível ao cliente.
    """
    blocos = [b.model_dump() for b in body.blocos]
    if not await svc.salvar_questionario_rascunho(pesquisa_id, tenant_id, blocos):
        raise HTTPException(status_code=404, detail="Rascunho não encontrado")


@router.get("/pesquisas/questionarios", response_model=list[QuestionarioDePesquisaOut])
async def listar_questionarios_de_pesquisas(
    tenant_id: str = Depends(get_resolved_tenant_id),
    svc: EntrevistaService = Depends(get_entrevista_service),
):
    """O questionário das pesquisas iniciadas do tenant, da mais recente à mais antiga
    (até 50). Os blocos já vêm na lista: não há rota por id."""
    return await svc.listar_questionarios_de_pesquisas(tenant_id)

"""`GET /squad/v3/participants`: agentes e personas numa lista só, para o Squad Studio.

Spec, decisões e riscos em `.specs/features/squad-studio-participants/`.

Não sai da fábrica `_crud.montar_router`: não é CRUD, não tem escrita, e o que decide o
resultado é o ESCOPO de quem chama (`tenant.get_escopo_de_leitura`, D-3), que as rotas de
acervo da v3 não têm — lá tudo é o acervo compartilhado.

    mjv-admin sem x-customer-id   → "tudo": agentes de todos os tenants + todas as personas
    tenant resolvido T            → agentes compartilhados + os de T, e as personas de T
    sem x-user-sub                → 401 · mjv-member não atribuído → 403 · public.* fora → 503

⚠ A ficha continua nas rotas de sempre: `GET /squad/v3/agents/{slug}` para o agente e
`GET /personas/grupos/{id}/personas` para a persona (design DV-1, DV-2). Esta rota só lista.
"""

import logging
from collections import Counter
from typing import Literal, Optional

from fastapi import APIRouter, Depends

import db
from ai_crew import participantes
from routes._guard import guard as _guard
from tenant import EscopoDeLeitura, get_escopo_de_leitura
from v3.schemas import RespostaDosParticipantes

log = logging.getLogger(__name__)

router = APIRouter(prefix="/participants", tags=["v3"])


@router.get("", response_model=RespostaDosParticipantes)
async def listar_participantes(
    kind: Optional[Literal["agent", "persona"]] = None,
    escopo: EscopoDeLeitura = Depends(get_escopo_de_leitura),
):
    itens = await _guard(
        db.read(lambda s: s.run_sync(lambda conn: participantes.listar(conn, escopo, kind)))
    )
    # Contagem, e não nomes: o nome de uma persona é dado do cliente e não vai para o log.
    contagem = Counter(i["kind"] for i in itens)
    log.info(
        "v3: participantes escopo=%s kind=%s agentes=%d personas=%d",
        "todos" if escopo.todos else escopo.tenant_id,
        kind or "*",
        contagem["agent"],
        contagem["persona"],
    )
    return {"items": itens}

"""Resolução do tenant pelo DONO da linha (`public.users`) — rede das escritas.

Todo caminho HTTP de escrita informa o tenant efetivo do request (o mesmo que a
leitura usa, resolvido em `adapters/http/auth.py`). Este módulo cobre o caso em
que não há request: o callback interno da orquestração
(`POST /personas/interno/orquestracao/{job}/concluido`) é chamado pela lambda, e
o meta do job no Redis só guarda o `user_id` do solicitante.

Substitui o antigo `or DEV_TENANT_ID`. A diferença é a direção do erro: o
fallback constante gravava no tenant de dev e seguia em frente — foi assim que
100% do acervo foi parar no tenant `0000…`; aqui, não resolver devolve `None` e
quem chama levanta `TenantNaoResolvido`.

⚠️ O `user_id` é `public.users.id` (a api-auth assina `sub = users.id` desde a
remoção do Keycloak) — NÃO um `keycloak_id`. Casar por `keycloak_id` foi
exatamente o defeito da entrega anterior: o JOIN não casava em nenhum usuário.
"""

from __future__ import annotations

import logging
from typing import Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

_SQL_TENANT_DO_DONO = (
    "SELECT tenant_id FROM public.users WHERE id = :user_id LIMIT 1"
)


async def tenant_do_dono(session: AsyncSession, user_id: Optional[str]) -> Optional[str]:
    """Tenant de `public.users` pelo id do dono; `None` quando não resolve.

    O SELECT roda dentro de um SAVEPOINT porque a sessão recebida é a MESMA da
    escrita em curso: no Postgres, um erro de SQL (schema `public` ausente, id
    que não é UUID) aborta a transação inteira e derrubaria o INSERT seguinte
    com "current transaction is aborted". Com o savepoint, a falha da consulta
    fica contida e a escrita segue — para falhar, se for o caso, pelo motivo
    certo (`TenantNaoResolvido`), não por dano colateral.
    """
    if not user_id:
        return None
    try:
        async with session.begin_nested():
            row = (
                await session.execute(text(_SQL_TENANT_DO_DONO), {"user_id": user_id})
            ).first()
    except Exception:
        logger.exception(
            "tenant_do_dono: falha ao consultar public.users para user_id=%s", user_id
        )
        return None
    if row is None or row[0] is None:
        logger.warning(
            "tenant_do_dono: user_id=%s ausente de public.users ou sem tenant", user_id
        )
        return None
    return str(row[0])

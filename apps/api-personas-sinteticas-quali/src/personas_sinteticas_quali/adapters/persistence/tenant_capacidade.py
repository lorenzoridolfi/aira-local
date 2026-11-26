"""Adapter do port CapacidadeTenantReader — `public.tenants` + contagens em `personas`.

Os tetos moram no api-app (`tenants.capacity_limits`, gravado pelo accordion
"Capacidade" do drill-in), na MESMA engine: a leitura é cross-schema, como a do
`SQLAlchemyUserDirectory`, sem endpoint interno nem segredo novo.

FAIL-OPEN em todos os métodos: tenant ausente, id que não é UUID (o `CAST` falha)
ou banco fora devolvem "sem limite" / contagem zero, com log. Bloquear a geração
por erro de leitura seria pior que deixar passar um pedido acima do teto.

Cada método abre a sua própria sessão (leitura pura, sem commit), fora da
transação de escrita do request.
"""

from __future__ import annotations

import logging
from typing import Callable

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import aliased

from personas_sinteticas_quali.adapters.persistence.models import (
    Entrevista as EntrevistaORM,
    GrupoPersona as GrupoORM,
    Persona as PersonaORM,
)
from personas_sinteticas_quali.domain.capacidade import (
    SEM_LIMITES,
    CapacidadeTenant,
    capacidade_de,
)
from personas_sinteticas_quali.domain.entities import STATUS_RASCUNHO

logger = logging.getLogger(__name__)

_SQL_CAPACIDADE = (
    "SELECT tools_enabled, capacity_limits FROM public.tenants "
    "WHERE id = CAST(:tenant_id AS uuid) LIMIT 1"
)


class SQLAlchemyCapacidadeTenant:
    """Implementa o port `CapacidadeTenantReader` sobre a engine do serviço.

    Recebe a FÁBRICA do sessionmaker (e não o sessionmaker): montar a engine lê
    as settings, e a falha disso também tem de cair no fail-open.
    """

    def __init__(self, sessionmaker_factory: Callable[[], async_sessionmaker[AsyncSession]]) -> None:
        self._sf_factory = sessionmaker_factory

    async def obter(self, tenant_id: str) -> CapacidadeTenant:
        if not tenant_id:
            return SEM_LIMITES
        try:
            async with self._sf_factory()() as session:
                row = (
                    await session.execute(text(_SQL_CAPACIDADE), {"tenant_id": tenant_id})
                ).first()
        except Exception:
            logger.exception("capacidade: falha ao ler public.tenants para tenant_id=%s", tenant_id)
            return SEM_LIMITES
        if row is None:
            logger.warning("capacidade: tenant_id=%s ausente de public.tenants", tenant_id)
            return SEM_LIMITES
        return capacidade_de(row[0], row[1])

    async def contar_grupos(self, tenant_id: str) -> int:
        # Delete de grupo é físico: o count já é o total vigente do tenant.
        stmt = select(func.count()).select_from(GrupoORM).where(GrupoORM.tenant_id == tenant_id)
        return await self._contar(stmt, "grupos", tenant_id)

    async def contar_personas_do_grupo(self, grupo_id: str) -> int:
        # Todas as personas do grupo, de qualquer usuário: o teto é do grupo.
        stmt = select(func.count()).select_from(PersonaORM).where(PersonaORM.grupo_id == grupo_id)
        return await self._contar(stmt, "personas do grupo", grupo_id)

    async def contar_pesquisas(self, tenant_id: str) -> int:
        # 1 por lote (clique do setup); pesquisa antiga sem lote conta sozinha.
        # Rascunho é setup em andamento e excluída libera a vaga: nenhum conta.
        stmt = (
            select(func.count(func.distinct(func.coalesce(EntrevistaORM.lote_id, EntrevistaORM.id))))
            .where(EntrevistaORM.tenant_id == tenant_id)
            .where(EntrevistaORM.deletado_em.is_(None))
            .where(EntrevistaORM.status.is_distinct_from(STATUS_RASCUNHO))
        )
        return await self._contar(stmt, "pesquisas", tenant_id)

    async def lote_ja_contado(self, tenant_id: str, entrevista_id: str) -> bool:
        # Outra linha do MESMO lote já iniciada (e não excluída): este clique já
        # ocupa a sua vaga, e o grupo seguinte não consome outra.
        outra = aliased(EntrevistaORM)
        stmt = (
            select(func.count())
            .select_from(EntrevistaORM)
            .join(outra, outra.lote_id == EntrevistaORM.lote_id)
            .where(EntrevistaORM.id == entrevista_id)
            .where(EntrevistaORM.tenant_id == tenant_id)
            .where(EntrevistaORM.lote_id.is_not(None))
            .where(outra.id != EntrevistaORM.id)
            .where(outra.tenant_id == tenant_id)
            .where(outra.deletado_em.is_(None))
            .where(outra.status.is_distinct_from(STATUS_RASCUNHO))
        )
        return await self._contar(stmt, "lote da pesquisa", entrevista_id) > 0

    async def lote_iniciado(self, tenant_id: str, lote_id: str) -> bool:
        stmt = (
            select(func.count())
            .select_from(EntrevistaORM)
            .where(EntrevistaORM.tenant_id == tenant_id)
            .where(EntrevistaORM.lote_id == lote_id)
            .where(EntrevistaORM.deletado_em.is_(None))
            .where(EntrevistaORM.status.is_distinct_from(STATUS_RASCUNHO))
        )
        return await self._contar(stmt, "lote iniciado", lote_id) > 0

    async def _contar(self, stmt, oque: str, chave: str) -> int:
        try:
            async with self._sf_factory()() as session:
                return int((await session.execute(stmt)).scalar_one() or 0)
        except Exception:
            logger.exception("capacidade: falha ao contar %s (%s)", oque, chave)
            return 0

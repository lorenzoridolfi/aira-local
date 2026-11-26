"""Library catalog cards (LIB-01/02/04): agents and squads of the caller's tenant.

Any caller with ``runs:read`` reads the catalog of ``principal.tenant_id`` — already the
effective tenant (for ``mjv-admin``, the ``x-customer-id`` one). Squads follow their audience
(AUD-08): "MJV sem cliente" (``principal.unscoped``) sees every published squad. The reader
resolves scope, precedence, current versions and (for squads) the published-only filter; these
use cases apply the card rules of :mod:`app.modules.admin.domain.catalog` and log what fell back
to a default (unknown archetype, method without icon, dropped member) by slug. Other logs carry
counts, never names.
"""

import logging

from app.modules.admin.application.ports.catalog import CatalogCardReader
from app.modules.admin.domain.catalog import (
    ExpertCard,
    ExpertRow,
    SquadCard,
    SquadRow,
    expert_card,
    has_method_icon,
    is_known_archetype,
    squad_card,
)
from app.shared.application.principal import Principal

#: Scope that reads the catalog: the same one that reads runs (any library user has it).
CATALOG_READ_SCOPE = "runs:read"

logger = logging.getLogger(__name__)


def _warn_fallbacks(row: ExpertRow) -> None:
    if not is_known_archetype(row.archetype):
        logger.warning(
            "catalog agent with unknown archetype, shown as expert",
            extra={"slug": row.slug, "archetype": row.archetype},
        )
    for method in row.methods:
        if not has_method_icon(method.slug):
            logger.warning(
                "catalog method without icon, using the default",
                extra={"slug": row.slug, "method": method.slug},
            )


def _warn_dropped_members(row: SquadRow) -> None:
    dropped = [m.expert_slug for m in row.members if not m.available]
    if dropped:
        logger.warning(
            "catalog squad members archived or out of scope, dropped",
            extra={"slug": row.slug, "experts": dropped},
        )


class ListCatalogExpertsUseCase:
    def __init__(self, *, reader: CatalogCardReader) -> None:
        self._reader = reader

    async def execute(self, principal: Principal) -> list[ExpertCard]:
        principal.require_scope(CATALOG_READ_SCOPE)
        rows = await self._reader.experts(principal.tenant_id)
        for row in rows:
            _warn_fallbacks(row)
        cards = [expert_card(row) for row in rows]
        logger.info(
            "catalog agents listed",
            extra={"tenant_id": principal.tenant_id, "agents": len(cards)},
        )
        return cards


class ListCatalogSquadsUseCase:
    def __init__(self, *, reader: CatalogCardReader) -> None:
        self._reader = reader

    async def execute(self, principal: Principal) -> list[SquadCard]:
        principal.require_scope(CATALOG_READ_SCOPE)
        rows = await self._reader.squads(principal.tenant_id, unscoped=principal.unscoped)
        for row in rows:
            _warn_dropped_members(row)
        cards = [squad_card(row) for row in rows]
        logger.info(
            "catalog squads listed",
            extra={"tenant_id": principal.tenant_id, "squads": len(cards)},
        )
        return cards

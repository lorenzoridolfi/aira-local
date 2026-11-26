"""Squad audience use cases (AUD-05..07, D-6/D-7/D-10).

- :class:`GetAudienceMapUseCase`: any ``mjv-*`` role reads the map of every active squad (the
  Studio's badge). A customer never learns which other customers a squad serves.
- :class:`ReplaceSquadAudienceUseCase` / :class:`SetSquadPersonalizarUseCase`: ``mjv-admin``
  only (by role, like the rest of the admin, AD-1). ``tenantIds`` are trimmed and
  de-duplicated; a blank one is a 422. A missing or archived squad is a 404.

After a write the engine's catalog cache is told the squad changed (best effort, the same hook
as a library write): the audience decides what the catalog and the triage list.
"""

import logging
from collections.abc import Mapping, Sequence

from app.modules.admin.application.ports.audience import SquadAudienceRepository
from app.modules.admin.application.ports.integrations import CatalogChangeListener
from app.modules.admin.application.use_cases._common import announce_change
from app.modules.admin.domain.audience import SquadAudience, normalize_tenant_ids
from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.principal import Principal
from app.shared.application.roles import require_mjv_admin
from app.shared.domain.errors import ForbiddenError, NotFoundError

MJV_ROLE_PREFIX = "mjv-"

logger = logging.getLogger(__name__)


def require_mjv_role(principal: Principal) -> None:
    """Any MJV role (``mjv-admin``, ``mjv-member``…) reads the audience map (AUD-07)."""
    if not any(role.startswith(MJV_ROLE_PREFIX) for role in principal.roles):
        raise ForbiddenError("requires an MJV role")


def _squad_not_found(slug: str) -> NotFoundError:
    return NotFoundError(f"squad '{slug}' not found")


class GetAudienceMapUseCase:
    def __init__(self, *, repository: SquadAudienceRepository) -> None:
        self._repository = repository

    async def execute(self, principal: Principal) -> Mapping[str, SquadAudience]:
        require_mjv_role(principal)
        return await self._repository.map()


class ReplaceSquadAudienceUseCase:
    def __init__(
        self, *, repository: SquadAudienceRepository, listener: CatalogChangeListener
    ) -> None:
        self._repository = repository
        self._listener = listener

    async def execute(
        self, slug: str, tenant_ids: Sequence[str], all_clients: bool, principal: Principal
    ) -> SquadAudience:
        require_mjv_admin(principal)
        cleaned = normalize_tenant_ids(tenant_ids)
        audience = await self._repository.replace(
            slug, tenant_ids=cleaned, all_clients=all_clients, by=principal.sub
        )
        if audience is None:
            raise _squad_not_found(slug)
        await announce_change(self._listener, EntityKind.SQUAD, slug, LibraryScope.shared())
        logger.info(
            "squad audience replaced",
            extra={"slug": slug, "tenants": len(cleaned), "all_clients": all_clients},
        )
        return audience


class SetSquadPersonalizarUseCase:
    def __init__(
        self, *, repository: SquadAudienceRepository, listener: CatalogChangeListener
    ) -> None:
        self._repository = repository
        self._listener = listener

    async def execute(self, slug: str, ligado: bool, principal: Principal) -> SquadAudience:
        require_mjv_admin(principal)
        audience = await self._repository.set_personalizar(slug, ligado=ligado)
        if audience is None:
            raise _squad_not_found(slug)
        await announce_change(self._listener, EntityKind.SQUAD, slug, LibraryScope.shared())
        logger.info("squad personalizar set", extra={"slug": slug, "ligado": ligado})
        return audience

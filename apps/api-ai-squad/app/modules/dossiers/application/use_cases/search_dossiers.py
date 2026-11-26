from dataclasses import dataclass

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.hybrid_search import HybridSearch, SearchHit
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.domain.dossier import require_dossier_ids
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import NotFoundError, ValidationError

MAX_TOP_K = 50


@dataclass(frozen=True, slots=True)
class SearchDossiersQuery:
    dossier_ids: tuple[int, ...]
    query: str
    top_k: int | None


class SearchDossiers:
    """Debug search with the same logic the participants use (``POST /dossiers/{id}/search``)."""

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        search: HybridSearch,
        settings: DossierSettings,
    ) -> None:
        self._uow_factory = uow_factory
        self._search = search
        self._settings = settings

    async def execute(self, query: SearchDossiersQuery, principal: Principal) -> list[SearchHit]:
        ids = require_dossier_ids(query.dossier_ids)
        top_k = self._settings.default_top_k if query.top_k is None else query.top_k
        if not 1 <= top_k <= MAX_TOP_K:
            raise ValidationError(f"top_k must be between 1 and {MAX_TOP_K}")
        async with self._uow_factory() as uow:
            visible = await uow.dossiers.get_many(ids, tenant_id=principal.tenant_id)
        if len(visible) != len(ids):
            raise NotFoundError("dossier not found")
        return await self._search.search(query.query, dossier_ids=ids, top_k=top_k)

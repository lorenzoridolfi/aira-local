"""Removing and moving one slice of a dossier (the Studio's "apagar" and "mover" documento).

A dossier save may not drop a slice (``check_slices_kept``, v3 P-4): published versions are
immutable (INV-10) and older agent versions point to the slice. These two gestures go around
the save instead, on the slice row itself:

- **remove** marks the slice ``removed_at`` (v4_0015). An agent whose current version
  declares it by name blocks it (409 ``in_use``, the archive's ``referenciado_por``); an agent
  that uses the whole dossier does not, it just stops seeing that file.
- **move** hands the slice to another dossier of the same library, keeping its id, versions
  and agent edges: an agent that declared it now finds it in the target. A live slice with
  the same filename in the target is a 409.

After the commit, as on save: the engine's catalog cache is told, and the RAG forgets the
slice in the source (and, on a move, ingests it in the target). Both are best effort.
"""

import logging

from app.modules.admin.application.ports.integrations import (
    CatalogChangeListener,
    DossierSliceSync,
)
from app.modules.admin.application.ports.library import LibraryUnitOfWork
from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.errors import InUseError
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.principal import Principal
from app.shared.application.roles import require_mjv_admin
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import ConflictError, NotFoundError, ValidationError

from ._common import announce_change, sync_slices

logger = logging.getLogger(__name__)

type LibraryUowFactory = UnitOfWorkFactory[LibraryUnitOfWork]

DOSSIER = EntityKind.DOSSIER


def _dossier_not_found(slug: str) -> NotFoundError:
    return NotFoundError(f"dossier '{slug}' not found")


def _slice_not_found(slug: str, filename: str) -> NotFoundError:
    return NotFoundError(f"document '{filename}' not found in dossier '{slug}'")


class SliceUseCase:
    def __init__(
        self,
        *,
        uow_factory: LibraryUowFactory,
        listener: CatalogChangeListener,
        slice_sync: DossierSliceSync,
    ) -> None:
        self._uow_factory = uow_factory
        self._listener = listener
        self._slice_sync = slice_sync

    async def remove(
        self, slug: str, filename: str, principal: Principal, scope: LibraryScope
    ) -> None:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            row = await uow.identities.lock(DOSSIER, slug, scope)
            if row is None or row.archived:
                raise _dossier_not_found(slug)
            found = await uow.reader.live_slice(row.id, filename)
            if found is None:
                raise _slice_not_found(slug, filename)
            references = await uow.usage.who_uses_slice(found.slice_id)
            if references:
                raise InUseError(DOSSIER, slug, references)
            await uow.versions.remove_slice(found.slice_id)
            await uow.commit()
        await announce_change(self._listener, DOSSIER, slug, scope)
        await self._forget(row.id, filename)

    async def move(
        self, slug: str, filename: str, target: str, principal: Principal, scope: LibraryScope
    ) -> None:
        require_mjv_admin(principal)
        if target == slug:
            raise ValidationError("the document is already in this dossier")
        async with self._uow_factory() as uow:
            # Both rows locked in slug order: two crossed moves cannot deadlock.
            rows = {s: await uow.identities.lock(DOSSIER, s, scope) for s in sorted((slug, target))}
            source, destination = rows[slug], rows[target]
            if source is None or source.archived:
                raise _dossier_not_found(slug)
            if destination is None or destination.archived:
                raise _dossier_not_found(target)
            found = await uow.reader.live_slice(source.id, filename)
            if found is None:
                raise _slice_not_found(slug, filename)
            if await uow.reader.live_slice(destination.id, filename) is not None:
                raise ConflictError(
                    f"a document named '{filename}' already exists in dossier '{target}'"
                )
            await uow.versions.move_slice(found.slice_id, destination.id)
            await uow.commit()
        await announce_change(self._listener, DOSSIER, slug, scope)
        await announce_change(self._listener, DOSSIER, target, scope)
        await self._forget(source.id, filename)
        await sync_slices(self._slice_sync, destination.id, scope, [found])

    async def _forget(self, dossier_id: int, filename: str) -> None:
        try:
            await self._slice_sync.slices_removed(dossier_id, [filename])
        except Exception:
            logger.warning(
                "dossier slice could not be forgotten by the RAG",
                extra={"dossier_id": dossier_id, "filename": filename},
                exc_info=True,
            )

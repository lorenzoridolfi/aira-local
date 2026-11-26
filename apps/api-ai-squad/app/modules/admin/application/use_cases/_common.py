"""Helpers shared by the admin use cases: best-effort side effects.

The ``mjv-admin`` gate (A-2) is ``app.shared.application.roles.require_mjv_admin``, shared with
the orchestration module (EX-02)."""

import logging
from collections.abc import Sequence

from app.modules.admin.application.ports.integrations import (
    CatalogChangeListener,
    DossierSliceSync,
)
from app.modules.admin.application.ports.library import SliceChange
from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.scope import LibraryScope

logger = logging.getLogger(__name__)


async def announce_change(
    listener: CatalogChangeListener, kind: EntityKind, slug: str, scope: LibraryScope
) -> None:
    """Tell the engine the library changed. The write is already committed; a cache that
    cannot be invalidated expires on its own TTL, so a failure here must not fail the request."""
    try:
        await listener.changed(kind, slug, scope)
    except Exception:
        logger.warning(
            "catalog change notification failed",
            extra={"entity": kind.value, "slug": slug},
            exc_info=True,
        )


async def sync_slices(
    sync: DossierSliceSync,
    dossier_id: int,
    scope: LibraryScope,
    changes: Sequence[SliceChange],
) -> None:
    """Schedule the RAG (re)ingestion of the slices that got a new version. Best effort: the
    slices are committed; an ingestion that could not be scheduled can be redone by the
    ``ingest_ai_crew_dossiers`` script."""
    if not changes:
        return
    try:
        await sync.slices_changed(dossier_id, scope, changes)
    except Exception:
        logger.warning(
            "dossier slice ingestion could not be scheduled",
            extra={"dossier_id": dossier_id, "slices": len(changes)},
            exc_info=True,
        )


async def dossier_status(sync: DossierSliceSync, dossier_id: int) -> str | None:
    """RAG status of a dossier for its sheet; unknown (``None``) when the RAG cannot answer."""
    try:
        return await sync.ingestion_status(dossier_id)
    except Exception:
        logger.warning(
            "dossier ingestion status unavailable", extra={"dossier_id": dossier_id}, exc_info=True
        )
        return None

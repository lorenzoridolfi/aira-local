"""SQL building blocks shared by the admin adapters.

- :func:`current_version_id`: the v3 "current version" of an identity (``v3-reference.md``
  §1) — the published one its pointer names, else the highest number.
- :func:`in_library`: the exact library of a scope (shared = ``tenant_id IS NULL``).
- :func:`visible_from`: what slug references of a scope may point to (shared + customer).
  Both are ``true`` for an identity without ``tenant_id`` (``squad``, D-8/D-9: no library).
- :func:`owner_of`: the ``tenant_id`` column of an identity, or a typed NULL for ``squad``.
- :func:`squad_in_audience`: the squad audience of a tenant (D-10).
- :class:`AiCrewFeatures`: optional columns the database may not have yet (MAP-5).
- :func:`translate_integrity_error`: database errors → domain errors.
"""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from sqlalchemy import (
    ColumnElement,
    ScalarSelect,
    Table,
    Text,
    and_,
    cast,
    func,
    null,
    or_,
    select,
    text,
    true,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.infrastructure.persistence.tables import (
    EXPERT_BADGE_COLUMNS,
    KindTables,
    squad,
    squad_tenant,
)
from app.shared.domain.errors import (
    ConcurrentModificationError,
    ConflictError,
    InvalidTransitionError,
)

UNIQUE_VIOLATION = "23505"
INTEGRITY_VIOLATION = "23000"


def current_version_id(kt: KindTables, identity: Table | None = None) -> ScalarSelect[Any]:
    """Correlated scalar subquery: id of the current version of ``identity`` (default: the
    kind's identity table)."""
    ident = identity if identity is not None else kt.identity
    v = kt.version.alias()
    return (
        select(v.c.id)
        .where(v.c[kt.fk] == ident.c.id)
        .order_by((v.c.id == ident.c.published_version_id).desc(), v.c.version.desc())
        .limit(1)
        .correlate(ident)
        .scalar_subquery()
    )


def has_library(identity: Table) -> bool:
    """Whether the identity belongs to a library (every kind but ``squad``, D-1)."""
    return "tenant_id" in identity.c


def owner_of(identity: Table) -> ColumnElement[Any]:
    """``tenant_id`` of the identity; NULL (no owner) for a library-less ``squad``."""
    if has_library(identity):
        return identity.c.tenant_id
    return cast(null(), Text).label("tenant_id")


def in_library(identity: Table, scope: LibraryScope) -> ColumnElement[bool]:
    if not has_library(identity):
        return true()
    if scope.tenant_id is None:
        return identity.c.tenant_id.is_(None)
    return identity.c.tenant_id == scope.tenant_id


def visible_from(identity: Table, scope: LibraryScope) -> ColumnElement[bool]:
    if not has_library(identity):
        return true()
    shared = identity.c.tenant_id.is_(None)
    if scope.tenant_id is None:
        return shared
    return or_(shared, identity.c.tenant_id == scope.tenant_id)


def squad_in_audience(tenant_id: str, *, unscoped: bool = False) -> ColumnElement[bool]:
    """Squad audience (D-10) of an ACTIVE squad: ``all_clients`` or a ``squad_tenant`` row of
    ``tenant_id``; "MJV sem cliente" (``unscoped``) sees every squad."""
    if unscoped:
        return true()
    associated = (
        select(squad_tenant.c.squad_id)
        .where(squad_tenant.c.squad_id == squad.c.id, squad_tenant.c.tenant_id == tenant_id)
        .exists()
    )
    return or_(squad.c.all_clients.is_(True), associated)


def active_in_library(identity: Table, scope: LibraryScope) -> ColumnElement[bool]:
    return and_(in_library(identity, scope), identity.c.archived_at.is_(None))


def next_version_number(version: Table, fk: str, identity_id: int) -> ScalarSelect[Any]:
    return (
        select(func.coalesce(func.max(version.c.version), 0) + 1)
        .where(version.c[fk] == identity_id)
        .scalar_subquery()
    )


class AiCrewFeatures:
    """Optional ``ai_crew`` columns, detected once per process on first use."""

    def __init__(self) -> None:
        self._expert_badge: bool | None = None
        self._lock = asyncio.Lock()

    async def expert_badge(self, session: AsyncSession) -> bool:
        """Whether ``expert_version`` has ``avatar_url``, ``group_label`` and ``traits``."""
        if self._expert_badge is None:
            async with self._lock:
                if self._expert_badge is None:
                    found = await session.execute(
                        text(
                            "SELECT column_name FROM information_schema.columns"
                            " WHERE table_schema = 'ai_crew' AND table_name = 'expert_version'"
                            " AND column_name = ANY(:names)"
                        ),
                        {"names": list(EXPERT_BADGE_COLUMNS)},
                    )
                    self._expert_badge = len(found.all()) == len(EXPERT_BADGE_COLUMNS)
        return self._expert_badge

    def assume(self, *, expert_badge: bool) -> None:
        """Fix the detection result (tests)."""
        self._expert_badge = expert_badge


def translate_integrity_error(exc: IntegrityError) -> Exception | None:
    """Domain error for a known ``ai_crew`` violation; ``None`` when it is not one."""
    state = getattr(exc.orig, "sqlstate", None)
    message = str(exc.orig)
    if state == INTEGRITY_VIOLATION and "INV-10" in message:
        return InvalidTransitionError("a published version is immutable")
    if state == UNIQUE_VIOLATION and ("_version_seq" in message or "um_rascunho" in message):
        return ConcurrentModificationError("the item changed concurrently; retry")
    if state == UNIQUE_VIOLATION and "uq_dossier_slice_arquivo" in message:
        # A move raced with a save of the same filename in the target (v4_0015).
        return ConflictError("the target dossier already has a document with this name")
    return None


def is_slug_violation(exc: IntegrityError) -> bool:
    message = str(exc.orig)
    # ``uq_<kind>_slug_compartilhado``/``_do_tenant`` and the global ``uq_squad_slug`` (D-8).
    return getattr(exc.orig, "sqlstate", None) == UNIQUE_VIOLATION and "_slug" in message


@asynccontextmanager
async def savepoint(session: AsyncSession) -> AsyncIterator[None]:
    """Run statements in a SAVEPOINT; known ``ai_crew`` violations become domain errors and
    the surrounding transaction stays usable."""
    try:
        async with session.begin_nested():
            yield
    except IntegrityError as exc:
        translated = translate_integrity_error(exc)
        if translated is None:
            raise
        raise translated from exc

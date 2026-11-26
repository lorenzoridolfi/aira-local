"""``ReferenceResolver``: slug references of a body → internal ids (v3 §2.3).

Only **active** items count; a customer scope sees the shared library plus its own, and its own
item wins on a slug collision. A squad has no library (D-9): its references always resolve in
the shared library, whatever the scope. Every missing reference is reported at once, with the
same labels as the in-memory library (``method 'x'``, ``slice of dossier 'd': 'f'``…).
"""

from collections.abc import Iterable

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.application.ports.library import ResolvedReferences
from app.modules.admin.domain.entities import (
    AgentBody,
    DossierBody,
    EntityBody,
    EntityKind,
    MethodBody,
    SquadBody,
)
from app.modules.admin.domain.errors import InvalidReferenceError
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.infrastructure.persistence import tables as t
from app.modules.admin.infrastructure.persistence.common import visible_from


class SqlAlchemyReferenceResolver:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def resolve(self, body: EntityBody, scope: LibraryScope) -> ResolvedReferences:
        missing: list[str] = []
        if isinstance(body, SquadBody):
            scope = LibraryScope.shared()  # D-9: a library-less squad points to the shared one
        refs = await self._resolve(body, scope, missing)
        if missing:
            raise InvalidReferenceError(missing)
        return refs

    async def _resolve(
        self, body: EntityBody, scope: LibraryScope, missing: list[str]
    ) -> ResolvedReferences:
        match body:
            case AgentBody():
                methods = await self._pick(
                    EntityKind.METHOD, (m.method_slug for m in body.methods), scope, missing
                )
                dossiers = await self._pick(
                    EntityKind.DOSSIER, (d.dossier_slug for d in body.dossiers), scope, missing
                )
                slices: dict[tuple[str, str], int] = {}
                for link in body.dossiers:
                    for item in link.slices:
                        slice_id = await self._slice(dossiers.get(link.dossier_slug), item.filename)
                        if slice_id is None:
                            missing.append(
                                f"slice of dossier '{link.dossier_slug}': '{item.filename}'"
                            )
                        else:
                            slices[(link.dossier_slug, item.filename)] = slice_id
                # v3 still accepts a tension in prose: only the ones that name an agent become
                # the vault's edge, and none is reported missing (strict in wave B).
                tensions = await self._pick(EntityKind.AGENT, body.tensions, scope, [])
                return ResolvedReferences(
                    agents=tensions, methods=methods, dossiers=dossiers, slices=slices
                )
            case MethodBody():
                arts = (
                    await self._artifact(body.visual_artifact_path, "method", missing)
                    if body.visual_artifact_path
                    else {}
                )
                return ResolvedReferences(visual_artifacts=arts)
            case SquadBody():
                agent_slugs = [s.agent_slug for s in body.seats if s.agent_slug]
                if body.synthesizer_fallback_agent_slug:
                    agent_slugs.append(body.synthesizer_fallback_agent_slug)
                agents = await self._pick(EntityKind.AGENT, agent_slugs, scope, missing)
                dossiers = await self._pick(
                    EntityKind.DOSSIER,
                    (s.dossier_slug for s in body.seats if s.dossier_slug),
                    scope,
                    missing,
                )
                methods = (
                    await self._pick(EntityKind.METHOD, [body.quality_gate_rubric], scope, missing)
                    if body.quality_gate_rubric
                    else {}
                )
                arts = (
                    await self._artifact(body.readout_template, "readout", missing)
                    if body.readout_template
                    else {}
                )
                return ResolvedReferences(
                    agents=agents, methods=methods, dossiers=dossiers, visual_artifacts=arts
                )
            case DossierBody():
                return ResolvedReferences()

    async def _pick(
        self, kind: EntityKind, slugs: Iterable[str], scope: LibraryScope, missing: list[str]
    ) -> dict[str, int]:
        wanted = list(dict.fromkeys(slugs))
        if not wanted:
            return {}
        identity = t.KIND_TABLES[kind].identity
        rows = (
            await self._session.execute(
                select(identity.c.slug, identity.c.id, identity.c.tenant_id).where(
                    identity.c.slug.in_(wanted),
                    identity.c.archived_at.is_(None),
                    visible_from(identity, scope),
                )
            )
        ).all()
        visible: dict[str, int] = {}
        # Shared first, so the customer's own item overwrites it (the customer wins).
        for slug, identity_id, _ in sorted(rows, key=lambda r: r.tenant_id is not None):
            visible[slug] = int(identity_id)
        found: dict[str, int] = {}
        for slug in wanted:
            if slug in visible:
                found[slug] = visible[slug]
            else:
                missing.append(f"{kind.value} '{slug}'")
        return found

    async def _slice(self, dossier_id: int | None, filename: str) -> int | None:
        if dossier_id is None:
            return None
        ds = t.dossier_slice
        found = await self._session.scalar(
            select(ds.c.id).where(
                and_(
                    ds.c.dossier_id == dossier_id,
                    ds.c.filename == filename,
                    ds.c.removed_at.is_(None),
                )
            )
        )
        return int(found) if found is not None else None

    async def _artifact(self, path: str, category: str, missing: list[str]) -> dict[str, int]:
        va = t.visual_artifact
        found = await self._session.scalar(
            select(va.c.id).where(va.c.path == path, va.c.category == category).limit(1)
        )
        if found is None:
            missing.append(f"visual artifact '{path}' of category '{category}'")
            return {}
        return {path: int(found)}

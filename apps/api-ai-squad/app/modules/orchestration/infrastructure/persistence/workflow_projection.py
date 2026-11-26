"""Read side of the catalog: projects ``ai_crew`` squads and experts onto the domain.

Implements ``WorkflowRepository`` and ``CatalogRepository`` (decision D-2, chain in
``docs/schema-mapping.md`` §3.2). Visibility (decision D-4, MAP-6) is applied in SQL: an
expert/method/dossier is visible when it is not archived and is either shared
(``tenant_id IS NULL``) or the caller's; when both exist with the same slug, the tenant's wins.

A squad has no library (squad audience D-1/D-8): its slug is global, so it resolves only by
being active (:func:`squad_active`). Who may START a run on it is its audience
(:func:`squad_visible_to`, D-10), checked by the ``SquadAudienceGate`` before the run exists;
reads of an existing run never re-check it (AUD-11).

Each call opens its own short read-only session; nothing here is part of a unit of work.
"""

import logging
from collections import defaultdict
from collections.abc import Sequence

from sqlalchemy import ColumnElement, and_, exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.application.ports.outbound.catalog import WorkflowVersionInfo
from app.modules.orchestration.domain.catalog import Participant
from app.modules.orchestration.domain.workflow import Workflow
from app.shared.domain.errors import ValidationError

from .ai_crew_models import (
    DossierRow,
    ExpertMethodRow,
    ExpertRow,
    ExpertVersionRow,
    MethodRow,
    MethodVersionRow,
    SquadExpertRow,
    SquadPhaseRow,
    SquadRow,
    SquadVersionRow,
)
from .mappers_catalog import CatalogDefaults, MethodRecord, to_participant, to_step
from .own_models import (
    ExpertSettingsModel,
    MethodSettingsModel,
    PhaseSettingsModel,
    SquadTenantModel,
)

logger = logging.getLogger(__name__)

type _IdentityModel = type[ExpertRow] | type[MethodRow] | type[DossierRow]


def visible_to(model: _IdentityModel, tenant_id: str) -> ColumnElement[bool]:
    """D-4: active and either shared or owned by ``tenant_id``."""
    return and_(
        model.archived_at.is_(None),
        or_(model.tenant_id.is_(None), model.tenant_id == tenant_id),
    )


def tenant_first(model: _IdentityModel) -> ColumnElement[bool]:
    """Sort key that puts the tenant's own entry before the shared one (``false < true``)."""
    return model.tenant_id.is_(None)


def squad_active() -> ColumnElement[bool]:
    """A squad resolves while it is not archived (D-8: slug global, no library)."""
    return SquadRow.archived_at.is_(None)


def squad_visible_to(tenant_id: str, *, unscoped: bool = False) -> ColumnElement[bool]:
    """Squad audience (D-10): active and ``all_clients`` or associated with ``tenant_id``.

    ``unscoped`` ("MJV sem cliente") skips the audience: every active squad."""
    if unscoped:
        return squad_active()
    associated = exists().where(
        SquadTenantModel.squad_id == SquadRow.id, SquadTenantModel.tenant_id == tenant_id
    )
    return and_(squad_active(), or_(SquadRow.all_clients.is_(True), associated))


def squad_associated_to(tenant_id: str, *, unscoped: bool = False) -> ColumnElement[bool]:
    """Active and with a ``squad_tenant`` row for ``tenant_id`` — the audience WITHOUT
    ``all_clients`` ("Geral"): what the triage suggests (TSA-01). ``unscoped`` as above."""
    if unscoped:
        return squad_active()
    associated = exists().where(
        SquadTenantModel.squad_id == SquadRow.id, SquadTenantModel.tenant_id == tenant_id
    )
    return and_(squad_active(), associated)


async def resolve_squad(session: AsyncSession, key: str) -> SquadRow | None:
    stmt = select(SquadRow).where(SquadRow.slug == key, squad_active())
    return (await session.execute(stmt)).scalar_one_or_none()


async def resolve_expert(session: AsyncSession, key: str, tenant_id: str) -> ExpertRow | None:
    stmt = (
        select(ExpertRow)
        .where(ExpertRow.slug == key, visible_to(ExpertRow, tenant_id))
        .order_by(tenant_first(ExpertRow))
        .limit(1)
    )
    return (await session.execute(stmt)).scalar_one_or_none()


async def load_methods(
    session: AsyncSession, expert_version_ids: Sequence[int], tenant_id: str
) -> dict[int, list[MethodRecord]]:
    """Published, visible methods of each expert version, in ``expert_method.ordinal`` order."""
    if not expert_version_ids:
        return {}
    stmt = (
        select(ExpertMethodRow, MethodRow, MethodVersionRow, MethodSettingsModel)
        .join(MethodRow, MethodRow.id == ExpertMethodRow.method_id)
        .join(MethodVersionRow, MethodVersionRow.id == MethodRow.published_version_id)
        .outerjoin(
            MethodSettingsModel, MethodSettingsModel.method_version_id == MethodVersionRow.id
        )
        .where(
            ExpertMethodRow.expert_version_id.in_(expert_version_ids),
            visible_to(MethodRow, tenant_id),
        )
        .order_by(ExpertMethodRow.expert_version_id, ExpertMethodRow.ordinal)
    )
    records: dict[int, list[MethodRecord]] = defaultdict(list)
    for edge, identity, version, settings in await session.execute(stmt):
        records[edge.expert_version_id].append(
            MethodRecord(
                identity=identity,
                version=version,
                settings=settings,
                purpose=edge.purpose,
                modes=tuple(edge.modes or ()),
            )
        )
    return records


async def load_expert_versions(
    session: AsyncSession, version_ids: Sequence[int]
) -> dict[int, tuple[ExpertVersionRow, ExpertSettingsModel | None]]:
    """``expert_version`` rows with their ``orch_expert_settings``, by version id."""
    if not version_ids:
        return {}
    stmt = (
        select(ExpertVersionRow, ExpertSettingsModel)
        .outerjoin(
            ExpertSettingsModel, ExpertSettingsModel.expert_version_id == ExpertVersionRow.id
        )
        .where(ExpertVersionRow.id.in_(version_ids))
    )
    return {v.id: (v, s) for v, s in await session.execute(stmt)}


async def seated_experts(
    session: AsyncSession, version_id: int, tenant_id: str
) -> list[tuple[SquadExpertRow, ExpertRow]]:
    """The seats of a squad version in ``squad_expert.ordinal`` order.

    Archived, invisible or never-published experts are left out.
    """
    stmt = (
        select(SquadExpertRow, ExpertRow)
        .join(ExpertRow, ExpertRow.id == SquadExpertRow.expert_id)
        .where(
            SquadExpertRow.squad_version_id == version_id,
            visible_to(ExpertRow, tenant_id),
            ExpertRow.published_version_id.is_not(None),
        )
        .order_by(SquadExpertRow.ordinal)
    )
    return [(seat, expert) for seat, expert in await session.execute(stmt)]


async def load_participants(
    session: AsyncSession,
    experts: Sequence[ExpertRow],
    tenant_id: str,
    defaults: CatalogDefaults,
) -> list[Participant]:
    """Domain participants for ``experts`` (their current published version)."""
    version_ids = [e.published_version_id for e in experts if e.published_version_id is not None]
    if not version_ids:
        return []
    versions = await load_expert_versions(session, version_ids)
    methods = await load_methods(session, version_ids, tenant_id)
    participants: list[Participant] = []
    for expert in experts:
        if expert.published_version_id not in versions:
            continue
        version, settings = versions[expert.published_version_id]
        participants.append(
            to_participant(
                key=expert.slug,
                version=version,
                settings=settings,
                methods=methods.get(version.id, ()),
                defaults=defaults,
            )
        )
    return participants


class SqlAlchemyWorkflowRepository:
    """``WorkflowRepository`` over ``squad`` / ``squad_version`` / ``squad_phase``."""

    def __init__(
        self, sessions: async_sessionmaker[AsyncSession], *, defaults: CatalogDefaults
    ) -> None:
        self._sessions = sessions
        self._defaults = defaults

    async def get_active(self, key: str, *, tenant_id: str) -> Workflow | None:
        async with self._sessions() as session:
            squad = await resolve_squad(session, key)
            if squad is None or squad.published_version_id is None:
                return None
            return await self._load(session, squad.published_version_id, tenant_id)

    async def get_by_id(self, workflow_id: int, *, tenant_id: str) -> Workflow | None:
        async with self._sessions() as session:
            return await self._load(session, workflow_id, tenant_id)

    async def list_versions(self, key: str, *, tenant_id: str) -> list[WorkflowVersionInfo]:
        async with self._sessions() as session:
            squad = await resolve_squad(session, key)
            if squad is None:
                return []
            stmt = (
                select(SquadVersionRow)
                .where(SquadVersionRow.squad_id == squad.id)
                .order_by(SquadVersionRow.version)
            )
            rows = (await session.execute(stmt)).scalars().all()
            return [version_info(squad, row) for row in rows]

    async def _load(
        self, session: AsyncSession, version_id: int, tenant_id: str
    ) -> Workflow | None:
        head = (
            await session.execute(
                select(SquadVersionRow, SquadRow)
                .join(SquadRow, SquadRow.id == SquadVersionRow.squad_id)
                .where(SquadVersionRow.id == version_id, squad_active())
            )
        ).one_or_none()
        if head is None:
            return None
        version, squad = head
        phases = (
            (
                await session.execute(
                    select(SquadPhaseRow)
                    .where(SquadPhaseRow.squad_version_id == version_id)
                    .order_by(SquadPhaseRow.ordinal)
                )
            )
            .scalars()
            .all()
        )
        settings = {
            row.phase_id: row
            for row in (
                await session.execute(
                    select(PhaseSettingsModel).where(
                        PhaseSettingsModel.squad_version_id == version_id
                    )
                )
            ).scalars()
        }
        experts_by_role, methods_by_expert = await self._seats(session, version_id, tenant_id)
        steps = tuple(
            to_step(
                phase=phase,
                settings=settings.get(phase.phase_id),
                experts_by_role=experts_by_role,
                methods_by_expert=methods_by_expert,
                defaults=self._defaults,
            )
            for phase in phases
        )
        try:
            return Workflow(
                id=version.id,
                key=squad.slug,
                version=version.version,
                name=version.name,
                steps=steps,
                is_active=squad.published_version_id == version.id,
                deliverable_layout=version.deliverable_layout,
            )
        except ValidationError:
            logger.warning(
                "workflow_not_executable",
                extra={"workflow_key": squad.slug, "squad_version_id": version.id},
            )
            return None

    async def _seats(
        self, session: AsyncSession, version_id: int, tenant_id: str
    ) -> tuple[dict[str, list[str]], dict[str, list[str]]]:
        """``role_id → expert keys`` and ``expert key → method keys`` for a squad version.

        Archived, invisible or never-published experts are left out of their role.
        """
        experts_by_role: dict[str, list[str]] = defaultdict(list)
        version_to_key: dict[int, str] = {}
        for seat, expert in await seated_experts(session, version_id, tenant_id):
            experts_by_role[seat.role_id].append(expert.slug)
            if expert.published_version_id is not None:
                version_to_key[expert.published_version_id] = expert.slug
        methods = await load_methods(session, list(version_to_key), tenant_id)
        methods_by_expert = {
            version_to_key[version_id]: [record.identity.slug for record in records]
            for version_id, records in methods.items()
        }
        return experts_by_role, methods_by_expert


class SqlAlchemyCatalogRepository:
    """``CatalogRepository`` over ``expert`` / ``expert_version`` / ``expert_method``."""

    def __init__(
        self, sessions: async_sessionmaker[AsyncSession], *, defaults: CatalogDefaults
    ) -> None:
        self._sessions = sessions
        self._defaults = defaults

    async def get_participant(self, key: str, *, tenant_id: str) -> Participant | None:
        async with self._sessions() as session:
            expert = await resolve_expert(session, key, tenant_id)
            if expert is None:
                return None
            found = await load_participants(session, [expert], tenant_id, self._defaults)
            return found[0] if found else None

    async def list_participants(self, *, tenant_id: str) -> list[Participant]:
        async with self._sessions() as session:
            stmt = (
                select(ExpertRow)
                .where(
                    visible_to(ExpertRow, tenant_id),
                    ExpertRow.published_version_id.is_not(None),
                )
                .order_by(ExpertRow.slug, tenant_first(ExpertRow))
            )
            winners: dict[str, ExpertRow] = {}
            for expert in (await session.execute(stmt)).scalars():
                winners.setdefault(expert.slug, expert)
            return await load_participants(
                session, list(winners.values()), tenant_id, self._defaults
            )


def version_info(squad: SquadRow, row: SquadVersionRow) -> WorkflowVersionInfo:
    return WorkflowVersionInfo(
        workflow_id=row.id,
        key=squad.slug,
        version=row.version,
        name=row.name,
        status=row.status,
        is_active=squad.published_version_id == row.id,
        created_at=row.created_at,
        published_at=row.published_at,
    )


__all__ = [
    "SqlAlchemyCatalogRepository",
    "SqlAlchemyWorkflowRepository",
    "load_expert_versions",
    "load_methods",
    "load_participants",
    "resolve_expert",
    "resolve_squad",
    "seated_experts",
    "squad_active",
    "squad_visible_to",
    "tenant_first",
    "version_info",
    "visible_to",
]

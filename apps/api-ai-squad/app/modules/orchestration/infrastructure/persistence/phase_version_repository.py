"""``PhaseVersionRepository`` over ``orch_phase_version`` (spec versao-da-fase-refeita, VER-01..03).

Behaviour mirrors ``tests/fakes/orchestration_store.py``. ``archive`` runs under the worker's
lease (the rewind, AD-19), so two archives of one phase never race; the UNIQUE constraint still
turns a duplicate into ``ConflictError``.
"""

from datetime import datetime
from typing import cast

from sqlalchemy import Table, func, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.phase_version import PhaseVersion
from app.shared.domain.ids import EntityId
from app.shared.infrastructure.db.unit_of_work import conflict_on_duplicate

from .own_models import PhaseVersionModel

VERSIONS = cast(Table, PhaseVersionModel.__table__)


class SqlAlchemyPhaseVersionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def archive(
        self,
        run_id: EntityId,
        phase_key: str,
        content: JsonObject,
        *,
        created_at: datetime,
        superseded_at: datetime,
    ) -> int:
        latest = select(func.max(VERSIONS.c.version)).where(
            VERSIONS.c.run_id == run_id, VERSIONS.c.phase_key == phase_key
        )
        version = ((await self._session.execute(latest)).scalar_one_or_none() or 0) + 1
        message = f"phase {phase_key} version {version} already archived in run {run_id}"
        async with conflict_on_duplicate(self._session, message):
            await self._session.execute(
                insert(VERSIONS).values(
                    run_id=run_id,
                    phase_key=phase_key,
                    version=version,
                    content=content,
                    created_at=created_at,
                    superseded_at=superseded_at,
                )
            )
        return version

    async def counts(self, run_id: EntityId) -> dict[str, int]:
        statement = (
            select(VERSIONS.c.phase_key, func.count())
            .where(VERSIONS.c.run_id == run_id)
            .group_by(VERSIONS.c.phase_key)
        )
        rows = (await self._session.execute(statement)).all()
        return {str(key): int(count) for key, count in rows}

    async def list_for_phase(self, run_id: EntityId, phase_key: str) -> list[PhaseVersion]:
        statement = (
            select(VERSIONS)
            .where(VERSIONS.c.run_id == run_id, VERSIONS.c.phase_key == phase_key)
            .order_by(VERSIONS.c.version.desc())
        )
        rows = (await self._session.execute(statement)).all()
        return [
            PhaseVersion(
                run_id=row.run_id,
                phase_key=row.phase_key,
                version=row.version,
                content=dict(row.content),
                created_at=row.created_at,
                superseded_at=row.superseded_at,
            )
            for row in rows
        ]

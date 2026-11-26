"""Catalog fixtures: a migrated copy of the real ``ai_crew`` schema plus a SQL seeder.

Rows are inserted the way the existing ``ai_crew`` writers do (identity, then version, then
the ``published_version_id`` pointer), so the INV-08/09/10 constraints and triggers apply.
"""

import json
from collections.abc import AsyncIterator, Iterator, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.orchestration.infrastructure.persistence.mappers_catalog import CatalogDefaults
from app.shared.infrastructure.db.engine import (
    DatabaseConfig,
    create_engine,
    create_session_factory,
)
from tests.integration.conftest import PostgresServer

APP_ROOT = Path(__file__).resolve().parents[3]
DEFAULTS = CatalogDefaults(max_delegations_per_step=5, max_tool_calls=3)
TENANT = "tenant-a"
OTHER_TENANT = "tenant-b"


@pytest.fixture
def migrated_database(postgres_server: PostgresServer, fresh_database: str) -> Iterator[str]:
    config = Config(str(APP_ROOT / "alembic.ini"))
    config.attributes["database_url"] = postgres_server.url(fresh_database)
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")
    yield postgres_server.url(fresh_database)


@dataclass
class Seeder:
    engine: AsyncEngine

    async def scalar(self, sql: str, **params: Any) -> Any:
        async with self.engine.begin() as conn:
            return (await conn.execute(text(sql), params)).scalar()

    async def execute(self, sql: str, **params: Any) -> None:
        async with self.engine.begin() as conn:
            await conn.execute(text(sql), params)

    # ── identities ───────────────────────────────────────────────────────────
    async def identity(
        self, table: str, slug: str, *, tenant: str | None = None, archived: bool = False
    ) -> int:
        return int(
            await self.scalar(
                f"INSERT INTO ai_crew.{table} (slug, tenant_id, archived_at) "  # noqa: S608
                "VALUES (:slug, :tenant, CASE WHEN :archived THEN now() END) RETURNING id",
                slug=slug,
                tenant=tenant,
                archived=archived,
            )
        )

    async def point(self, table: str, identity_id: int, version_id: int) -> None:
        await self.execute(
            f"UPDATE ai_crew.{table} SET published_version_id = :v WHERE id = :i",  # noqa: S608
            v=version_id,
            i=identity_id,
        )

    # ── experts and methods ──────────────────────────────────────────────────
    async def method(
        self,
        slug: str,
        *,
        tenant: str | None = None,
        name: str | None = None,
        description: str = "descricao",
        body: str = "corpo",
        archived: bool = False,
        published: bool = True,
    ) -> int:
        method_id = await self.identity("method", slug, tenant=tenant, archived=archived)
        version_id = int(
            await self.scalar(
                "INSERT INTO ai_crew.method_version (method_id, name, kind, description, body,"
                " version, status, content_hash, published_at) VALUES (:m, :n, 'technique',"
                " :d, :b, 1, :st, 'h', CASE WHEN :pub THEN now() END) RETURNING id",
                m=method_id,
                n=name or slug,
                d=description,
                b=body,
                st="published" if published else "draft",
                pub=published,
            )
        )
        if published:
            await self.point("method", method_id, version_id)
        return method_id

    async def method_version_id(self, method_id: int) -> int:
        return int(
            await self.scalar(
                "SELECT published_version_id FROM ai_crew.method WHERE id = :i", i=method_id
            )
        )

    async def expert(
        self,
        slug: str,
        *,
        methods: Sequence[int] = (),
        tenant: str | None = None,
        name: str | None = None,
        persona: str | None = "persona",
        model: str | None = None,
        uses_dossiers: bool = False,
        archived: bool = False,
        purposes: dict[int, str] | None = None,
    ) -> tuple[int, int]:
        """``(expert_id, published expert_version_id)``."""
        expert_id = await self.identity("expert", slug, tenant=tenant, archived=archived)
        version_id = int(
            await self.scalar(
                "INSERT INTO ai_crew.expert_version (expert_id, name, archetype, description,"
                " model, uses_methods, uses_dossiers, persona, version, status, content_hash,"
                " published_at) VALUES (:e, :n, 'expert', 'desc', :model, :um, :ud, :p, 1,"
                " 'published', 'h', now()) RETURNING id",
                e=expert_id,
                n=name or slug,
                model=model,
                um=bool(methods),
                ud=uses_dossiers,
                p=persona,
            )
        )
        for ordinal, method_id in enumerate(methods):
            await self.execute(
                "INSERT INTO ai_crew.expert_method (expert_version_id, method_id, purpose,"
                " ordinal) VALUES (:v, :m, :p, :o)",
                v=version_id,
                m=method_id,
                p=(purposes or {}).get(method_id),
                o=ordinal,
            )
        await self.point("expert", expert_id, version_id)
        return expert_id, version_id

    # ── squads ───────────────────────────────────────────────────────────────
    async def squad(
        self,
        slug: str,
        *,
        tenant: str | None = None,
        archived: bool = False,
        all_clients: bool = False,
    ) -> int:
        """A squad has no library (``v4_0004``): ``tenant`` becomes its audience row
        (``squad_tenant``), ``all_clients`` makes it "Geral" (D-10)."""
        squad_id = int(
            await self.scalar(
                "INSERT INTO ai_crew.squad (slug, archived_at, all_clients) "
                "VALUES (:slug, CASE WHEN :archived THEN now() END, :all) RETURNING id",
                slug=slug,
                archived=archived,
                all=all_clients,
            )
        )
        if tenant is not None:
            await self.associate(squad_id, tenant)
        return squad_id

    async def associate(self, squad_id: int, tenant: str) -> None:
        await self.execute(
            "INSERT INTO ai_crew.squad_tenant (squad_id, tenant_id) VALUES (:s, :t)",
            s=squad_id,
            t=tenant,
        )

    async def squad_version(
        self,
        squad_id: int,
        *,
        version: int = 1,
        published: bool = True,
        name: str = "Squad",
        description: str | None = None,
    ) -> int:
        version_id = int(
            await self.scalar(
                "INSERT INTO ai_crew.squad_version (squad_id, name, description, origin, version,"
                " status, content_hash, published_at) VALUES (:s, :n, :d, 'panel', :v, :st, 'h',"
                " CASE WHEN :pub THEN now() END) RETURNING id",
                s=squad_id,
                n=name,
                d=description,
                v=version,
                st="published" if published else "draft",
                pub=published,
            )
        )
        return version_id

    async def role(self, version_id: int, role_id: str, ordinal: int = 0) -> None:
        await self.execute(
            "INSERT INTO ai_crew.squad_role (squad_version_id, role_id, ordinal)"
            " VALUES (:v, :r, :o)",
            v=version_id,
            r=role_id,
            o=ordinal,
        )
        await self.sync_vault(version_id)

    async def seat(self, version_id: int, expert_id: int, role_id: str, ordinal: int = 0) -> None:
        await self.execute(
            "INSERT INTO ai_crew.squad_expert (squad_version_id, expert_id, role_id, ordinal)"
            " VALUES (:v, :e, :r, :o)",
            v=version_id,
            e=expert_id,
            r=role_id,
            o=ordinal,
        )
        await self.sync_vault(version_id)

    async def phase(
        self,
        version_id: int,
        phase_id: str,
        ordinal: int,
        *,
        participants: Sequence[str] = (),
        name: str | None = None,
        task: str | None = None,
        gate: str | None = None,
        budget: int | None = None,
        tasks: dict[str, str] | None = None,
        hitl: str = "nunca",
    ) -> None:
        await self.execute(
            "INSERT INTO ai_crew.squad_phase (squad_version_id, phase_id, name, participants,"
            " tasks, gate, hitl, ordinal, task, budget) VALUES (:v, :p, :n, :parts,"
            " CAST(:tasks AS jsonb), :g, :h, :o, :t, :b)",
            v=version_id,
            p=phase_id,
            n=name,
            parts=list(participants),
            tasks=json.dumps(tasks or {}),
            g=gate,
            h=hitl,
            o=ordinal,
            t=task,
            b=budget,
        )
        await self.sync_vault(version_id)

    async def sync_vault(self, version_id: int) -> None:
        """This seeder writes the v3 tables directly, as the admin did before ``v4_0012``; the
        engine reads the vault's shape. Rebuild it for the version with the backfill rules of
        ``v4_0012_acervo_aditivo`` (the admin writer does the same through ``domain/acervo``)."""
        for statement in (
            "DELETE FROM ai_crew.squad_phase_seat WHERE squad_version_id = :v",
            "DELETE FROM ai_crew.squad_seat WHERE squad_version_id = :v",
            "INSERT INTO ai_crew.squad_seat (squad_version_id, ordinal, expert_id, archetype,"
            " focus, dossier_id, legacy_role_id)"
            " SELECT r.squad_version_id, row_number() OVER (ORDER BY r.ordinal, r.role_id,"
            " e.ordinal NULLS FIRST) - 1, e.expert_id, NULLIF(r.archetype, ''),"
            " NULLIF(r.hint, ''), e.dossier_id, r.role_id FROM ai_crew.squad_role r"
            " LEFT JOIN ai_crew.squad_expert e ON e.squad_version_id = r.squad_version_id"
            " AND e.role_id = r.role_id WHERE r.squad_version_id = :v",
            "UPDATE ai_crew.squad_phase SET participants_all = 'all' = ANY(participants),"
            " includes_synthesizer = 'synthesizer' = ANY(participants) WHERE squad_version_id = :v",
            "INSERT INTO ai_crew.squad_phase_seat (squad_version_id, phase_id, seat_ordinal)"
            " SELECT DISTINCT p.squad_version_id, p.phase_id, s.ordinal FROM ai_crew.squad_phase p"
            " CROSS JOIN LATERAL unnest(p.participants) AS part(name)"
            " JOIN ai_crew.squad_seat s ON s.squad_version_id = p.squad_version_id"
            " LEFT JOIN ai_crew.expert x ON x.id = s.expert_id"
            " WHERE p.squad_version_id = :v AND part.name <> 'all'"
            " AND (part.name = s.legacy_role_id OR part.name = x.slug)",
        ):
            await self.execute(statement, v=version_id)


@pytest.fixture
async def engine(migrated_database: str) -> AsyncIterator[AsyncEngine]:
    engine = create_engine(DatabaseConfig(url=migrated_database, pool_size=2, max_overflow=0))
    try:
        yield engine
    finally:
        await engine.dispose()


@pytest.fixture
def sessions(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return create_session_factory(engine)


@pytest.fixture
def seeder(engine: AsyncEngine) -> Seeder:
    return Seeder(engine)

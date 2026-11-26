"""Races that only a real database shows (A6: CRUD-09).

Two units of work run concurrently: the second one blocks on the unique index until the
first commits, then fails with a domain error — never a 500.
"""

import asyncio

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.admin.application.ports.library import ResolvedReferences
from app.modules.admin.domain.canonical import content_hash
from app.modules.admin.domain.entities import (
    AgentBody,
    Archetype,
    EntityKind,
    InheritedValues,
    MethodBody,
    MethodKind,
)
from app.modules.admin.domain.errors import SlugTakenError
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.infrastructure.persistence.unit_of_work import (
    SqlAlchemyLibraryUnitOfWorkFactory,
)
from app.shared.domain.errors import ConcurrentModificationError
from tests.integration.admin.sql_seed import Sql

SHARED = LibraryScope.shared()


@pytest.fixture
def factory(sessions: async_sessionmaker[AsyncSession]) -> SqlAlchemyLibraryUnitOfWorkFactory:
    return SqlAlchemyLibraryUnitOfWorkFactory(sessions)


async def test_concurrent_creation_of_the_same_slug_is_slug_taken(
    factory: SqlAlchemyLibraryUnitOfWorkFactory,
) -> None:
    first_created = asyncio.Event()
    release_first = asyncio.Event()

    async def first() -> None:
        async with factory() as uow:
            await uow.identities.create(EntityKind.METHOD, "swot", SHARED, created_by="a")
            first_created.set()
            await release_first.wait()
            await uow.commit()

    async def second() -> None:
        await first_created.wait()
        async with factory() as uow:
            await uow.identities.create(EntityKind.METHOD, "swot", SHARED, created_by="b")
            await uow.commit()

    first_task = asyncio.create_task(first())
    second_task = asyncio.create_task(second())
    await first_created.wait()
    await asyncio.sleep(0.3)  # the second insert is now waiting on the unique index
    release_first.set()
    await first_task
    with pytest.raises(SlugTakenError):
        await second_task


async def test_concurrent_new_versions_collide_as_concurrent_modification(
    factory: SqlAlchemyLibraryUnitOfWorkFactory, sql: Sql
) -> None:
    identity, _ = await sql.method("swot")
    body = MethodBody(slug="swot", name="SWOT", kind=MethodKind.TECHNIQUE)
    first_inserted = asyncio.Event()
    release_first = asyncio.Event()

    async def publish(signal: asyncio.Event | None, wait: asyncio.Event | None) -> None:
        async with factory() as uow:
            await uow.versions.insert_published(
                EntityKind.METHOD,
                identity,
                body=body,
                refs=ResolvedReferences(),
                inherited=InheritedValues(),
                content_hash="h",
            )
            if signal is not None:
                signal.set()
            if wait is not None:
                await wait.wait()
            await uow.commit()

    first_task = asyncio.create_task(publish(first_inserted, release_first))
    await first_inserted.wait()
    second_task = asyncio.create_task(publish(None, None))
    await asyncio.sleep(0.3)
    release_first.set()
    await first_task
    with pytest.raises(ConcurrentModificationError):
        await second_task
    versions = await sql.rows(
        "SELECT version FROM ai_crew.method_version WHERE method_id = :m ORDER BY version",
        m=identity,
    )
    assert versions == [(1,), (2,)]


async def test_badge_columns_are_written_when_the_database_has_them(
    factory: SqlAlchemyLibraryUnitOfWorkFactory, sql: Sql
) -> None:
    await sql.execute(
        "ALTER TABLE ai_crew.expert_version ADD COLUMN avatar_url text,"
        " ADD COLUMN group_label text, ADD COLUMN traits text[] NOT NULL DEFAULT '{}'"
    )
    body = AgentBody(
        slug="ana",
        name="Ana",
        archetype=Archetype.EXPERT,
        avatar_url="a.png",
        group_label="G",
        traits=("t",),
    )
    async with factory() as uow:
        identity = await uow.identities.create(EntityKind.AGENT, "ana", SHARED, created_by="x")
        await uow.versions.insert_published(
            EntityKind.AGENT,
            identity,
            body=body,
            refs=ResolvedReferences(),
            inherited=InheritedValues(),
            content_hash=content_hash(body),
        )
        await uow.commit()

    assert await sql.rows("SELECT avatar_url, group_label, traits FROM ai_crew.expert_version") == [
        ("a.png", "G", ["t"])
    ]

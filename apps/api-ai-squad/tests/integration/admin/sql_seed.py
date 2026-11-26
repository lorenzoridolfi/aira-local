"""Raw SQL arrangement helpers for the admin integration tests.

Rows are written the way the existing ``ai_crew`` writers do (identity, version, then the
``published_version_id`` pointer), so INV-08/09/10 and the slug indexes apply. Deliberately
independent from the adapters under test.
"""

import json
from dataclasses import dataclass
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

_VERSION_FK = {
    "expert": "expert_id",
    "method": "method_id",
    "dossier": "dossier_id",
    "squad": "squad_id",
    "dossier_slice": "dossier_slice_id",
    "visual_artifact": "visual_artifact_id",
}


@dataclass
class Sql:
    """Raw SQL arrangement helpers."""

    engine: AsyncEngine

    async def scalar(self, sql: str, **params: Any) -> Any:
        async with self.engine.begin() as conn:
            return (await conn.execute(text(sql), params)).scalar()

    async def execute(self, sql: str, **params: Any) -> None:
        async with self.engine.begin() as conn:
            await conn.execute(text(sql), params)

    async def rows(self, sql: str, **params: Any) -> list[tuple[Any, ...]]:
        async with self.engine.begin() as conn:
            return [tuple(r) for r in (await conn.execute(text(sql), params)).all()]

    async def identity(
        self, table: str, slug: str, *, tenant: str | None = None, archived: bool = False
    ) -> int:
        if table == "squad":
            return await self.squad_identity(slug, tenant=tenant, archived=archived)
        return int(
            await self.scalar(
                f"INSERT INTO ai_crew.{table} (slug, tenant_id, archived_at, created_by)"  # noqa: S608
                " VALUES (:slug, :tenant, CASE WHEN :archived THEN now() END, 'seed')"
                " RETURNING id",
                slug=slug,
                tenant=tenant,
                archived=archived,
            )
        )

    async def squad_identity(
        self,
        slug: str,
        *,
        tenant: str | None = None,
        archived: bool = False,
        all_clients: bool = False,
    ) -> int:
        """A squad has no library (``v4_0004``): ``tenant`` becomes its audience row
        (``squad_tenant``), ``all_clients`` makes it "Geral" (D-10)."""
        identity_id = int(
            await self.scalar(
                "INSERT INTO ai_crew.squad (slug, archived_at, created_by, all_clients)"
                " VALUES (:slug, CASE WHEN :archived THEN now() END, 'seed', :all) RETURNING id",
                slug=slug,
                archived=archived,
                all=all_clients,
            )
        )
        if tenant is not None:
            await self.execute(
                "INSERT INTO ai_crew.squad_tenant (squad_id, tenant_id) VALUES (:s, :t)",
                s=identity_id,
                t=tenant,
            )
        return identity_id

    async def version(
        self,
        table: str,
        identity_id: int,
        *,
        version: int = 1,
        published: bool = True,
        point: bool = True,
        **columns: Any,
    ) -> int:
        """Insert ``<table>_version``; ``point`` moves the pointer when published."""
        fk = _VERSION_FK[table]
        values = {fk: identity_id, "version": version, "content_hash": "h", **columns}
        names = ", ".join([*values, "status", "published_at"])
        params = ", ".join(_param(k, v) for k, v in values.items())
        version_id = int(
            await self.scalar(
                f"INSERT INTO ai_crew.{table}_version ({names}) VALUES ({params},"  # noqa: S608
                " :__status, CASE WHEN :__pub THEN now() END) RETURNING id",
                **{k: _value(v) for k, v in values.items()},
                __status="published" if published else "draft",
                __pub=published,
            )
        )
        if published and point:
            await self.point(table, identity_id, version_id)
        return version_id

    async def point(self, table: str, identity_id: int, version_id: int) -> None:
        await self.execute(
            f"UPDATE ai_crew.{table} SET published_version_id = :v WHERE id = :i",  # noqa: S608
            v=version_id,
            i=identity_id,
        )

    async def insert(self, table: str, **columns: Any) -> None:
        names = ", ".join(columns)
        params = ", ".join(_param(k, v) for k, v in columns.items())
        await self.execute(
            f"INSERT INTO ai_crew.{table} ({names}) VALUES ({params})",  # noqa: S608
            **{k: _value(v) for k, v in columns.items()},
        )

    # ── shortcuts ────────────────────────────────────────────────────────────
    async def method(
        self, slug: str, *, tenant: str | None = None, archived: bool = False, **columns: Any
    ) -> tuple[int, int]:
        identity_id = await self.identity("method", slug, tenant=tenant, archived=archived)
        version_id = await self.version(
            "method", identity_id, **{"name": slug, "kind": "technique", **columns}
        )
        return identity_id, version_id

    async def expert(
        self, slug: str, *, tenant: str | None = None, archived: bool = False, **columns: Any
    ) -> tuple[int, int]:
        identity_id = await self.identity("expert", slug, tenant=tenant, archived=archived)
        version_id = await self.version(
            "expert", identity_id, **{"name": slug, "archetype": "expert", **columns}
        )
        return identity_id, version_id

    async def dossier(
        self, slug: str, *, tenant: str | None = None, archived: bool = False, **columns: Any
    ) -> tuple[int, int]:
        identity_id = await self.identity("dossier", slug, tenant=tenant, archived=archived)
        version_id = await self.version("dossier", identity_id, **{"name": slug, **columns})
        return identity_id, version_id

    async def dossier_slice(
        self, dossier_id: int, filename: str, *, ordinal: int = 0, body: str | None = "b"
    ) -> int:
        slice_id = int(
            await self.scalar(
                "INSERT INTO ai_crew.dossier_slice (dossier_id, filename) VALUES (:d, :f)"
                " RETURNING id",
                d=dossier_id,
                f=filename,
            )
        )
        await self.version("dossier_slice", slice_id, slice=filename, ordinal=ordinal, body=body)
        return slice_id

    async def visual_artifact(self, path: str, category: str) -> int:
        return int(
            await self.scalar(
                "INSERT INTO ai_crew.visual_artifact (path, category) VALUES (:p, :c) RETURNING id",
                p=path,
                c=category,
            )
        )

    async def squad(
        self,
        slug: str,
        *,
        tenant: str | None = None,
        archived: bool = False,
        all_clients: bool = False,
        **columns: Any,
    ) -> tuple[int, int]:
        identity_id = await self.squad_identity(
            slug, tenant=tenant, archived=archived, all_clients=all_clients
        )
        version_id = await self.version(
            "squad", identity_id, **{"name": slug, "origin": "panel", **columns}
        )
        return identity_id, version_id


def _param(name: str, value: Any) -> str:
    if isinstance(value, dict):
        return f"CAST(:{name} AS jsonb)"
    return f":{name}"


def _value(value: Any) -> Any:
    return json.dumps(value) if isinstance(value, dict) else value

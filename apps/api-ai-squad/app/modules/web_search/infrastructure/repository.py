"""PostgreSQL adapter for the restricted Squad role."""

import json
from uuid import UUID

import asyncpg

from app.modules.web_search.application.service import WebSearchRequest


class PostgresRepository:
    """Persist and read jobs using a dedicated connection pool."""

    def __init__(self, pool: asyncpg.Pool) -> None:
        self._pool = pool

    async def insert(self, request_id: UUID, tenant_id: str, user_id: str, body: str) -> None:
        """Commit the request before returning to the dispatcher."""
        async with self._pool.acquire() as connection, connection.transaction():
            await connection.execute(
                """
                INSERT INTO web_search.requests (id, tenant_id, user_id, idempotency_key, input)
                VALUES ($1, $2, $3, $4, $5::json)
                """,
                request_id,
                tenant_id,
                user_id,
                str(request_id),
                body,
            )

    async def get(self, request_id: UUID, tenant_id: str) -> WebSearchRequest | None:
        """Read only the row matching both identifier and tenant."""
        row = await self._pool.fetchrow(
            """
            SELECT id, status, questions_total, questions_done, quality_status, quality_issues,
                   created_at, finished_at, error, result
            FROM web_search.requests WHERE id = $1 AND tenant_id = $2
            """,
            request_id,
            tenant_id,
        )
        if row is None:
            return None
        return WebSearchRequest(
            request_id=row["id"],
            status=row["status"],
            questions_total=row["questions_total"],
            questions_done=row["questions_done"],
            quality_status=row["quality_status"],
            quality_issues=json.loads(row["quality_issues"]) if row["quality_issues"] else None,
            created_at=row["created_at"],
            finished_at=row["finished_at"],
            error=json.loads(row["error"]) if row["error"] else None,
            result=json.loads(row["result"]) if row["result"] else None,
        )

    async def mark_dispatch_failed(self, request_id: UUID, tenant_id: str) -> bool:
        """Mark only a still-queued request through its authorized procedure."""
        return bool(
            await self._pool.fetchval(
                "SELECT web_search.mark_dispatch_failed($1, $2)", tenant_id, request_id
            )
        )

"""Run lease port: at most one instance executes a run at a time (FONTE §11).

Every method is atomic on its own (it does not join an open unit of work). Changing the
status (claim, release of a running run, recovery) increments the run ``version``; renewing
only moves ``lease_expires_at``.
"""

from datetime import timedelta
from typing import Protocol

from app.shared.domain.ids import EntityId


class RunLeaseManager(Protocol):
    async def claim(self, *, owner: str, limit: int, ttl: timedelta) -> list[EntityId]:
        """Atomically move up to ``limit`` oldest ``QUEUED`` runs to ``RUNNING`` for ``owner``.

        FILA: a tenant has at most one run in progress (``RUNNING`` or ``WAITING_HUMAN``).
        Only the head of a tenant's queue (its oldest ``QUEUED`` run, by ``created_at`` then
        ``id``) of a tenant with nothing in progress is taken, so one claim takes at most one
        run per tenant. Losing a race for a tenant takes nothing (``[]``), never an error.
        """
        ...

    async def acquire(self, run_id: EntityId, *, owner: str, ttl: timedelta) -> bool:
        """Take the lease of one run.

        ``True`` when the run was ``QUEUED`` and could be claimed (head of its tenant's queue,
        tenant with nothing in progress; it becomes ``RUNNING``) or is already ``RUNNING``
        under ``owner`` (the lease is extended); ``False`` in any other case.
        """
        ...

    async def renew(self, run_id: EntityId, *, owner: str, ttl: timedelta) -> bool:
        """Extend the lease; ``False`` when ``owner`` no longer holds it."""
        ...

    async def release(self, run_id: EntityId, *, owner: str) -> None:
        """Give the lease up.

        A run still ``RUNNING`` under ``owner`` goes back to ``QUEUED`` so another instance can
        resume it; otherwise only lease columns still held by ``owner`` are cleared.
        """
        ...

    async def recover_expired(self) -> list[EntityId]:
        """Move ``RUNNING`` runs whose lease expired back to ``QUEUED``; return their ids."""
        ...

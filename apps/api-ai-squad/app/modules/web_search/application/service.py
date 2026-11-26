"""Coordinate persisted Web Search jobs and dispatch."""

import logging
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Protocol
from uuid import UUID, uuid4

from app.shared.application.principal import Principal
from app.shared.domain.errors import ForbiddenError, NotFoundError, ServiceUnavailableError

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class WebSearchRequest:
    """Persisted job state, with JSON values decoded by the repository."""

    request_id: UUID
    status: str
    questions_total: int | None
    questions_done: int
    quality_status: str | None
    quality_issues: dict[str, Any] | None
    created_at: datetime
    finished_at: datetime | None
    error: dict[str, Any] | None
    result: dict[str, Any] | None


class Repository(Protocol):
    """Access to Web Search requests with the restricted database role."""

    async def insert(self, request_id: UUID, tenant_id: str, user_id: str, body: str) -> None: ...

    async def get(self, request_id: UUID, tenant_id: str) -> WebSearchRequest | None: ...

    async def mark_dispatch_failed(self, request_id: UUID, tenant_id: str) -> bool: ...


class Dispatcher(Protocol):
    """Dispatch an already committed request."""

    async def send(self, request_id: UUID) -> None: ...


def _tenant(principal: Principal) -> str:
    """Return the effective tenant or reject an unscoped request."""
    if principal.unscoped:
        raise ForbiddenError("Web Search requires an effective tenant")
    try:
        UUID(principal.tenant_id)
    except ValueError as exc:
        raise ForbiddenError("Web Search requires a valid tenant") from exc
    return principal.tenant_id


class WebSearchService:
    """Submit and read tenant-scoped jobs independently of session orchestration."""

    def __init__(self, repository: Repository, dispatcher: Dispatcher) -> None:
        self._repository = repository
        self._dispatcher = dispatcher

    async def submit(self, principal: Principal, body: str) -> UUID:
        """Commit the original fixture before publishing its new identifier."""
        tenant_id = _tenant(principal)
        request_id = uuid4()
        await self._repository.insert(request_id, tenant_id, principal.sub, body)
        try:
            await self._dispatcher.send(request_id)
        except Exception as exc:
            logger.exception("web_search_dispatch_failed", extra={"request_id": str(request_id)})
            try:
                marked = await self._repository.mark_dispatch_failed(request_id, tenant_id)
                logger.info(
                    "web_search_dispatch_failure_recorded",
                    extra={"request_id": str(request_id), "marked": marked},
                )
            except Exception:
                logger.exception(
                    "web_search_dispatch_failure_not_recorded",
                    extra={"request_id": str(request_id)},
                )
            raise ServiceUnavailableError("Web Search dispatch failed") from exc
        return request_id

    async def get(self, principal: Principal, request_id: UUID) -> WebSearchRequest:
        """Read a job without revealing the existence of jobs in another tenant."""
        result = await self._repository.get(request_id, _tenant(principal))
        if result is None:
            raise NotFoundError("Web Search request not found")
        return result

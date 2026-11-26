"""``UnitOfWork`` over an ``AsyncSession``: one session per unit of work, never shared.

Each module subclasses :class:`SqlAlchemyUnitOfWork` and builds its repositories in
:meth:`_bind`, all on the same session. Leaving the ``async with`` block without
``commit()`` rolls back; after ``commit()`` the same unit of work can keep going in a new
transaction, like the in-memory fake.
"""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from types import TracebackType
from typing import Self

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.shared.domain.errors import ConflictError

UNIQUE_VIOLATION = "23505"


def is_unique_violation(exc: IntegrityError) -> bool:
    return getattr(exc.orig, "sqlstate", None) == UNIQUE_VIOLATION


@asynccontextmanager
async def conflict_on_duplicate(session: AsyncSession, message: str) -> AsyncIterator[None]:
    """Run an insert inside a SAVEPOINT and turn a unique violation into ``ConflictError``.

    The savepoint keeps the surrounding transaction usable after the failed insert, which is
    what callers of the port expect (the fake leaves the unit of work open as well).
    """
    try:
        async with session.begin_nested():
            yield
    except IntegrityError as exc:
        if is_unique_violation(exc):
            raise ConflictError(message) from None
        raise


class SqlAlchemyUnitOfWork:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory
        self._session: AsyncSession | None = None

    @property
    def session(self) -> AsyncSession:
        if self._session is None:
            raise RuntimeError("unit of work is not open")
        return self._session

    async def __aenter__(self) -> Self:
        if self._session is not None:
            raise RuntimeError("unit of work is already open")
        self._session = self._session_factory()
        self._bind(self._session)
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        session, self._session = self._session, None
        if session is None:
            return
        try:
            await session.rollback()
        finally:
            await session.close()

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()

    def _bind(self, session: AsyncSession) -> None:
        """Create the module repositories on ``session``."""


class SqlAlchemyUnitOfWorkFactory[U: SqlAlchemyUnitOfWork]:
    """Builds a fresh unit of work per transaction (``UnitOfWorkFactory`` port)."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        build: Callable[[async_sessionmaker[AsyncSession]], U],
    ) -> None:
        self._session_factory = session_factory
        self._build = build

    def __call__(self) -> U:
        return self._build(self._session_factory)

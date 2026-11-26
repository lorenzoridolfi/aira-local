"""Transaction boundary port.

Each module declares its own protocol extending ``UnitOfWork`` with the repositories it
needs as attributes. A unit of work is used once, as an async context manager: leaving the
block without ``commit()`` rolls back.
"""

from types import TracebackType
from typing import Protocol, Self


class UnitOfWork(Protocol):
    async def __aenter__(self) -> Self: ...

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None: ...

    async def commit(self) -> None: ...

    async def rollback(self) -> None: ...


class UnitOfWorkFactory[U: UnitOfWork](Protocol):
    def __call__(self) -> U: ...

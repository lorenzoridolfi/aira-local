"""``DossierUnitOfWork`` on SQLAlchemy: the three dossier repositories on one session.

Built on the shared :class:`SqlAlchemyUnitOfWork`, so leaving the ``async with`` block
without ``commit()`` rolls back, the session is always closed and never shared between
concurrent tasks — the same contract as the orchestration unit of work.
"""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.dossiers.infrastructure.persistence.repositories import (
    SqlAlchemyChunkRepository,
    SqlAlchemyDocumentRepository,
    SqlAlchemyDossierRepository,
)
from app.shared.infrastructure.db.unit_of_work import (
    SqlAlchemyUnitOfWork,
    SqlAlchemyUnitOfWorkFactory,
)


class SqlAlchemyDossierUnitOfWork(SqlAlchemyUnitOfWork):
    _dossiers: SqlAlchemyDossierRepository | None = None
    _documents: SqlAlchemyDocumentRepository | None = None
    _chunks: SqlAlchemyChunkRepository | None = None

    def _bind(self, session: AsyncSession) -> None:
        self._dossiers = SqlAlchemyDossierRepository(session)
        self._documents = SqlAlchemyDocumentRepository(session)
        self._chunks = SqlAlchemyChunkRepository(session)

    @property
    def dossiers(self) -> SqlAlchemyDossierRepository:
        return _required(self._dossiers)

    @property
    def documents(self) -> SqlAlchemyDocumentRepository:
        return _required(self._documents)

    @property
    def chunks(self) -> SqlAlchemyChunkRepository:
        return _required(self._chunks)


class SqlAlchemyDossierUnitOfWorkFactory(SqlAlchemyUnitOfWorkFactory[SqlAlchemyDossierUnitOfWork]):
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        super().__init__(session_factory, SqlAlchemyDossierUnitOfWork)


def _required[T](value: T | None) -> T:
    if value is None:
        raise RuntimeError("unit of work used outside its 'async with' block")
    return value

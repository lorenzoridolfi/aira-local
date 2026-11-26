"""``LibraryUnitOfWork`` on SQLAlchemy: every admin repository on one session.

Built on the shared :class:`SqlAlchemyUnitOfWork`: leaving the ``async with`` block without
``commit()`` rolls back, the session is closed and never shared between tasks. The optional
``ai_crew`` columns are detected once per factory (:class:`AiCrewFeatures`).
"""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.admin.infrastructure.persistence.common import AiCrewFeatures
from app.modules.admin.infrastructure.persistence.identities import SqlAlchemyIdentityRepository
from app.modules.admin.infrastructure.persistence.reader import SqlAlchemyLibraryReader
from app.modules.admin.infrastructure.persistence.references import SqlAlchemyReferenceResolver
from app.modules.admin.infrastructure.persistence.usage import SqlAlchemyUsageQuery
from app.modules.admin.infrastructure.persistence.workflow_versions import (
    SqlAlchemyWorkflowVersionRepository,
)
from app.modules.admin.infrastructure.persistence.writer import SqlAlchemyVersionWriter
from app.shared.infrastructure.db.unit_of_work import (
    SqlAlchemyUnitOfWork,
    SqlAlchemyUnitOfWorkFactory,
)


class SqlAlchemyLibraryUnitOfWork(SqlAlchemyUnitOfWork):
    _reader: SqlAlchemyLibraryReader | None = None
    _identities: SqlAlchemyIdentityRepository | None = None
    _references: SqlAlchemyReferenceResolver | None = None
    _versions: SqlAlchemyVersionWriter | None = None
    _usage: SqlAlchemyUsageQuery | None = None
    _workflows: SqlAlchemyWorkflowVersionRepository | None = None

    def __init__(
        self, session_factory: async_sessionmaker[AsyncSession], features: AiCrewFeatures
    ) -> None:
        super().__init__(session_factory)
        self._features = features

    def _bind(self, session: AsyncSession) -> None:
        self._reader = SqlAlchemyLibraryReader(session, self._features)
        self._identities = SqlAlchemyIdentityRepository(session)
        self._references = SqlAlchemyReferenceResolver(session)
        self._versions = SqlAlchemyVersionWriter(session, self._features)
        self._usage = SqlAlchemyUsageQuery(session)
        self._workflows = SqlAlchemyWorkflowVersionRepository(session)

    @property
    def reader(self) -> SqlAlchemyLibraryReader:
        return _required(self._reader)

    @property
    def identities(self) -> SqlAlchemyIdentityRepository:
        return _required(self._identities)

    @property
    def references(self) -> SqlAlchemyReferenceResolver:
        return _required(self._references)

    @property
    def versions(self) -> SqlAlchemyVersionWriter:
        return _required(self._versions)

    @property
    def usage(self) -> SqlAlchemyUsageQuery:
        return _required(self._usage)

    @property
    def workflows(self) -> SqlAlchemyWorkflowVersionRepository:
        return _required(self._workflows)


class SqlAlchemyLibraryUnitOfWorkFactory(SqlAlchemyUnitOfWorkFactory[SqlAlchemyLibraryUnitOfWork]):
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        features: AiCrewFeatures | None = None,
    ) -> None:
        shared = features or AiCrewFeatures()
        super().__init__(
            session_factory, lambda factory: SqlAlchemyLibraryUnitOfWork(factory, shared)
        )
        self.features = shared


def _required[T](value: T | None) -> T:
    if value is None:
        raise RuntimeError("unit of work used outside its 'async with' block")
    return value

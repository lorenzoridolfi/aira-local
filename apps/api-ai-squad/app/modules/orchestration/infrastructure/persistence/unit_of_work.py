"""``OrchestrationUnitOfWork`` on SQLAlchemy: the execution repositories, the session chat and
the new context of a session in course on one session."""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.shared.infrastructure.db.unit_of_work import (
    SqlAlchemyUnitOfWork,
    SqlAlchemyUnitOfWorkFactory,
)

from .chat_repository import SqlAlchemyChatRepository
from .context_repository import SqlAlchemyRunContextRepository
from .phase_version_repository import SqlAlchemyPhaseVersionRepository
from .repositories import (
    SqlAlchemyArtifactStore,
    SqlAlchemyHumanRequestRepository,
    SqlAlchemyRunRepository,
    SqlAlchemyRunStepRepository,
)


class SqlAlchemyOrchestrationUnitOfWork(SqlAlchemyUnitOfWork):
    _runs: SqlAlchemyRunRepository | None = None
    _steps: SqlAlchemyRunStepRepository | None = None
    _artifacts: SqlAlchemyArtifactStore | None = None
    _human_requests: SqlAlchemyHumanRequestRepository | None = None
    _chats: SqlAlchemyChatRepository | None = None
    _contexts: SqlAlchemyRunContextRepository | None = None
    _phase_versions: SqlAlchemyPhaseVersionRepository | None = None

    def _bind(self, session: AsyncSession) -> None:
        self._runs = SqlAlchemyRunRepository(session)
        self._steps = SqlAlchemyRunStepRepository(session)
        self._artifacts = SqlAlchemyArtifactStore(session)
        self._human_requests = SqlAlchemyHumanRequestRepository(session)
        self._chats = SqlAlchemyChatRepository(session)
        self._contexts = SqlAlchemyRunContextRepository(session)
        self._phase_versions = SqlAlchemyPhaseVersionRepository(session)

    @property
    def runs(self) -> SqlAlchemyRunRepository:
        return _bound(self._runs)

    @property
    def steps(self) -> SqlAlchemyRunStepRepository:
        return _bound(self._steps)

    @property
    def artifacts(self) -> SqlAlchemyArtifactStore:
        return _bound(self._artifacts)

    @property
    def human_requests(self) -> SqlAlchemyHumanRequestRepository:
        return _bound(self._human_requests)

    @property
    def chats(self) -> SqlAlchemyChatRepository:
        return _bound(self._chats)

    @property
    def contexts(self) -> SqlAlchemyRunContextRepository:
        return _bound(self._contexts)

    @property
    def phase_versions(self) -> SqlAlchemyPhaseVersionRepository:
        return _bound(self._phase_versions)


def _bound[T](repository: T | None) -> T:
    if repository is None:
        raise RuntimeError("unit of work is not open")
    return repository


def orchestration_uow_factory(
    session_factory: async_sessionmaker[AsyncSession],
) -> SqlAlchemyUnitOfWorkFactory[SqlAlchemyOrchestrationUnitOfWork]:
    return SqlAlchemyUnitOfWorkFactory(session_factory, SqlAlchemyOrchestrationUnitOfWork)

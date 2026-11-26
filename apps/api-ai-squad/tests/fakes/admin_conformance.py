"""Static proof that the admin fakes satisfy their ports (checked by mypy)."""

from app.modules.admin.application.ports.audience import SquadAudienceRepository
from app.modules.admin.application.ports.integrations import (
    CatalogChangeListener,
    DossierSliceSync,
    ExecutableWorkflowView,
    SchemaChecker,
)
from app.modules.admin.application.ports.library import LibraryUnitOfWork
from app.shared.application.unit_of_work import UnitOfWorkFactory
from tests.fakes.admin_audience import InMemorySquadAudienceRepository
from tests.fakes.admin_library import LibraryStore
from tests.fakes.admin_ports import (
    InMemoryExecutableWorkflowView,
    RecordingCatalogChangeListener,
    RecordingDossierSliceSync,
    SimpleSchemaChecker,
)

_store = LibraryStore()
_uow: LibraryUnitOfWork = _store.uow()
_factory: UnitOfWorkFactory[LibraryUnitOfWork] = _store.uow
_listener: CatalogChangeListener = RecordingCatalogChangeListener()
_sync: DossierSliceSync = RecordingDossierSliceSync()
_view: ExecutableWorkflowView = InMemoryExecutableWorkflowView()
_checker: SchemaChecker = SimpleSchemaChecker()
_audience: SquadAudienceRepository = InMemorySquadAudienceRepository()

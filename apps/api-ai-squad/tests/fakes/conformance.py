"""Static proof that every fake satisfies its port: mypy checks these typed bindings.

``build_fake_ports`` is also handy for tests that need the whole set wired together.
"""

from dataclasses import dataclass

from app.modules.orchestration.application.ports.outbound.catalog import (
    CatalogCacheInvalidator,
    CatalogRepository,
    WorkflowRepository,
)
from app.modules.orchestration.application.ports.outbound.chat import ChatRepository
from app.modules.orchestration.application.ports.outbound.dossiers import (
    DossierCatalog,
    DossierRetriever,
)
from app.modules.orchestration.application.ports.outbound.lease import RunLeaseManager
from app.modules.orchestration.application.ports.outbound.llm import LlmGateway, LlmRateLimiter
from app.modules.orchestration.application.ports.outbound.messaging import (
    IdempotencyStore,
    RunEventPublisher,
    RunEventReader,
    WorkNotifier,
)
from app.modules.orchestration.application.ports.outbound.prompts import PromptRepository
from app.modules.orchestration.application.ports.outbound.repositories import (
    ArtifactStore,
    HumanRequestRepository,
    RunRepository,
    RunStepRepository,
)
from app.modules.orchestration.application.ports.outbound.schema import SchemaValidator
from app.modules.orchestration.application.ports.outbound.session_catalog import (
    SessionCatalog,
    SessionMaterial,
)
from app.modules.orchestration.application.ports.outbound.squad_audience import (
    SquadAudienceGate,
)
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock, IdGenerator

from .catalog import (
    InMemoryCatalogRepository,
    InMemorySquadAudienceGate,
    InMemoryWorkflowRepository,
)
from .catalog_cache import RecordingCatalogCacheInvalidator
from .clock import FakeClock, SequentialIdGenerator
from .dossier_ports import InMemoryDossierIndex
from .lease import InMemoryLeaseManager
from .llm import FakeLlmGateway, LocalLlmRateLimiter
from .messaging import InMemoryIdempotencyStore, InMemoryRunEventStream, InMemoryWorkNotifier
from .orchestration_store import (
    InMemoryArtifactStore,
    InMemoryChatRepository,
    InMemoryHumanRequestRepository,
    InMemoryRunRepository,
    InMemoryRunStepRepository,
    InMemoryUnitOfWork,
    InMemoryUnitOfWorkFactory,
    _Tx,
)
from .schema_prompts import InMemoryPromptRepository, SimpleSchemaValidator
from .session_catalog import InMemorySessionCatalog, InMemorySessionMaterial


@dataclass
class FakePorts:
    clock: FakeClock
    ids: SequentialIdGenerator
    uow_factory: InMemoryUnitOfWorkFactory
    lease: InMemoryLeaseManager
    workflows: InMemoryWorkflowRepository
    audience: InMemorySquadAudienceGate
    catalog: InMemoryCatalogRepository
    llm: FakeLlmGateway
    rate_limiter: LocalLlmRateLimiter
    notifier: InMemoryWorkNotifier
    events: InMemoryRunEventStream
    idempotency: InMemoryIdempotencyStore
    dossiers: InMemoryDossierIndex
    schema_validator: SimpleSchemaValidator
    prompts: InMemoryPromptRepository


def build_fake_ports() -> FakePorts:
    clock = FakeClock()
    uow_factory = InMemoryUnitOfWorkFactory()
    workflows = InMemoryWorkflowRepository()
    catalog = InMemoryCatalogRepository()
    return FakePorts(
        clock=clock,
        ids=SequentialIdGenerator(),
        uow_factory=uow_factory,
        lease=InMemoryLeaseManager(uow_factory.state, clock),
        workflows=workflows,
        audience=InMemorySquadAudienceGate(workflows),
        catalog=catalog,
        llm=FakeLlmGateway(),
        rate_limiter=LocalLlmRateLimiter(),
        notifier=InMemoryWorkNotifier(),
        events=InMemoryRunEventStream(),
        idempotency=InMemoryIdempotencyStore(),
        dossiers=InMemoryDossierIndex(),
        schema_validator=SimpleSchemaValidator(),
        prompts=InMemoryPromptRepository(),
    )


def check_conformance(ports: FakePorts) -> int:
    """Bind each fake to its port type. Returns how many bindings were made."""
    tx = _Tx(ports.uow_factory.state)
    clock: Clock = ports.clock
    ids: IdGenerator = ports.ids
    uow_factory: UnitOfWorkFactory[InMemoryUnitOfWork] = ports.uow_factory
    uow: OrchestrationUnitOfWork = ports.uow_factory()
    runs: RunRepository = InMemoryRunRepository(tx)
    steps: RunStepRepository = InMemoryRunStepRepository(tx)
    artifacts: ArtifactStore = InMemoryArtifactStore(tx)
    humans: HumanRequestRepository = InMemoryHumanRequestRepository(tx)
    chats: ChatRepository = InMemoryChatRepository(tx)
    lease: RunLeaseManager = ports.lease
    workflows: WorkflowRepository = ports.workflows
    audience: SquadAudienceGate = ports.audience
    catalog: CatalogRepository = ports.catalog
    llm: LlmGateway = ports.llm
    limiter: LlmRateLimiter = ports.rate_limiter
    notifier: WorkNotifier = ports.notifier
    publisher: RunEventPublisher = ports.events
    reader: RunEventReader = ports.events
    idempotency: IdempotencyStore = ports.idempotency
    retriever: DossierRetriever = ports.dossiers
    dossier_catalog: DossierCatalog = ports.dossiers
    validator: SchemaValidator = ports.schema_validator
    prompts: PromptRepository = ports.prompts
    bound = (
        clock, ids, uow_factory, uow, runs, steps, artifacts, humans, chats, lease, workflows,
        catalog, llm, limiter, notifier, publisher, reader, idempotency, retriever,
        dossier_catalog, validator, prompts, audience,
    )  # fmt: skip
    return len(bound)


def bind_catalog_cache_invalidator() -> int:
    """Bind the recording invalidator to ``CatalogCacheInvalidator`` (checked by mypy)."""
    invalidator: CatalogCacheInvalidator = RecordingCatalogCacheInvalidator()
    return 1 if invalidator is not None else 0


def bind_session_ports() -> int:
    """Bind the session catalog and material fakes to their ports (checked by mypy)."""
    catalog: SessionCatalog = InMemorySessionCatalog()
    material: SessionMaterial = InMemorySessionMaterial()
    return len((catalog, material))

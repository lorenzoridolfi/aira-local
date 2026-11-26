"""Adapters between the admin ports and the other modules (``app.bootstrap.admin_bridge``)."""

from app.bootstrap.admin_bridge import (
    CatalogCacheListener,
    DossierSliceBridge,
    ExecutableWorkflowBridge,
)
from app.modules.admin.application.ports.library import SliceChange
from app.modules.admin.domain.entities import DossierSlice, EntityKind
from app.modules.admin.domain.scope import LibraryScope
from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.use_cases.curated_documents import (
    AddCuratedDocuments,
    ForgetCuratedDocuments,
    GetIngestionStatus,
)
from app.modules.orchestration.domain.catalog import Method, Participant
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.workflow import MethodRef, Workflow, WorkflowStep
from tests.fakes.catalog import InMemoryCatalogRepository, InMemoryWorkflowRepository
from tests.fakes.clock import FakeClock, SequentialIdGenerator
from tests.fakes.dossiers_providers import RecordingIngestionScheduler
from tests.fakes.dossiers_store import InMemoryDossierStore

SHARED = LibraryScope.shared()
ACME = LibraryScope.of_customer("acme")
SCHEMA: JsonObject = {"type": "object", "properties": {"text": {"type": "string"}}}


class RecordingInvalidator:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []

    async def invalidate_workflow(self, key: str) -> None:
        self.calls.append(("workflow", key))

    async def invalidate_participant(self, key: str) -> None:
        self.calls.append(("participant", key))


async def test_listener_maps_squads_to_workflows_and_the_rest_to_participants() -> None:
    invalidator = RecordingInvalidator()
    listener = CatalogCacheListener(invalidator)
    await listener.changed(EntityKind.SQUAD, "comite", SHARED)
    await listener.changed(EntityKind.METHOD, "swot", SHARED)
    assert invalidator.calls == [("workflow", "comite"), ("participant", "swot")]


async def test_listener_without_cache_is_a_noop() -> None:
    await CatalogCacheListener(None).changed(EntityKind.AGENT, "x", SHARED)


def _participant(key: str, *methods: str) -> Participant:
    return Participant(
        id=1,
        key=key,
        version=1,
        name=key.title(),
        description="",
        system_prompt="prompt",
        max_tool_calls=2,
        methods=tuple(
            Method(
                id=i,
                key=m,
                name=m.upper(),
                description="",
                instructions="",
                output_schema=SCHEMA,
                uses_dossier=False,
            )
            for i, m in enumerate(methods)
        ),
    )


def _workflow() -> Workflow:
    return Workflow(
        id=418,
        key="comite",
        version=3,
        name="Comitê",
        steps=(
            WorkflowStep(
                ordinal=0,
                key="analise",
                goal="Analisar",
                allowed_methods=frozenset(
                    {MethodRef("analista", "swot"), MethodRef("sumido", "x")}
                ),
                completion_criteria="ok",
                max_delegations=2,
                name="Análise",
            ),
            WorkflowStep(
                ordinal=1,
                key="fecho",
                goal="Fechar",
                allowed_methods=frozenset(),
                completion_criteria="",
                max_delegations=0,
            ),
        ),
        is_active=True,
    )


async def test_executable_view_projects_steps_and_methods_without_the_model() -> None:
    workflows = InMemoryWorkflowRepository()
    workflows.add(_workflow())
    catalog = InMemoryCatalogRepository()
    catalog.add(_participant("analista", "swot"))
    bridge = ExecutableWorkflowBridge(workflows=workflows, catalog=catalog)
    view = await bridge.get(418, SHARED)
    assert view is not None
    assert (view.workflow_id, view.key, view.version, view.name) == (418, "comite", 3, "Comitê")
    first, second = view.steps
    assert (first.key, first.name, first.max_delegations) == ("analise", "Análise", 2)
    # A pair whose participant is gone from the catalog is not offered (as in the engine).
    assert [(m.participant_key, m.method_key, m.method_name) for m in first.methods] == [
        ("analista", "swot", "SWOT")
    ]
    assert first.methods[0].output_schema == SCHEMA
    assert (second.name, second.methods) == ("fecho", ())


async def test_executable_view_of_a_missing_version_is_none() -> None:
    bridge = ExecutableWorkflowBridge(
        workflows=InMemoryWorkflowRepository(), catalog=InMemoryCatalogRepository()
    )
    assert await bridge.get(1, ACME) is None


def _slice_bridge(
    store: InMemoryDossierStore,
) -> tuple[DossierSliceBridge, RecordingIngestionScheduler]:
    scheduler = RecordingIngestionScheduler()
    add = AddCuratedDocuments(
        uow_factory=store.uow,
        ids=SequentialIdGenerator(),
        clock=FakeClock(),
        scheduler=scheduler,
        settings=DossierSettings(max_bytes=1000),
    )
    bridge = DossierSliceBridge(
        add=add, forget=ForgetCuratedDocuments(store.uow), status=GetIngestionStatus(store.uow)
    )
    return bridge, scheduler


def _change(filename: str, body: str | None) -> SliceChange:
    return SliceChange(
        slice_id=1,
        version=1,
        slice=DossierSlice(filename=filename, slice="s", ordinal=0, body=body),
    )


async def test_changed_slices_become_documents_even_in_a_shared_dossier() -> None:
    store = InMemoryDossierStore()
    dossier = store.seed_dossier("Mercado", tenant_id=None)
    bridge, scheduler = _slice_bridge(store)
    await bridge.slices_changed(
        dossier.id, SHARED, [_change("a.md", "## A\n\ntexto"), _change("vazio.md", None)]
    )
    documents = list(store.state.documents.values())
    assert [(d.title, d.content_type.value) for d in documents] == [("a.md", "text/markdown")]
    assert scheduler.scheduled == [documents[0].id]
    assert await bridge.ingestion_status(dossier.id) == "INGESTING"
    # Same content again: deduplicated by checksum, nothing new scheduled.
    await bridge.slices_changed(dossier.id, SHARED, [_change("a.md", "## A\n\ntexto")])
    assert len(store.state.documents) == 1
    assert len(scheduler.scheduled) == 1


async def test_ingestion_status_of_a_missing_dossier_is_none() -> None:
    bridge, _ = _slice_bridge(InMemoryDossierStore())
    assert await bridge.ingestion_status(99) is None


async def test_slices_that_left_the_dossier_are_forgotten_with_every_version() -> None:
    store = InMemoryDossierStore()
    dossier = store.seed_dossier("Mercado", tenant_id=None)
    bridge, _ = _slice_bridge(store)
    await bridge.slices_changed(
        dossier.id,
        SHARED,
        [_change("a.md", "v1"), _change("a.md", "v2"), _change("b.md", "fica")],
    )
    await bridge.slices_removed(dossier.id, ["a.md"])
    assert [d.title for d in store.state.documents.values()] == ["b.md"]
    await bridge.slices_removed(dossier.id, ["nada.md"])  # nothing to forget: no error

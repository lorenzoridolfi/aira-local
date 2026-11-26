"""Client corpus (spec ``api-ai-squad-v4-rag-do-cliente``): domain rules and use cases over
the in-memory store. Isolation between tenants (RAG-07) is checked in every path."""

from dataclasses import replace
from uuid import UUID, uuid4

import pytest

from app.modules.dossiers.application.facade import KnowledgeFacade
from app.modules.dossiers.application.hybrid_search import HybridSearch, SearchHit
from app.modules.dossiers.application.ports.providers import StorageError
from app.modules.dossiers.application.use_cases.ingest_document import IngestDocument
from app.modules.dossiers.application.use_cases.knowledge import (
    DeleteKnowledgeDocument,
    GetKnowledgeDocument,
    IndexDeliverable,
    ListKnowledgeDocuments,
    ResolveAttachments,
    SearchKnowledge,
    SessionDeliverableKnowledge,
    SessionIndexState,
    SessionPassages,
)
from app.modules.dossiers.domain.chunk import Chunk
from app.modules.dossiers.domain.document import (
    ContentType,
    Document,
    DocumentKind,
    DocumentStatus,
)
from app.modules.dossiers.domain.dossier import IngestionStatus
from app.modules.dossiers.domain.knowledge import (
    AttachmentKeys,
    AttachmentType,
    KnowledgeScope,
    attachment_storage_key,
    safe_filename,
)
from app.shared.application.principal import Principal
from app.shared.domain.errors import (
    NotFoundError,
    UnsupportedMediaTypeError,
    ValidationError,
)
from tests.fakes.dossiers_providers import (
    FakeDocumentSummarizer,
    FakeTextExtractor,
    InMemoryObjectStorage,
    hash_embedding,
)
from tests.unit.dossiers.conftest import Env

RUN = UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a80")


# ── domain ──────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("filename", "media_type", "expected"),
    [
        ("Relatório.PDF", None, AttachmentType.PDF),
        ("notas.md", "application/octet-stream", AttachmentType.MARKDOWN),
        ("ata.docx", None, AttachmentType.DOCX),
        ("leia", "text/plain; charset=utf-8", AttachmentType.PLAIN),
    ],
)
def test_attachment_type_by_extension_then_media_type(
    filename: str, media_type: str | None, expected: AttachmentType
) -> None:
    assert AttachmentType.detect(filename, media_type) is expected


def test_attachment_type_refuses_anything_else() -> None:
    with pytest.raises(UnsupportedMediaTypeError):
        AttachmentType.detect("planilha.xlsx", "application/vnd.ms-excel")


def test_storage_key_puts_the_tenant_first_and_cleans_the_name() -> None:
    document_id = uuid4()
    key = attachment_storage_key("t1", document_id, "../../Relatório Final (v2).pdf")
    assert key == f"tenants/t1/squad/attachments/{document_id}/Relatorio-Final-v2-.pdf"
    assert safe_filename("...") == "arquivo"
    with pytest.raises(ValidationError):
        attachment_storage_key("t1/../t2", document_id, "a.pdf")


def test_scope_refuses_an_empty_tenant() -> None:
    with pytest.raises(ValidationError):
        KnowledgeScope.of("  ")


def _doc(**overrides: object) -> Document:
    base: dict[str, object] = {
        "id": uuid4(),
        "dossier_id": None,
        "title": "a.pdf",
        "content_type": ContentType.PLAIN,
        "checksum": "c",
        "size_bytes": 1,
        "content": "x",
        "status": DocumentStatus.PENDING,
        "error": None,
        "created_at": None,
        "tenant_id": "t1",
        "kind": DocumentKind.ATTACHMENT,
    }
    base.update(overrides)
    return Document(**base)  # type: ignore[arg-type]


def test_document_owner_rules() -> None:
    _doc()  # attachment of a tenant
    _doc(kind=DocumentKind.DOSSIER, dossier_id=3, tenant_id=None)  # shared dossier
    with pytest.raises(ValidationError):
        _doc(tenant_id=None)  # an attachment without its tenant
    with pytest.raises(ValidationError):
        _doc(dossier_id=3)  # an attachment inside a dossier
    with pytest.raises(ValidationError):
        _doc(kind=DocumentKind.DOSSIER, dossier_id=None)


# ── use cases ───────────────────────────────────────────────────────────────


@pytest.fixture
def storage() -> InMemoryObjectStorage:
    return InMemoryObjectStorage()


async def _seed_attachment(
    env: Env, tenant: str, content: str, *, title: str = "anexo.md"
) -> Document:
    document = _doc(
        id=env.ids.new_id(),
        tenant_id=tenant,
        title=title,
        content=content,
        created_at=env.clock.now(),
        storage_key=f"tenants/{tenant}/squad/attachments/x/{title}",
        source_name=title,
        status=DocumentStatus.READY,
    )
    env.store.state.documents[document.id] = document
    env.store.seed_chunks(
        Chunk(
            id=uuid4(),
            dossier_id=None,
            document_id=document.id,
            ordinal=0,
            section_path=(),
            content=content,
            token_count=5,
            embedding=hash_embedding(content, env.embeddings.dimensions),
            embedding_model=env.embeddings.model,
            tenant_id=tenant,
        )
    )
    return document


async def test_list_get_delete_answer_only_the_callers_tenant(
    env: Env, alice: Principal, bob: Principal, storage: InMemoryObjectStorage
) -> None:
    mine = await _seed_attachment(env, "t1", "prazo do contrato")
    await _seed_attachment(env, "t2", "segredo do outro cliente")
    get = GetKnowledgeDocument(uow_factory=env.store.uow, storage=storage, settings=env.settings)
    delete = DeleteKnowledgeDocument(uow_factory=env.store.uow, storage=storage)

    listed = await ListKnowledgeDocuments(env.store.uow).execute(alice, kind=None)
    assert [d.id for d in listed] == [mine.id]
    view = await get.execute(mine.id, alice)
    assert view.download_url is not None and "ttl=300" in view.download_url
    with pytest.raises(NotFoundError):
        await get.execute(mine.id, bob)
    with pytest.raises(NotFoundError):
        await delete.execute(mine.id, bob)

    await delete.execute(mine.id, alice)
    assert mine.id not in env.store.state.documents
    assert all(c.document_id != mine.id for c in env.store.state.chunks.values())
    prefix = "tenants/t1/squad/attachments/x"
    assert storage.deleted == [
        mine.storage_key,
        f"{prefix}/extracted.md",
        f"{prefix}/summary.md",
    ]


class _FailingDelete(InMemoryObjectStorage):
    """Refuses to delete ``refused``; deletes the rest."""

    def __init__(self, refused: str) -> None:
        super().__init__()
        self.refused = refused

    async def delete(self, key: str) -> None:
        self.deleted.append(key)
        if key == self.refused:
            raise StorageError("object storage delete failed")
        self.objects.pop(key, None)


async def test_delete_removes_the_three_objects_even_when_one_fails(
    env: Env, alice: Principal
) -> None:
    """ANX-32: best effort, an error in one key never stops the others (nor the delete)."""
    mine = await _seed_attachment(env, "t1", "prazo do contrato")
    keys = AttachmentKeys.from_original(mine.storage_key or "")
    storage = _FailingDelete(refused=keys.original)
    for key in (keys.original, keys.extracted, keys.summary):
        await storage.put_text(key, "x")

    await DeleteKnowledgeDocument(uow_factory=env.store.uow, storage=storage).execute(
        mine.id, alice
    )

    assert storage.deleted == [keys.original, keys.extracted, keys.summary]
    assert set(storage.objects) == {keys.original}
    assert mine.id not in env.store.state.documents


async def test_listing_dossier_documents_is_refused(env: Env, alice: Principal) -> None:
    with pytest.raises(ValidationError):
        await ListKnowledgeDocuments(env.store.uow).execute(alice, kind=DocumentKind.DOSSIER)


def _search(env: Env) -> HybridSearch:
    return HybridSearch(
        uow_factory=env.store.uow,
        embeddings=env.embeddings,
        reranker=env.reranker,
        settings=env.settings,
    )


def _session_knowledge(env: Env, search: HybridSearch | None = None) -> SessionDeliverableKnowledge:
    return SessionDeliverableKnowledge(
        uow_factory=env.store.uow,
        search=search or _search(env),
        scheduler=env.scheduler,
        settings=env.settings,
    )


def _facade(env: Env) -> KnowledgeFacade:
    return KnowledgeFacade(
        uow_factory=env.store.uow,
        search=_search(env),
        index_deliverable=IndexDeliverable(
            uow_factory=env.store.uow,
            ids=env.ids,
            clock=env.clock,
            scheduler=env.scheduler,
            settings=env.settings,
        ),
        resolve_attachments=ResolveAttachments(env.store.uow),
        session_knowledge=_session_knowledge(env),
    )


async def test_search_never_crosses_tenants(env: Env, alice: Principal, bob: Principal) -> None:
    first = await _seed_attachment(env, "t1", "prazo de entrega do contrato", title="t1.md")
    theirs = await _seed_attachment(env, "t2", "prazo de entrega do contrato", title="t2.md")
    use_case = SearchKnowledge(
        uow_factory=env.store.uow,
        search=_search(env),
        session_knowledge=_session_knowledge(env),
        settings=env.settings,
    )

    found = await use_case.attachments(
        "prazo de entrega", alice, attachment_ids=[first.id], top_k=5
    )
    assert [p.title for p in found] == ["t1.md"]
    assert found[0].kind == "attachment"
    with pytest.raises(NotFoundError):  # bob's id, asked by alice: 404, never its passages
        await use_case.attachments("prazo", alice, attachment_ids=[first.id, theirs.id], top_k=5)
    with pytest.raises(NotFoundError):
        await use_case.attachments("prazo", bob, attachment_ids=[first.id], top_k=5)


async def test_engine_search_reads_own_dossiers_and_only_the_squads_shared_ones(
    env: Env,
) -> None:
    own = env.store.seed_dossier("Própria", tenant_id="t1")
    used = env.store.seed_dossier("Setor", tenant_id=None)
    unused = env.store.seed_dossier("Outro setor", tenant_id=None)
    foreign = env.store.seed_dossier("Do vizinho", tenant_id="t2")
    for dossier in (own, used, unused, foreign):
        env.seed_chunks(dossier.id, [f"juros do credito {dossier.key}"])

    found = await _facade(env).search_spaced(
        "juros do credito",
        tenant_id="t1",
        session_attachment_ids=[],
        shared_dossier_slugs=[used.key],
        top_k=10,
    )
    contents = {p.content for p in found.dossiers}
    assert contents == {f"juros do credito {own.key}", f"juros do credito {used.key}"}
    assert found.attachments == []


async def test_index_deliverable_is_idempotent_by_run(env: Env) -> None:
    facade = _facade(env)
    created = await facade.index_deliverable(
        tenant_id="t1", run_id=RUN, title="Entregável · X", content="# X\n\n## Fase\n\ntexto"
    )
    again = await facade.index_deliverable(
        tenant_id="t1", run_id=RUN, title="Entregável · X", content="# X\n\n## Fase\n\ntexto"
    )
    empty = await facade.index_deliverable(
        tenant_id="t1", run_id=uuid4(), title="vazio", content="   "
    )

    assert (created, again, empty) == (True, False, False)
    (document,) = env.store.state.documents.values()
    assert document.kind is DocumentKind.DELIVERABLE and document.run_id == RUN
    assert document.tenant_id == "t1" and document.dossier_id is None
    assert env.scheduler.scheduled == [document.id]


async def test_check_attachments_accepts_only_the_tenants(env: Env) -> None:
    mine = await _seed_attachment(env, "t1", "a")
    theirs = await _seed_attachment(env, "t2", "b")
    facade = _facade(env)

    assert await facade.check_attachments([mine.id, mine.id], tenant_id="t1") == (mine.id,)
    with pytest.raises(NotFoundError):
        await facade.check_attachments([mine.id, theirs.id], tenant_id="t1")
    with pytest.raises(ValidationError):
        await facade.check_attachments([uuid4() for _ in range(21)], tenant_id="t1")


async def test_ingesting_an_attachment_copies_the_tenant_and_touches_no_dossier(
    env: Env,
) -> None:
    document = _doc(
        id=env.ids.new_id(),
        content="# Contrato\n\nPrazo de 90 dias.",
        created_at=env.clock.now(),
        storage_key="tenants/t1/squad/attachments/x/contrato.md",
    )
    env.store.state.documents[document.id] = document
    ingest = IngestDocument(
        uow_factory=env.store.uow,
        embeddings=env.embeddings,
        ids=env.ids,
        settings=env.settings,
        storage=None,
        extractor=FakeTextExtractor(),
        summarizer=FakeDocumentSummarizer(),
    )

    await ingest.execute(document.id)

    stored = env.store.state.documents[document.id]
    assert stored.status is DocumentStatus.READY
    chunks = [c for c in env.store.state.chunks.values() if c.document_id == document.id]
    assert chunks and all(c.tenant_id == "t1" and c.dossier_id is None for c in chunks)


async def test_curated_dossier_documents_carry_the_dossier_tenant(env: Env) -> None:
    from app.modules.dossiers.application.use_cases.curated_documents import (  # noqa: PLC0415
        AddCuratedDocuments,
        CuratedDocument,
    )

    own = env.store.seed_dossier("Própria", tenant_id="t1", status=IngestionStatus.READY)
    shared = env.store.seed_dossier("Setor", tenant_id=None)
    add = AddCuratedDocuments(
        uow_factory=env.store.uow,
        ids=env.ids,
        clock=env.clock,
        scheduler=env.scheduler,
        settings=env.settings,
    )
    await add.execute(own.id, [CuratedDocument("a.md", "conteúdo a")])
    await add.execute(shared.id, [CuratedDocument("b.md", "conteúdo b")])

    tenants = {d.title: d.tenant_id for d in env.store.state.documents.values()}
    assert tenants == {"a.md": "t1", "b.md": None}


# ── chat of a session over its own deliverable (CHR-01, CHR-05, CHR-07) ──────


class _SpySearch(HybridSearch):
    """The real search, recording every scope it was asked to read."""

    calls: list[tuple[str, KnowledgeScope, int]]

    def __init__(self, env: Env) -> None:
        super().__init__(
            uow_factory=env.store.uow,
            embeddings=env.embeddings,
            reranker=env.reranker,
            settings=env.settings,
        )
        self.calls = []

    async def search_scope(
        self, query: str, *, scope: KnowledgeScope, top_k: int
    ) -> list[SearchHit]:
        self.calls.append((query, scope, top_k))
        return await super().search_scope(query, scope=scope, top_k=top_k)


async def _seed_deliverable(
    env: Env,
    tenant: str,
    content: str,
    *,
    run_id: UUID = RUN,
    status: DocumentStatus = DocumentStatus.READY,
    title: str = "Entregável · X",
) -> Document:
    document = _doc(
        id=env.ids.new_id(),
        tenant_id=tenant,
        kind=DocumentKind.DELIVERABLE,
        run_id=run_id,
        title=title,
        content=content,
        created_at=env.clock.now(),
        status=status,
        error="EmbeddingError" if status is DocumentStatus.FAILED else None,
    )
    env.store.state.documents[document.id] = document
    env.store.seed_chunks(
        Chunk(
            id=uuid4(),
            dossier_id=None,
            document_id=document.id,
            ordinal=0,
            section_path=("Fase 1",),
            content=content,
            token_count=5,
            embedding=hash_embedding(content, env.embeddings.dimensions),
            embedding_model=env.embeddings.model,
            tenant_id=tenant,
        )
    )
    return document


async def test_session_passages_without_a_deliverable_is_missing(env: Env) -> None:
    spy = _SpySearch(env)
    await _seed_deliverable(env, "t2", "prazo de entrega")  # same run, another tenant

    result = await _session_knowledge(env, spy).passages("prazo", tenant_id="t1", run_id=RUN)

    assert result == SessionPassages(state=SessionIndexState.MISSING)
    assert spy.calls == []


@pytest.mark.parametrize(
    ("status", "expected"),
    [
        (DocumentStatus.PENDING, SessionIndexState.PENDING),
        (DocumentStatus.FAILED, SessionIndexState.FAILED),
    ],
)
async def test_session_passages_not_ready_answers_the_state_without_searching(
    env: Env, status: DocumentStatus, expected: SessionIndexState
) -> None:
    spy = _SpySearch(env)
    await _seed_deliverable(env, "t1", "prazo de entrega", status=status)

    result = await _session_knowledge(env, spy).passages("prazo", tenant_id="t1", run_id=RUN)

    assert result == SessionPassages(state=expected)
    assert spy.calls == []


async def test_session_passages_ready_reads_only_this_sessions_deliverable(env: Env) -> None:
    spy = _SpySearch(env)
    mine = await _seed_deliverable(env, "t1", "prazo de entrega do contrato", title="minha")
    await _seed_deliverable(
        env, "t1", "prazo de entrega do contrato", run_id=uuid4(), title="outra sessão"
    )
    await _seed_attachment(env, "t1", "prazo de entrega do contrato", title="anexo.md")

    result = await _session_knowledge(env, spy).passages(
        "prazo de entrega", tenant_id="t1", run_id=RUN
    )

    assert result.state is SessionIndexState.READY
    assert [(p.document_id, p.title, p.kind) for p in result.passages] == [
        (str(mine.id), "minha", "deliverable")
    ]
    assert result.passages[0].section_path == ("Fase 1",)
    ((query, scope, top_k),) = spy.calls
    assert query == "prazo de entrega"
    assert scope == KnowledgeScope.of("t1", only_documents=(mine.id,))
    assert top_k == env.settings.knowledge_top_k


async def test_session_passages_with_an_empty_query_is_a_validation_error(env: Env) -> None:
    await _seed_deliverable(env, "t1", "prazo de entrega")
    with pytest.raises(ValidationError):
        await _session_knowledge(env).passages("   ", tenant_id="t1", run_id=RUN)


async def test_reindex_requeues_a_failed_deliverable_and_schedules_it(env: Env) -> None:
    document = await _seed_deliverable(env, "t1", "texto", status=DocumentStatus.FAILED)
    commits = env.store.commits

    assert await _session_knowledge(env).reindex(tenant_id="t1", run_id=RUN) is True

    stored = env.store.state.documents[document.id]
    assert stored.status is DocumentStatus.PENDING and stored.error is None
    assert env.store.commits == commits + 1
    assert env.scheduler.scheduled == [document.id]


@pytest.mark.parametrize("status", [DocumentStatus.READY, DocumentStatus.PENDING, None])
async def test_reindex_in_any_other_state_does_nothing(
    env: Env, status: DocumentStatus | None
) -> None:
    if status is not None:
        await _seed_deliverable(env, "t1", "texto", status=status)
    await _seed_deliverable(env, "t2", "texto", status=DocumentStatus.FAILED)  # not t1's
    before = {k: replace(v) for k, v in env.store.state.documents.items()}
    commits = env.store.commits

    assert await _session_knowledge(env).reindex(tenant_id="t1", run_id=RUN) is False

    assert env.store.state.documents == before
    assert env.store.commits == commits
    assert env.scheduler.scheduled == []

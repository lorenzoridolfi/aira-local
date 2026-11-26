from dataclasses import fields
from uuid import UUID, uuid4

import pytest

from app.modules.dossiers.application.facade import (
    DossierOverview,
    DossierPassage,
    DossierRetrieverFacade,
    KnowledgeFacade,
)
from app.modules.dossiers.application.hybrid_search import HybridSearch
from app.modules.dossiers.application.use_cases.knowledge import (
    IndexDeliverable,
    KnowledgePassage,
    ResolveAttachments,
    SessionDeliverableKnowledge,
    SessionIndexState,
    SessionPassages,
)
from app.modules.dossiers.domain.chunk import Chunk
from app.modules.dossiers.domain.document import (
    AttachmentSummaryView,
    ContentType,
    Document,
    DocumentKind,
    DocumentStatus,
    SummaryStatus,
    compute_checksum,
)
from app.modules.dossiers.domain.dossier import IngestionStatus
from app.modules.orchestration.application.ports.outbound.dossiers import (
    DossierSummary,
    RetrievedChunk,
)
from app.shared.domain.errors import NotFoundError, ValidationError
from tests.fakes.dossiers_providers import hash_embedding
from tests.unit.dossiers.conftest import Env


def _facade(env: Env) -> DossierRetrieverFacade:
    hybrid = HybridSearch(
        uow_factory=env.store.uow,
        embeddings=env.embeddings,
        reranker=env.reranker,
        settings=env.settings,
    )
    return DossierRetrieverFacade(
        uow_factory=env.store.uow, search=hybrid, embeddings=env.embeddings
    )


async def test_retrieve_returns_passages_with_citation_fields(env: Env) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    (chunk,) = env.seed_chunks(dossier.id, ["crédito rural"])
    passages = await _facade(env).retrieve(
        "crédito", dossier_ids=[dossier.id], tenant_id="t1", top_k=3
    )
    assert len(passages) == 1
    p = passages[0]
    assert p.chunk_id == str(chunk.id)
    assert p.document_id == str(chunk.document_id)
    assert p.dossier_id == dossier.id
    assert p.section_path == ("S",)
    assert p.content == "crédito rural"
    assert p.score > 0


async def test_retrieve_requires_dossier_ids(env: Env) -> None:
    with pytest.raises(ValidationError):
        await _facade(env).retrieve("x", dossier_ids=[], tenant_id="t1", top_k=3)


async def test_retrieve_skips_dossiers_invisible_to_the_tenant(env: Env) -> None:
    mine = env.store.seed_dossier("A", tenant_id="t1")
    other = env.store.seed_dossier("B", tenant_id="t2")
    env.seed_chunks(mine.id, ["crédito meu"])
    env.seed_chunks(other.id, ["crédito alheio"])
    passages = await _facade(env).retrieve(
        "crédito", dossier_ids=[mine.id, other.id], tenant_id="t1", top_k=10
    )
    assert {p.dossier_id for p in passages} == {mine.id}
    assert (
        await _facade(env).retrieve("crédito", dossier_ids=[other.id], tenant_id="t1", top_k=10)
        == []
    )


async def test_load_all_returns_every_chunk_in_document_order(env: Env) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    env.seed_chunks(dossier.id, ["primeiro", "segundo", "terceiro"])
    passages = await _facade(env).load_all(dossier_ids=[dossier.id], tenant_id="t1")
    assert [p.content for p in passages] == ["primeiro", "segundo", "terceiro"]


async def test_summaries_report_readiness_bytes_and_tokens(env: Env) -> None:
    ready = env.store.seed_dossier("Pronto", tenant_id=None, total_bytes=50)
    busy = env.store.seed_dossier("Ocupado", tenant_id="t1", status=IngestionStatus.INGESTING)
    hidden = env.store.seed_dossier("Alheio", tenant_id="t2")
    env.store.seed_chunks(
        env.chunk(ready.id, "a", token_count=7), env.chunk(ready.id, "b", token_count=5)
    )
    summaries = await _facade(env).get_summaries(
        [ready.id, busy.id, hidden.id, 999], tenant_id="t1"
    )
    by_id = {s.id: s for s in summaries}
    assert set(by_id) == {ready.id, busy.id}
    assert by_id[ready.id].ready
    assert by_id[ready.id].name == "Pronto"
    assert by_id[ready.id].total_bytes == 50
    assert by_id[ready.id].total_tokens == 12
    assert not by_id[busy.id].ready
    assert by_id[busy.id].total_tokens == 0


async def test_facade_shapes_match_the_orchestration_port_types() -> None:
    """The bootstrap converts field by field; keep both dataclasses in lockstep."""
    assert [f.name for f in fields(DossierPassage)] == [f.name for f in fields(RetrievedChunk)]
    assert [f.name for f in fields(DossierOverview)] == [f.name for f in fields(DossierSummary)]


RUN = UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a80")
_EMPTY = SessionPassages(state=SessionIndexState.MISSING)


class _StubSessionKnowledge(SessionDeliverableKnowledge):
    """Records the calls and answers fixed results (the use case has its own tests)."""

    def __init__(self, answer: SessionPassages) -> None:  # no super(): no dependency is used
        self.answer = answer
        self.calls: list[tuple[object, ...]] = []

    async def passages(self, query: str, *, tenant_id: str, run_id: UUID) -> SessionPassages:
        self.calls.append(("passages", query, tenant_id, run_id))
        return self.answer

    async def reindex(self, *, tenant_id: str, run_id: UUID) -> bool:
        self.calls.append(("reindex", tenant_id, run_id))
        return True


def _knowledge_facade(env: Env, session: SessionDeliverableKnowledge) -> KnowledgeFacade:
    hybrid = HybridSearch(
        uow_factory=env.store.uow,
        embeddings=env.embeddings,
        reranker=env.reranker,
        settings=env.settings,
    )
    return KnowledgeFacade(
        uow_factory=env.store.uow,
        search=hybrid,
        index_deliverable=IndexDeliverable(
            uow_factory=env.store.uow,
            ids=env.ids,
            clock=env.clock,
            scheduler=env.scheduler,
            settings=env.settings,
        ),
        resolve_attachments=ResolveAttachments(env.store.uow),
        session_knowledge=session,
    )


async def test_knowledge_facade_delegates_the_session_chat(env: Env) -> None:
    passage = KnowledgePassage(
        chunk_id="c",
        document_id="d",
        title="Entregável · X",
        kind="deliverable",
        section_path=("Fase 1",),
        content="texto",
        score=0.9,
    )
    answer = SessionPassages(state=SessionIndexState.READY, passages=(passage,))
    stub = _StubSessionKnowledge(answer)
    facade = _knowledge_facade(env, stub)

    got = await facade.session_passages("prazo?", tenant_id="t1", run_id=RUN)
    retried = await facade.reindex_session(tenant_id="t1", run_id=RUN)

    assert got is answer and retried is True
    assert stub.calls == [("passages", "prazo?", "t1", RUN), ("reindex", "t1", RUN)]


# ── separated spaces (spec home-anexos-resumo-no-desafio, D-10/D-11) ─────────────────────


def _seed_corpus(
    env: Env,
    tenant: str,
    content: str,
    *,
    title: str,
    kind: DocumentKind = DocumentKind.ATTACHMENT,
    summary: str | None = None,
) -> Document:
    document = Document(
        id=env.ids.new_id(),
        dossier_id=None,
        title=title,
        content_type=ContentType.PLAIN,
        checksum=compute_checksum(content),
        size_bytes=len(content.encode()),
        content=content,
        status=DocumentStatus.READY,
        error=None,
        created_at=env.clock.now(),
        tenant_id=tenant,
        kind=kind,
        run_id=env.ids.new_id() if kind is DocumentKind.DELIVERABLE else None,
        summary=summary,
        summary_status=SummaryStatus.READY if summary is not None else None,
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


async def test_spaced_search_keeps_attachments_and_dossiers_apart(env: Env) -> None:
    """ANX-44..48: the session's attachments in one space, the squad's dossiers in another;
    no deliverable and no attachment of another session in either."""
    mine = _seed_corpus(env, "t1", "termo XPTO do anexo", title="meu.pdf")
    _seed_corpus(env, "t1", "termo XPTO de outra sessão", title="outro.pdf")
    _seed_corpus(env, "t1", "termo XPTO do entregável", title="E", kind=DocumentKind.DELIVERABLE)
    foreign = _seed_corpus(env, "t2", "termo XPTO do vizinho", title="vizinho.pdf")
    own = env.store.seed_dossier("Própria", tenant_id="t1")
    env.seed_chunks(own.id, ["termo XPTO do dossiê"])

    got = await _knowledge_facade(env, _StubSessionKnowledge(_EMPTY)).search_spaced(
        "termo XPTO",
        tenant_id="t1",
        session_attachment_ids=[mine.id, foreign.id],
        shared_dossier_slugs=[],
        top_k=10,
    )

    assert [p.title for p in got.attachments] == ["meu.pdf"]
    assert [p.content for p in got.dossiers] == ["termo XPTO do dossiê"]
    assert {p.kind for p in got.dossiers} == {"dossier"}


async def test_spaced_search_without_attachments_does_not_query_them(env: Env) -> None:
    """ANX-47: no attachment, no attachment query; the dossiers still answer."""
    _seed_corpus(env, "t1", "margem do produto", title="anexo.pdf")
    own = env.store.seed_dossier("Própria", tenant_id="t1")
    env.seed_chunks(own.id, ["margem do produto no dossiê"])

    got = await _knowledge_facade(env, _StubSessionKnowledge(_EMPTY)).search_spaced(
        "margem do produto",
        tenant_id="t1",
        session_attachment_ids=[],
        shared_dossier_slugs=[],
        top_k=5,
    )

    assert got.attachments == []
    assert [p.content for p in got.dossiers] == ["margem do produto no dossiê"]
    assert len(env.embeddings.calls) == 1  # only the dossier search embedded the query


async def test_spaced_search_without_dossiers_does_not_query_them(env: Env) -> None:
    mine = _seed_corpus(env, "t1", "margem do produto", title="anexo.pdf")

    got = await _knowledge_facade(env, _StubSessionKnowledge(_EMPTY)).search_spaced(
        "margem do produto",
        tenant_id="t1",
        session_attachment_ids=[mine.id],
        shared_dossier_slugs=[],
        top_k=5,
    )

    assert [p.title for p in got.attachments] == ["anexo.pdf"]
    assert got.dossiers == []
    assert len(env.embeddings.calls) == 1


async def test_attachment_summaries_keep_the_order_of_the_ids(env: Env) -> None:
    first = _seed_corpus(env, "t1", "a", title="a.pdf", summary="resumo de a")
    second = _seed_corpus(env, "t1", "b", title="b.pdf")
    facade = _knowledge_facade(env, _StubSessionKnowledge(_EMPTY))

    got = await facade.attachment_summaries([second.id, first.id], tenant_id="t1")

    assert got == [
        AttachmentSummaryView(second.id, "b.pdf", DocumentStatus.READY, None),
        AttachmentSummaryView(first.id, "a.pdf", DocumentStatus.READY, "resumo de a"),
    ]
    assert await facade.attachment_summaries([], tenant_id="t1") == []


@pytest.mark.parametrize("kind", [DocumentKind.ATTACHMENT, DocumentKind.DELIVERABLE])
async def test_attachment_summaries_refuse_anything_but_the_tenants_attachments(
    env: Env, kind: DocumentKind
) -> None:
    mine = _seed_corpus(env, "t1", "a", title="a.pdf")
    other = _seed_corpus(
        env, "t2" if kind is DocumentKind.ATTACHMENT else "t1", "b", title="b", kind=kind
    )

    with pytest.raises(NotFoundError):
        await _knowledge_facade(env, _StubSessionKnowledge(_EMPTY)).attachment_summaries(
            [mine.id, other.id], tenant_id="t1"
        )

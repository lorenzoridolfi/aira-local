"""The composition root converts the client corpus facade types into the orchestration
``KnowledgeBase`` port (CHR-01, CHR-07, ANX-44, ANX-53)."""

from collections.abc import Sequence
from typing import cast
from uuid import UUID, uuid4

import pytest

from app.bootstrap.knowledge_bridge import KnowledgePortsBridge
from app.modules.dossiers.application.facade import KnowledgeFacade
from app.modules.dossiers.application.facade import SpacedPassages as CorpusSpacedPassages
from app.modules.dossiers.application.use_cases.knowledge import (
    KnowledgePassage as CorpusPassage,
)
from app.modules.dossiers.application.use_cases.knowledge import (
    SessionIndexState,
)
from app.modules.dossiers.application.use_cases.knowledge import (
    SessionPassages as CorpusSessionPassages,
)
from app.modules.dossiers.domain.document import AttachmentSummaryView, DocumentStatus
from app.modules.orchestration.application.ports.outbound.knowledge import (
    READY,
    KnowledgeBase,
    KnowledgePassage,
    SessionPassages,
    SpacedPassages,
)
from app.modules.orchestration.domain.challenge_context import AttachmentSummary
from app.shared.domain.errors import NotFoundError

PASSAGE = CorpusPassage(
    chunk_id="c1",
    document_id="d1",
    title="Entregável · Squad",
    kind="deliverable",
    section_path=("Squad", "Fase 1"),
    content="texto",
    score=0.8,
)


DOSSIER_PASSAGE = CorpusPassage(
    chunk_id="c2",
    document_id="d2",
    title="Setor",
    kind="dossier",
    section_path=(),
    content="juros",
    score=0.5,
)
FIRST = UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a81")
SECOND = UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a82")


def _port_passage(passage: CorpusPassage) -> KnowledgePassage:
    return KnowledgePassage(
        chunk_id=passage.chunk_id,
        document_id=passage.document_id,
        title=passage.title,
        kind=passage.kind,
        section_path=passage.section_path,
        content=passage.content,
        score=passage.score,
    )


class FakeFacade:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str, UUID]] = []
        self.spaced: list[dict[str, object]] = []
        self.summaries: list[tuple[tuple[UUID, ...], str]] = []
        self.owned: set[UUID] = {FIRST, SECOND}

    async def search_spaced(
        self,
        query: str,
        *,
        tenant_id: str,
        session_attachment_ids: Sequence[UUID],
        shared_dossier_slugs: Sequence[str],
        top_k: int,
    ) -> CorpusSpacedPassages:
        self.spaced.append(
            {
                "query": query,
                "tenant_id": tenant_id,
                "attachments": tuple(session_attachment_ids),
                "shared": tuple(shared_dossier_slugs),
                "top_k": top_k,
            }
        )
        return CorpusSpacedPassages(attachments=[PASSAGE], dossiers=[DOSSIER_PASSAGE])

    async def attachment_summaries(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> list[AttachmentSummaryView]:
        self.summaries.append((tuple(document_ids), tenant_id))
        if any(i not in self.owned for i in document_ids):
            raise NotFoundError("document not found")
        return [
            AttachmentSummaryView(
                id=i,
                title=f"{i}.pdf",
                status=DocumentStatus.READY if i == FIRST else DocumentStatus.PENDING,
                summary="resumo" if i == FIRST else None,
            )
            for i in document_ids
        ]

    async def session_passages(
        self, query: str, *, tenant_id: str, run_id: UUID
    ) -> CorpusSessionPassages:
        self.calls.append((f"passages:{query}", tenant_id, run_id))
        return CorpusSessionPassages(state=SessionIndexState.READY, passages=(PASSAGE,))

    async def reindex_session(self, *, tenant_id: str, run_id: UUID) -> bool:
        self.calls.append(("reindex", tenant_id, run_id))
        return True


def _bridge(facade: FakeFacade) -> KnowledgeBase:
    return KnowledgePortsBridge(cast(KnowledgeFacade, facade))


async def test_session_passages_converts_state_and_passages_field_by_field() -> None:
    facade = FakeFacade()
    run_id = uuid4()

    found = await _bridge(facade).session_passages("pergunta", tenant_id="t1", run_id=run_id)

    assert found == SessionPassages(
        state=READY,
        passages=(
            KnowledgePassage(
                chunk_id="c1",
                document_id="d1",
                title="Entregável · Squad",
                kind="deliverable",
                section_path=("Squad", "Fase 1"),
                content="texto",
                score=0.8,
            ),
        ),
    )
    assert type(found.state) is str
    assert facade.calls == [("passages:pergunta", "t1", run_id)]


async def test_reindex_session_passes_tenant_and_run_through() -> None:
    facade = FakeFacade()
    run_id = uuid4()

    assert await _bridge(facade).reindex_session(tenant_id="t1", run_id=run_id) is True
    assert facade.calls == [("reindex", "t1", run_id)]


async def test_search_passes_both_spaces_through_and_converts_each_one() -> None:
    facade = FakeFacade()

    found = await _bridge(facade).search(
        "juros",
        tenant_id="t1",
        session_attachment_ids=[FIRST, SECOND],
        shared_dossier_slugs=["setor"],
        top_k=4,
    )

    assert found == SpacedPassages(
        attachments=[_port_passage(PASSAGE)], dossiers=[_port_passage(DOSSIER_PASSAGE)]
    )
    assert facade.spaced == [
        {
            "query": "juros",
            "tenant_id": "t1",
            "attachments": (FIRST, SECOND),
            "shared": ("setor",),
            "top_k": 4,
        }
    ]


async def test_attachment_summaries_keep_the_order_and_turn_the_status_into_a_string() -> None:
    facade = FakeFacade()

    found = await _bridge(facade).attachment_summaries([SECOND, FIRST], tenant_id="t1")

    assert found == (
        AttachmentSummary(id=SECOND, title=f"{SECOND}.pdf", status="PENDING", summary=None),
        AttachmentSummary(id=FIRST, title=f"{FIRST}.pdf", status="READY", summary="resumo"),
    )
    assert all(type(s.status) is str for s in found)
    assert facade.summaries == [((SECOND, FIRST), "t1")]


async def test_attachment_summaries_of_another_tenant_are_not_found() -> None:
    facade = FakeFacade()
    facade.owned = {FIRST}

    with pytest.raises(NotFoundError):
        await _bridge(facade).attachment_summaries([FIRST, SECOND], tenant_id="t1")

"""Adapts the client corpus facade of ``dossiers`` to the orchestration ``KnowledgeBase`` port
(spec ``api-ai-squad-v4-rag-do-cliente``).

The modules are independent (import-linter): the facade returns its own ``KnowledgePassage``,
``SpacedPassages`` and ``AttachmentSummaryView`` and only the composition root, which sees
both modules, converts them field by field (the document status becomes its plain string).
The ``NotFoundError`` of an attachment outside the tenant is the shared one, so it reaches
the orchestration as is (404).
"""

from collections.abc import Sequence
from uuid import UUID

from app.modules.dossiers.application.facade import KnowledgeFacade
from app.modules.dossiers.application.use_cases.knowledge import (
    KnowledgePassage as CorpusPassage,
)
from app.modules.dossiers.domain.document import AttachmentSummaryView
from app.modules.orchestration.application.ports.outbound.knowledge import (
    KnowledgePassage,
    SessionPassages,
    SpacedPassages,
)
from app.modules.orchestration.domain.challenge_context import AttachmentSummary


def _passage(passage: CorpusPassage) -> KnowledgePassage:
    return KnowledgePassage(
        chunk_id=passage.chunk_id,
        document_id=passage.document_id,
        title=passage.title,
        kind=passage.kind,
        section_path=passage.section_path,
        content=passage.content,
        score=passage.score,
    )


def _summary(view: AttachmentSummaryView) -> AttachmentSummary:
    return AttachmentSummary(
        id=view.id, title=view.title, status=view.status.value, summary=view.summary
    )


class KnowledgePortsBridge:
    """Implements ``KnowledgeBase`` on top of :class:`KnowledgeFacade`."""

    def __init__(self, facade: KnowledgeFacade) -> None:
        self._facade = facade

    async def search(
        self,
        query: str,
        *,
        tenant_id: str,
        session_attachment_ids: Sequence[UUID],
        shared_dossier_slugs: Sequence[str],
        top_k: int,
    ) -> SpacedPassages:
        found = await self._facade.search_spaced(
            query,
            tenant_id=tenant_id,
            session_attachment_ids=session_attachment_ids,
            shared_dossier_slugs=shared_dossier_slugs,
            top_k=top_k,
        )
        return SpacedPassages(
            attachments=[_passage(p) for p in found.attachments],
            dossiers=[_passage(p) for p in found.dossiers],
        )

    async def attachment_summaries(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[AttachmentSummary, ...]:
        found = await self._facade.attachment_summaries(document_ids, tenant_id=tenant_id)
        return tuple(_summary(view) for view in found)

    async def index_session(
        self, *, tenant_id: str, run_id: UUID, title: str, content: str
    ) -> bool:
        return await self._facade.index_deliverable(
            tenant_id=tenant_id, run_id=run_id, title=title, content=content
        )

    async def session_passages(
        self, query: str, *, tenant_id: str, run_id: UUID
    ) -> SessionPassages:
        found = await self._facade.session_passages(query, tenant_id=tenant_id, run_id=run_id)
        return SessionPassages(
            state=found.state.value, passages=tuple(_passage(p) for p in found.passages)
        )

    async def reindex_session(self, *, tenant_id: str, run_id: UUID) -> bool:
        return await self._facade.reindex_session(tenant_id=tenant_id, run_id=run_id)

    async def check_attachments(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[UUID, ...]:
        return await self._facade.check_attachments(document_ids, tenant_id=tenant_id)

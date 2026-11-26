"""Small-dossier policy (FONTE §12, ENG-08).

When the dossiers of a task are small enough, the participant receives them whole instead
of retrieved chunks: retrieval only loses information when everything fits in the context.
The threshold is ``DOSSIER_FULL_CONTEXT_MAX_TOKENS``; the size is the ``total_tokens`` the
dossiers module reports for the dossiers of the decision (only those visible to the tenant).
"""

from collections.abc import Sequence
from dataclasses import dataclass

from app.modules.orchestration.application.ports.outbound.dossiers import (
    DossierCatalog,
    DossierRetriever,
    RetrievedChunk,
)
from app.shared.domain.errors import ValidationError


def should_use_full_context(total_tokens: int, max_tokens: int) -> bool:
    """``True`` when the dossiers fit: strictly below the threshold."""
    return total_tokens < max_tokens


@dataclass(frozen=True, slots=True)
class DossierContext:
    """The dossier material handed to a participant.

    ``full`` is ``True`` when ``chunks`` are the complete dossiers rather than a retrieval.
    """

    chunks: tuple[RetrievedChunk, ...] = ()
    full: bool = False


class DossierContextPolicy:
    def __init__(
        self,
        retriever: DossierRetriever,
        catalog: DossierCatalog,
        *,
        full_context_max_tokens: int,
        top_k: int,
    ) -> None:
        if full_context_max_tokens < 0:
            raise ValidationError("full_context_max_tokens must be >= 0")
        if top_k < 1:
            raise ValidationError("top_k must be >= 1")
        self._retriever = retriever
        self._catalog = catalog
        self._max_tokens = full_context_max_tokens
        self._top_k = top_k

    async def gather(
        self,
        *,
        query: str,
        dossier_ids: Sequence[int],
        tenant_id: str,
        uses_dossier: bool,
    ) -> DossierContext:
        """Initial dossier material of a task: whole dossiers or the top-k chunks for
        ``query`` (the decision instructions), always restricted to ``dossier_ids``."""
        if not uses_dossier or not dossier_ids:
            return DossierContext()
        summaries = await self._catalog.get_summaries(dossier_ids, tenant_id=tenant_id)
        visible = [summary.id for summary in summaries]
        if not visible:
            return DossierContext()
        total = sum(summary.total_tokens for summary in summaries)
        if should_use_full_context(total, self._max_tokens):
            chunks = await self._retriever.load_all(dossier_ids=visible, tenant_id=tenant_id)
            return DossierContext(chunks=tuple(chunks), full=True)
        chunks = await self._retriever.retrieve(
            query, dossier_ids=visible, tenant_id=tenant_id, top_k=self._top_k
        )
        return DossierContext(chunks=tuple(chunks), full=False)

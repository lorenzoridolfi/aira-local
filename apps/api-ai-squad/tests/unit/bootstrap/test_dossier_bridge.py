"""The composition root converts the dossiers facade types into the orchestration ports."""

from collections.abc import Sequence
from typing import cast

from app.bootstrap.dossier_bridge import DossierPortsBridge
from app.modules.dossiers.application.facade import (
    DossierOverview,
    DossierPassage,
    DossierRetrieverFacade,
)
from app.modules.orchestration.application.ports.outbound.dossiers import (
    DossierCatalog,
    DossierRetriever,
    DossierSummary,
    RetrievedChunk,
)

PASSAGE = DossierPassage(
    chunk_id="c1",
    dossier_id=7,
    document_id="d1",
    section_path=("A", "B"),
    content="texto",
    score=0.9,
)
OVERVIEW = DossierOverview(id=7, name="Dossiê", ready=True, total_bytes=10, total_tokens=3)


class FakeFacade:
    def __init__(self) -> None:
        self.calls: list[tuple[str, tuple[int, ...], str]] = []

    async def retrieve(
        self, query: str, *, dossier_ids: Sequence[int], tenant_id: str, top_k: int
    ) -> list[DossierPassage]:
        self.calls.append(("retrieve", tuple(dossier_ids), tenant_id))
        return [PASSAGE]

    async def load_all(self, *, dossier_ids: Sequence[int], tenant_id: str) -> list[DossierPassage]:
        self.calls.append(("load_all", tuple(dossier_ids), tenant_id))
        return [PASSAGE]

    async def get_summaries(
        self, dossier_ids: Sequence[int], *, tenant_id: str
    ) -> list[DossierOverview]:
        self.calls.append(("summaries", tuple(dossier_ids), tenant_id))
        return [OVERVIEW]


def bridge(facade: FakeFacade) -> DossierPortsBridge:
    return DossierPortsBridge(cast(DossierRetrieverFacade, facade))


async def test_retrieval_is_converted_and_keeps_the_tenant_and_the_filter() -> None:
    facade = FakeFacade()
    retriever: DossierRetriever = bridge(facade)

    chunks = await retriever.retrieve("q", dossier_ids=[7], tenant_id="t", top_k=3)
    everything = await retriever.load_all(dossier_ids=[7], tenant_id="t")

    expected = RetrievedChunk("c1", 7, "d1", ("A", "B"), "texto", 0.9)
    assert chunks == everything == [expected]
    assert facade.calls == [("retrieve", (7,), "t"), ("load_all", (7,), "t")]


async def test_summaries_are_converted() -> None:
    catalog: DossierCatalog = bridge(FakeFacade())
    assert await catalog.get_summaries([7], tenant_id="t") == [
        DossierSummary(id=7, name="Dossiê", ready=True, total_bytes=10, total_tokens=3)
    ]

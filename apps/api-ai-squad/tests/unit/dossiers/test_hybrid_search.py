import logging
from dataclasses import replace

import pytest

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.hybrid_search import HybridSearch
from app.modules.dossiers.application.ports.providers import EmbeddingInputType
from app.modules.dossiers.domain.knowledge import KnowledgeScope
from app.shared.domain.errors import ValidationError
from tests.unit.dossiers.conftest import Env


def _search(env: Env, settings: DossierSettings | None = None) -> HybridSearch:
    return HybridSearch(
        uow_factory=env.store.uow,
        embeddings=env.embeddings,
        reranker=env.reranker,
        settings=settings or env.settings,
    )


async def test_empty_dossier_filter_is_refused(env: Env) -> None:
    with pytest.raises(ValidationError):
        await _search(env).search("crédito", dossier_ids=[], top_k=3)


async def test_blank_query_is_refused(env: Env) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    with pytest.raises(ValidationError):
        await _search(env).search("   ", dossier_ids=[dossier.id], top_k=3)


async def test_query_embedding_uses_search_query_input_type(env: Env) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    env.seed_chunks(dossier.id, ["crédito rural"])
    await _search(env).search("crédito", dossier_ids=[dossier.id], top_k=3)
    assert env.embeddings.calls == [(("crédito",), EmbeddingInputType.SEARCH_QUERY)]


async def test_reranked_results_carry_rerank_score(env: Env) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    env.seed_chunks(dossier.id, ["juros do crédito rural", "câmbio de exportação", "crédito"])
    hits = await _search(env).search("crédito rural", dossier_ids=[dossier.id], top_k=2)
    assert [h.chunk.content for h in hits] == ["juros do crédito rural", "crédito"]
    assert hits[0].score == 1.0
    assert hits[1].score == 0.5
    (query, docs, top_n) = env.reranker.calls[0]
    assert query == "crédito rural"
    assert top_n == 2
    assert len(docs) == 3


async def test_candidate_counts_follow_settings(env: Env) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    env.seed_chunks(dossier.id, [f"texto {i} comum" for i in range(10)])
    # Both lists have 6 of the 10 chunks, so their union always has at least 6 and the cap
    # of 5 is what limits the reranked set. (With 3 + 4 the union could be 4 when the text
    # ties, broken by random chunk ids, happened to contain the 3 vector hits.)
    settings = DossierSettings(vector_candidates=6, text_candidates=6, fused_candidates=5)
    await _search(env, settings).search("comum", dossier_ids=[dossier.id], top_k=2)
    (_, docs, _) = env.reranker.calls[0]
    assert len(docs) == 5


async def test_rerank_failure_falls_back_to_rrf_order(
    env: Env, caplog: pytest.LogCaptureFixture
) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    env.seed_chunks(dossier.id, ["crédito rural", "outro assunto"])
    env.reranker.fail = True
    with caplog.at_level(logging.WARNING):
        hits = await _search(env).search("crédito rural", dossier_ids=[dossier.id], top_k=5)
    assert hits
    assert hits[0].chunk.content == "crédito rural"
    assert hits == sorted(hits, key=lambda h: -h.score)
    assert any("rerank_failed" in r.getMessage() for r in caplog.records)


async def test_never_returns_chunks_of_other_dossiers(env: Env) -> None:
    a = env.store.seed_dossier("A", tenant_id="t1")
    b = env.store.seed_dossier("B", tenant_id="t1")
    same_text = ["política de crédito rural", "taxa de juros"]
    env.seed_chunks(a.id, same_text)
    env.seed_chunks(b.id, same_text)
    hits = await _search(env).search("crédito juros", dossier_ids=[a.id], top_k=10)
    assert hits
    assert {h.chunk.dossier_id for h in hits} == {a.id}


async def test_chunks_of_another_embedding_model_are_ignored(env: Env) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    env.store.seed_chunks(env.chunk(dossier.id, "crédito antigo", model="old-model"))
    env.seed_chunks(dossier.id, ["crédito novo"])
    hits = await _search(env).search("crédito", dossier_ids=[dossier.id], top_k=10)
    assert [h.chunk.content for h in hits] == ["crédito novo"]


async def test_scope_without_the_tenant_corpus_reads_only_the_dossiers(env: Env) -> None:
    """D-10/D-11: ``tenant_corpus=False`` leaves attachments and deliverables out."""
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    (kept,) = env.seed_chunks(dossier.id, ["crédito rural"])
    env.store.seed_chunks(
        replace(env.chunk(dossier.id, "crédito do anexo"), dossier_id=None, tenant_id="t1")
    )

    hits = await _search(env).search_scope(
        "crédito",
        scope=KnowledgeScope.of("t1", dossier_ids=[dossier.id], tenant_corpus=False),
        top_k=5,
    )
    nothing = await _search(env).search_scope(
        "crédito", scope=KnowledgeScope.of("t1", tenant_corpus=False), top_k=5
    )

    assert [h.chunk.id for h in hits] == [kept.id]
    assert nothing == []

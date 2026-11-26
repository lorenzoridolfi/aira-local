"""Small-dossier policy (ENG-08, FONTE §12)."""

import pytest

from app.modules.orchestration.application.engine.dossier_policy import (
    DossierContextPolicy,
    should_use_full_context,
)
from app.shared.domain.errors import ValidationError
from tests.fakes.dossier_ports import InMemoryDossierIndex


@pytest.fixture
def index() -> InMemoryDossierIndex:
    idx = InMemoryDossierIndex()
    # 40 chars per chunk -> 10 tokens each
    idx.add_dossier(1, "Pequeno", ["mercado nordeste cresce " + "a" * 16] * 3)  # 30 tokens
    idx.add_dossier(2, "Outro", ["concorrente local " + "b" * 22] * 2)  # 20 tokens
    return idx


def test_should_use_full_context_is_strictly_below_limit() -> None:
    assert should_use_full_context(29, 30) is True
    assert should_use_full_context(30, 30) is False
    assert should_use_full_context(0, 0) is False


async def test_small_dossier_is_loaded_whole(index: InMemoryDossierIndex) -> None:
    policy = DossierContextPolicy(index, index, full_context_max_tokens=51, top_k=1)

    context = await policy.gather(
        query="mercado", dossier_ids=(1, 2), tenant_id="t", uses_dossier=True
    )

    assert context.full is True
    assert len(context.chunks) == 5
    assert index.queries == []  # no retrieval call


async def test_large_dossier_uses_retrieval_with_query_and_top_k(
    index: InMemoryDossierIndex,
) -> None:
    policy = DossierContextPolicy(index, index, full_context_max_tokens=50, top_k=2)

    context = await policy.gather(
        query="mercado nordeste", dossier_ids=(1, 2), tenant_id="t", uses_dossier=True
    )

    assert context.full is False
    assert len(context.chunks) == 2
    assert index.queries == [("mercado nordeste", (1, 2))]
    assert {c.dossier_id for c in context.chunks} == {1}


async def test_only_the_decision_dossiers_count(index: InMemoryDossierIndex) -> None:
    policy = DossierContextPolicy(index, index, full_context_max_tokens=25, top_k=8)

    context = await policy.gather(query="x", dossier_ids=(2,), tenant_id="t", uses_dossier=True)

    assert context.full is True
    assert {c.dossier_id for c in context.chunks} == {2}


async def test_no_dossiers_means_no_chunks_and_no_calls(index: InMemoryDossierIndex) -> None:
    policy = DossierContextPolicy(index, index, full_context_max_tokens=1_000, top_k=8)

    context = await policy.gather(query="x", dossier_ids=(), tenant_id="t", uses_dossier=True)

    assert context.chunks == ()
    assert context.full is False
    assert index.queries == []


async def test_method_without_dossier_gets_nothing(index: InMemoryDossierIndex) -> None:
    policy = DossierContextPolicy(index, index, full_context_max_tokens=1_000, top_k=8)

    context = await policy.gather(query="x", dossier_ids=(1,), tenant_id="t", uses_dossier=False)

    assert context.chunks == ()
    assert index.queries == []


async def test_dossiers_invisible_to_tenant_yield_nothing() -> None:
    idx = InMemoryDossierIndex()
    idx.add_dossier(1, "Alheio", ["segredo"], tenant_id="outro")
    policy = DossierContextPolicy(idx, idx, full_context_max_tokens=1_000, top_k=8)

    context = await policy.gather(query="x", dossier_ids=(1,), tenant_id="t", uses_dossier=True)

    assert context.chunks == ()


def test_policy_rejects_invalid_configuration() -> None:
    idx = InMemoryDossierIndex()
    with pytest.raises(ValidationError):
        DossierContextPolicy(idx, idx, full_context_max_tokens=-1, top_k=8)
    with pytest.raises(ValidationError):
        DossierContextPolicy(idx, idx, full_context_max_tokens=10, top_k=0)

"""Auto-verificacao do duble espiao usado nos testes de cobertura de medicao."""

import pytest

from personas_sinteticas_quali.application.llm_usage_context import (
    OP_PERSONA_NARRATIVE,
    generation_usage_scope,
    llm_operation_scope,
)
from tests.fakes import SpyUsageLLMClient, assert_cobertura


async def test_grava_contexto_completo_dentro_de_escopo():
    """Dentro dos dois escopos, o espiao ve o snapshot que o adapter publicaria."""
    spy = SpyUsageLLMClient(on_chat=lambda _m: "ok")

    with generation_usage_scope("tenant-1", "user-1", "run-1"):
        with llm_operation_scope(OP_PERSONA_NARRATIVE):
            await spy.chat([{"role": "user", "content": "x"}])

    assert spy.operations == [OP_PERSONA_NARRATIVE]
    assert spy.correlation_ids == ["run-1"]
    assert spy.contextos[0].tenant_id == "tenant-1"
    assert_cobertura(spy, {OP_PERSONA_NARRATIVE: 1})


async def test_fora_de_escopo_grava_none_e_cobertura_falha():
    """Chamada nao medida vira `None` — e `assert_cobertura` acusa isso primeiro."""
    spy = SpyUsageLLMClient(on_chat=lambda _m: "ok")

    await spy.chat([{"role": "user", "content": "x"}])

    assert spy.operations == [None]
    with pytest.raises(AssertionError, match="fora de escopo"):
        assert_cobertura(spy, {OP_PERSONA_NARRATIVE: 1})


async def test_cobertura_divergente_falha_com_diff_legivel():
    """Contagem errada aponta esperado vs obtido, nao so 'assert False'."""
    spy = SpyUsageLLMClient(on_chat=lambda _m: "ok")

    with generation_usage_scope("t", "u", "c"):
        with llm_operation_scope(OP_PERSONA_NARRATIVE):
            await spy.chat([])
            await spy.chat([])

    with pytest.raises(AssertionError, match="cobertura divergente"):
        assert_cobertura(spy, {OP_PERSONA_NARRATIVE: 1})

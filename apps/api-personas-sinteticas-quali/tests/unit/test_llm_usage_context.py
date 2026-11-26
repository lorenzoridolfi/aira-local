"""Testes do contexto assincrono de medicao LLM."""

import asyncio

from personas_sinteticas_quali.application.llm_usage_context import (
    generation_usage_scope,
    get_llm_call_context,
    llm_operation_scope,
)
from personas_sinteticas_quali.ports import LLMCallContext


async def _consume_in_separate_tasks(stream):
    """Consome cada evento em uma nova task, como o wrapper SSE."""
    values = []
    while True:
        try:
            values.append(await asyncio.create_task(stream.__anext__()))
        except StopAsyncIteration:
            return values


async def test_contexto_e_operacao_sao_isolados_entre_tasks():
    """Cada task herda a geracao, mas mantem sua propria operacao."""

    async def _read(operation: str):
        """Le o snapshot dentro de uma operacao isolada."""
        with llm_operation_scope(operation):
            await asyncio.sleep(0)
            return get_llm_call_context()

    with generation_usage_scope("tenant-1", "user-1", "run-1"):
        first, second = await asyncio.gather(_read("first"), _read("second"))

    assert first is not None and first.operation == "first"
    assert second is not None and second.operation == "second"
    assert first.correlation_id == second.correlation_id == "run-1"
    assert get_llm_call_context() is None


def test_contexto_e_restaurado_apos_excecao():
    """Tokens dos ContextVars sao sempre restaurados ao sair do escopo."""
    try:
        with generation_usage_scope("tenant-1", "user-1", "run-1"):
            with llm_operation_scope("operation"):
                raise RuntimeError("boom")
    except RuntimeError:
        pass

    assert get_llm_call_context() is None


async def test_contexto_e_restaurado_em_cada_task_sse():
    """Cada avanço do generator enxerga contexto mesmo em tasks distintas."""

    async def source():
        yield "inicio"
        yield get_llm_call_context()

    async def scoped():
        stream = source()
        while True:
            with generation_usage_scope("tenant-1", "user-1", "run-1"):
                with llm_operation_scope("persona_profiles"):
                    try:
                        value = await stream.__anext__()
                    except StopAsyncIteration:
                        return
            yield value

    values = await _consume_in_separate_tasks(scoped())

    assert values == [
        "inicio",
        LLMCallContext("tenant-1", "user-1", "run-1", "persona_profiles"),
    ]

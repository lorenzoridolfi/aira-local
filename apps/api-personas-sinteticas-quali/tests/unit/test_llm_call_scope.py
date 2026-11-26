"""Unit do escopo do log de chamadas da LLM e do catálogo de motivos (PRL-07..10)."""

import asyncio

from personas_sinteticas_quali.adapters.http import sse
from personas_sinteticas_quali.application.llm_usage_context import (
    DESCRICAO_OPERACAO,
    OP_PERSONA_NARRATIVE,
    OPERACOES_CONHECIDAS,
    LlmCallScope,
    current_llm_call_scope,
    llm_call_persona,
    llm_call_scope,
    purpose_for,
    stream_com_escopo_de_uso,
)


def test_catalogo_cobre_todas_as_operacoes_conhecidas():
    assert set(DESCRICAO_OPERACAO) == set(OPERACOES_CONHECIDAS)
    assert all(d.strip() for d in DESCRICAO_OPERACAO.values())


def test_purpose_com_detalhe_sem_detalhe_e_fora_do_catalogo():
    assert (
        purpose_for(OP_PERSONA_NARRATIVE, "persona 2/5 · Ana Souza")
        == "Escrever a narrativa da persona — persona 2/5 · Ana Souza"
    )
    assert purpose_for(OP_PERSONA_NARRATIVE, None) == "Escrever a narrativa da persona"
    assert purpose_for(OP_PERSONA_NARRATIVE, "  ") == "Escrever a narrativa da persona"
    assert purpose_for("nova_op", None) == "Chamada nova_op"
    assert purpose_for(None, None) == "Chamada unknown"


def test_escopos_aninhados_somam_e_restauram():
    assert current_llm_call_scope() is None
    with llm_call_scope(user_name="Ana", grupo_id="g1"):
        with llm_call_persona("p1", "persona 1/2 · Bia"):
            assert current_llm_call_scope() == LlmCallScope(
                user_name="Ana", grupo_id="g1", persona_id="p1", detail="persona 1/2 · Bia"
            )
        # `None` não apaga o que o escopo externo já tinha.
        with llm_call_scope(user_name=None, grupo_id=None):
            assert current_llm_call_scope() == LlmCallScope(user_name="Ana", grupo_id="g1")
        assert current_llm_call_scope() == LlmCallScope(user_name="Ana", grupo_id="g1")
    assert current_llm_call_scope() is None


async def _gerador_que_le_escopo(passos: int = 2):
    """Como a geração: cada passo dispara uma task filha que lê o escopo."""

    async def _ler():
        await asyncio.sleep(0)
        return current_llm_call_scope()

    for _ in range(passos):
        escopo = await asyncio.create_task(_ler())
        yield f"{escopo.user_name}|{escopo.grupo_id}" if escopo else "SEM-ESCOPO"


async def test_stream_reabre_o_escopo_do_log_atraves_do_wrapper_sse():
    """`sse._wrap` roda cada `__anext__` numa task nova: sem reabrir no laço, o
    log gravaria `user_name`/`grupo_id` vazios."""
    envolvido = stream_com_escopo_de_uso(
        _gerador_que_le_escopo(),
        tenant_id="t1",
        user_id="u1",
        correlation_id="c1",
        user_name="Ana",
        grupo_id="g1",
    )
    eventos = [chunk async for chunk in sse._wrap(envolvido, None, None)]
    assert eventos == ["Ana|g1", "Ana|g1"]
    assert current_llm_call_scope() is None

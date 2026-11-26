"""Testes do helper que mantem o escopo de medicao vivo ao longo de um stream SSE."""

import asyncio

from personas_sinteticas_quali.adapters.http import sse
from personas_sinteticas_quali.application.llm_usage_context import (
    get_llm_call_context,
    llm_operation_scope,
    stream_com_escopo_de_uso,
)


async def _gerador_que_le_contexto(passos: int = 3):
    """Simula a geracao: a cada passo dispara uma task filha que le o contexto.

    A task filha e o ponto crucial — e assim que `persona_generation` roda as
    etapas por persona (`asyncio.create_task`), e o contexto so chega la se
    estiver setado no momento da criacao da task.
    """

    async def _ler():
        with llm_operation_scope("etapa"):
            await asyncio.sleep(0)
            return get_llm_call_context()

    for i in range(passos):
        contexto = await asyncio.create_task(_ler())
        yield f"{i}:{contexto.correlation_id if contexto else 'SEM-CONTEXTO'}"


async def _consumir(agen) -> list[str]:
    """Consome um async generator ate o fim."""
    return [chunk async for chunk in agen]


async def test_contexto_visivel_em_task_filha_a_cada_passo():
    """Todo passo do stream enxerga o contexto, nao apenas o primeiro."""
    eventos = await _consumir(
        stream_com_escopo_de_uso(
            _gerador_que_le_contexto(),
            tenant_id="tenant-1",
            user_id="user-1",
            correlation_id="run-1",
        )
    )

    assert eventos == ["0:run-1", "1:run-1", "2:run-1"]


async def test_contexto_sobrevive_ao_wrapper_sse():
    """Consumido atraves de `sse._wrap`, o contexto continua visivel.

    Este e o teste que importa: `_wrap` roda cada `__anext__` em uma task nova
    (`asyncio.ensure_future`), e uma task copia o contexto no instante em que e
    criada. Um escopo aplicado uma unica vez ao redor da criacao do generator
    passa nos testes diretos e mede zero aqui.
    """
    envolvido = stream_com_escopo_de_uso(
        _gerador_que_le_contexto(),
        tenant_id="tenant-1",
        user_id="user-1",
        correlation_id="run-1",
    )

    eventos = await _consumir(sse._wrap(envolvido, None, None))

    assert eventos == ["0:run-1", "1:run-1", "2:run-1"]


async def test_sem_o_helper_o_contexto_e_none():
    """Guarda negativa: o generator cru nao enxerga contexto nenhum."""
    eventos = await _consumir(_gerador_que_le_contexto())

    assert eventos == ["0:SEM-CONTEXTO", "1:SEM-CONTEXTO", "2:SEM-CONTEXTO"]


async def test_escopo_nao_vaza_para_o_consumidor():
    """Entre um evento e o proximo, quem consome nao herda o contexto."""
    vistos = []
    agen = stream_com_escopo_de_uso(
        _gerador_que_le_contexto(passos=2),
        tenant_id="tenant-1",
        user_id="user-1",
        correlation_id="run-1",
    )

    async for _chunk in agen:
        with llm_operation_scope("do-consumidor"):
            vistos.append(get_llm_call_context())

    assert vistos == [None, None]


async def test_excecao_do_generator_interno_propaga():
    """Erro da geracao nao e engolido — `sse._wrap` e quem o converte em evento."""

    async def _explode():
        yield "ok"
        raise ValueError("falha na geracao")

    agen = stream_com_escopo_de_uso(
        _explode(), tenant_id="t", user_id="u", correlation_id="c"
    )

    eventos = []
    try:
        async for chunk in agen:
            eventos.append(chunk)
        raise AssertionError("deveria ter propagado")
    except ValueError as exc:
        assert str(exc) == "falha na geracao"

    assert eventos == ["ok"]

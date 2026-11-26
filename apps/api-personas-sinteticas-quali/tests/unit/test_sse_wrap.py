"""Unit do _wrap (ponte SSE) — heartbeat não pode matar o gerador.

Regressão do bug em que `asyncio.wait_for(it.__anext__(), timeout=heartbeat)`
cancelava o `__anext__` em andamento no timeout, injetando CancelledError no
gerador no meio de uma chamada LLM longa (>heartbeat) → stream fechava sem erro
nem conclusão (~corte em ~heartbeat s).
"""

import asyncio

from personas_sinteticas_quali.adapters.http.sse import _wrap


async def test_heartbeat_nao_mata_gerador_em_await_longo():
    async def gen():
        yield "data: a\n\n"
        await asyncio.sleep(0.15)  # > heartbeat: antes do fix, matava o gerador aqui
        yield "data: b\n\n"

    chunks = [c async for c in _wrap(gen(), None, 0.05)]

    # O evento após o await longo DEVE chegar (gerador sobreviveu ao heartbeat).
    assert "data: a\n\n" in chunks
    assert "data: b\n\n" in chunks
    assert chunks.index("data: a\n\n") < chunks.index("data: b\n\n")
    # E houve ao menos um ping durante o await (keep-alive de fato aconteceu).
    assert chunks.count(": ping\n\n") >= 1


async def test_excecao_do_gerador_vira_evento_erro():
    async def boom():
        yield "data: x\n\n"
        raise RuntimeError("falhou")

    chunks = [c async for c in _wrap(boom(), None, 0.05)]

    assert any("data: x\n\n" == c for c in chunks)
    assert any('"tipo": "erro"' in c and "falhou" in c for c in chunks)


async def test_stream_normal_sem_heartbeat():
    async def gen():
        yield "data: 1\n\n"
        yield "data: 2\n\n"

    chunks = [c async for c in _wrap(gen(), None, None)]

    assert chunks == ["data: 1\n\n", "data: 2\n\n"]

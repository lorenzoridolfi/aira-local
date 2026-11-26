"""Ponte SSE — envolve um async generator em StreamingResponse resiliente.

Adiciona heartbeat (`: ping`) no idle, detecção de desconexão do cliente e
conversão de exceções do generator em evento `data:` de erro (não 500), com os
headers de no-buffering usados no serviço original.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
from collections.abc import AsyncGenerator
from typing import Optional

from fastapi import Request
from starlette.responses import StreamingResponse

_SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


def _sse_erro(mensagem: str) -> str:
    return f"data: {json.dumps({'tipo': 'erro', 'mensagem': mensagem}, ensure_ascii=False)}\n\n"


async def _cliente_desconectou(request: Optional[Request]) -> bool:
    """Sem `request` não há como saber — e nesse caso o stream nunca é interrompido por
    desconexão, que é o comportamento de quem chama `sse_response` sem passá-lo."""
    return request is not None and await request.is_disconnected()


async def _evento_pronto(next_task: asyncio.Task, heartbeat: Optional[float]) -> bool:
    """True quando a task do próximo evento terminou; False quando estourou o heartbeat.

    ⚠️ NUNCA cancela a task pendente. `asyncio.wait_for` cancelaria o `__anext__` em
    andamento, injetando CancelledError no gerador NO MEIO de uma chamada LLM longa
    (> heartbeat) — o gerador morria e o stream fechava sem erro nem conclusão, cortando
    em ~heartbeat s. `asyncio.wait` deixa o pending vivo, e é por isso que é ele aqui.
    """
    if not heartbeat:
        await asyncio.wait({next_task})
        return True
    done, _pending = await asyncio.wait({next_task}, timeout=heartbeat)
    return bool(done)


async def _encerrar_pendente(next_task: Optional[asyncio.Task]) -> None:
    """Só no fim do stream a task pendente pode ser cancelada — aqui não há mais quem
    consuma o evento que ela produziria."""
    if next_task is None:
        return
    next_task.cancel()
    with contextlib.suppress(asyncio.CancelledError, Exception):
        await next_task


async def _wrap(
    agen: AsyncGenerator[str, None],
    request: Optional[Request],
    heartbeat: Optional[float],
) -> AsyncGenerator[str, None]:
    it = agen.__aiter__()
    # Task que produz o PRÓXIMO evento, preservada entre heartbeats (ver `_evento_pronto`).
    next_task: Optional[asyncio.Task] = None
    try:
        while True:
            if next_task is None:
                next_task = asyncio.ensure_future(it.__anext__())

            if not await _evento_pronto(next_task, heartbeat):
                # Sem evento novo no intervalo → heartbeat, SEM cancelar a task.
                if await _cliente_desconectou(request):
                    break
                yield ": ping\n\n"
                continue

            try:
                chunk = next_task.result()
            except StopAsyncIteration:
                break
            finally:
                next_task = None

            yield chunk
            if await _cliente_desconectou(request):
                break
    except Exception as e:  # erro do generator vira evento SSE, não 500
        yield _sse_erro(str(e))
    finally:
        await _encerrar_pendente(next_task)
        # Fecha o generator envolvido, e não só a task pendente. Sem isso, um
        # `break` por desconexão deixa o gerador de dentro suspenso, e os
        # `finally` dele (ex.: o encerramento da chave de setup em
        # `routes/entrevistas.py`) só rodariam na finalização pelo GC — tarde e
        # sem garantia. Vem DEPOIS de `_encerrar_pendente`: fechar um gerador com
        # um `__anext__` em voo levantaria "generator already executing".
        with contextlib.suppress(Exception):
            await agen.aclose()


def sse_response(
    agen: AsyncGenerator[str, None],
    request: Optional[Request] = None,
    *,
    heartbeat: Optional[float] = None,
) -> StreamingResponse:
    return StreamingResponse(
        _wrap(agen, request, heartbeat),
        media_type="text/event-stream",
        headers=_SSE_HEADERS,
    )

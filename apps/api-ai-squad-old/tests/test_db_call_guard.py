"""Guarda anti-deadlock do `db.db_call` — ASYNC-04.

`db_call` faz `run_coroutine_threadsafe(coro, APP_LOOP).result()`: bloqueia a thread
chamadora até o loop executar a corrotina. Se a thread chamadora É o loop, ele nunca
executa nada — o processo trava inteiro, sem exceção, sem log, sem timeout.

Esse é o modo de falha que a migração do corpus tornou alcançável: `create_session` é
`async def` e precisa do manifesto do time. A guarda transforma um erro de programação
num erro visível.

O teste NÃO usa timeout para detectar o deadlock: se a guarda sumir, um teste baseado em
timeout pendura a suíte inteira (o `.result()` sem timeout não é interrompível). Ele
afirma a exceção, que é o comportamento contratado.
"""

from __future__ import annotations

import asyncio

import pytest

import db


@pytest.fixture
def loop_registrado():
    """Registra um loop qualquer como APP_LOOP e restaura depois."""
    loop = asyncio.new_event_loop()
    anterior = db.APP_LOOP
    db.set_app_loop(loop)
    yield loop
    db.APP_LOOP = anterior
    loop.close()


async def _nada():
    return "não deveria executar"


async def test_db_call_de_dentro_do_loop_levanta(loop_registrado):
    """Chamado de contexto async, levanta em vez de travar."""
    with pytest.raises(RuntimeError) as exc:
        db.db_call(_nada())
    msg = str(exc.value)
    assert "deadlock" in msg
    # A mensagem tem de dizer o que fazer, não só que deu errado: quem cai aqui está
    # migrando um chamador de thread para rota async e precisa do caminho certo.
    assert "await" in msg


async def test_a_corrotina_recusada_nao_vira_warning(loop_registrado):
    """`coroutine was never awaited` polui a saída e mascara o erro real. A guarda
    fecha a corrotina antes de levantar."""
    coro = _nada()
    with pytest.raises(RuntimeError):
        db.db_call(coro)
    assert coro.cr_frame is None, "a corrotina recusada precisa ser fechada"


def test_db_call_sem_loop_registrado_continua_falhando_claro():
    """A guarda nova não pode ter engolido a guarda antiga (APP_LOOP ausente)."""
    anterior = db.APP_LOOP
    db.APP_LOOP = None
    coro = _nada()
    try:
        with pytest.raises(RuntimeError) as exc:
            db.db_call(coro)
        assert "set_app_loop" in str(exc.value)
        assert coro.cr_frame is None, "também aqui a corrotina recusada é fechada"
    finally:
        db.APP_LOOP = anterior

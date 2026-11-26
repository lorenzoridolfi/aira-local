"""Ticket do SSE de sessões (`stream_ticket`) — unidade (fake redis) + wiring do 401.

Fora do gate `pg`: o unit test não toca o banco (redis injetado), e o 401 do
`/stream` é validado ANTES de qualquer acesso ao store, então o TestClient sobe sem
lifespan/Postgres.
"""

import time

import jwt
import pytest
from redis.exceptions import RedisError

import config
import stream_ticket


class FakeRedis:
    """Redis mínimo: `set(nx=True)` devolve None quando a chave já existe."""

    def __init__(self) -> None:
        self.store: dict = {}

    def set(self, key, val, nx=False, ex=None):
        if nx and key in self.store:
            return None
        self.store[key] = val
        return True


class BrokenRedis:
    def set(self, *a, **k):
        raise RedisError("down")


def test_emitir_devolve_ticket_e_expires_in():
    out = stream_ticket.emitir("sid-1")
    assert out["expires_in"] == config.SSE_TICKET_TTL
    claims = jwt.decode(out["ticket"], config.SSE_TICKET_SECRET, algorithms=["HS256"])
    assert claims["sid"] == "sid-1"
    assert claims["jti"]


def test_validar_ok_e_uso_unico():
    r = FakeRedis()
    ticket = stream_ticket.emitir("sid-1")["ticket"]
    stream_ticket.validar(ticket, "sid-1", redis_client=r)  # 1ª vez: passa
    with pytest.raises(stream_ticket.TicketInvalido):
        stream_ticket.validar(ticket, "sid-1", redis_client=r)  # 2ª: já utilizado


def test_validar_sid_divergente():
    r = FakeRedis()
    ticket = stream_ticket.emitir("sid-1")["ticket"]
    with pytest.raises(stream_ticket.TicketInvalido):
        stream_ticket.validar(ticket, "sid-OUTRA", redis_client=r)


def test_validar_assinatura_adulterada():
    r = FakeRedis()
    forjado = jwt.encode(
        {"sid": "sid-1", "jti": "x", "exp": time.time() + 60},
        "outro-secret",
        algorithm="HS256",
    )
    with pytest.raises(stream_ticket.TicketInvalido):
        stream_ticket.validar(forjado, "sid-1", redis_client=r)


def test_validar_expirado():
    r = FakeRedis()
    expirado = jwt.encode(
        {"sid": "sid-1", "jti": "x", "iat": 0, "exp": 1},
        config.SSE_TICKET_SECRET,
        algorithm="HS256",
    )
    with pytest.raises(stream_ticket.TicketInvalido):
        stream_ticket.validar(expirado, "sid-1", redis_client=r)


def test_validar_fail_open_com_redis_fora():
    # RedisError no uso único não pode derrubar o stream (fail-open): não levanta.
    ticket = stream_ticket.emitir("sid-1")["ticket"]
    stream_ticket.validar(ticket, "sid-1", redis_client=BrokenRedis())


def test_stream_retorna_401_sem_ticket_valido():
    from fastapi.testclient import TestClient

    import main

    c = TestClient(main.app)
    assert c.get("/squad/sessions/qualquer/stream").status_code == 401
    assert c.get("/squad/sessions/qualquer/stream?ticket=lixo").status_code == 401

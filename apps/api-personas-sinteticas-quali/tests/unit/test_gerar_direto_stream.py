"""Unit do GerarDiretoStreamService — ticket JWT (uso único) + stash de payload."""

import json

import jwt
import pytest
from redis.exceptions import RedisError

from personas_sinteticas_quali.application.gerar_direto_stream_service import (
    GerarDiretoStreamService,
)
from personas_sinteticas_quali.domain.errors import TicketInvalido

_SECRET = "s3cr3t-sse"
_PAYLOAD = {"quantidade": 3, "instrucoes": "jovens urbanos", "atributos": {"a": 1}}


class _FakeRedis:
    def __init__(self, raise_nx=False):
        self.store = {}
        self._raise_nx = raise_nx

    async def set(self, key, val, nx=False, ex=None):
        # Falha só no check de uso único (nx=True) — permite stash (nx=False) no emitir.
        if self._raise_nx and nx:
            raise RedisError("down")
        if nx and key in self.store:
            return None
        self.store[key] = val
        return True

    async def get(self, key):
        return self.store.get(key)

    async def delete(self, key):
        self.store.pop(key, None)


def _svc(redis=None):
    return GerarDiretoStreamService(
        redis or _FakeRedis(), ticket_secret=_SECRET, ticket_ttl=45
    )


async def test_emitir_stash_e_ticket():
    r = _FakeRedis()
    out = await _svc(r).emitir("u1", "t1", _PAYLOAD)
    assert out["expires_in"] == 45
    claims = jwt.decode(out["ticket"], _SECRET, algorithms=["HS256"])
    assert claims["sub"] == "u1" and claims["tenant"] == "t1" and claims["jti"]
    stored = json.loads(r.store[f"gerar_direto_payload:{claims['jti']}"])
    assert stored == _PAYLOAD


async def test_validar_e_carregar_happy_e_consome():
    r = _FakeRedis()
    svc = _svc(r)
    ticket = (await svc.emitir("u1", "t1", _PAYLOAD))["ticket"]
    user_id, tenant_id, correlation_id, payload = await svc.validar_e_carregar(ticket)
    assert user_id == "u1"
    assert tenant_id == "t1"
    assert correlation_id == jwt.decode(ticket, _SECRET, algorithms=["HS256"])["jti"]
    assert payload == _PAYLOAD
    # payload é consumido (deletado) após a carga
    jti = jwt.decode(ticket, _SECRET, algorithms=["HS256"])["jti"]
    assert f"gerar_direto_payload:{jti}" not in r.store


async def test_uso_unico():
    svc = _svc()
    ticket = (await svc.emitir("u1", "t1", _PAYLOAD))["ticket"]
    await svc.validar_e_carregar(ticket)
    with pytest.raises(TicketInvalido):  # 2ª vez → já usado (bloqueia re-disparo)
        await svc.validar_e_carregar(ticket)


async def test_payload_ausente():
    # ticket válido, mas sem payload no Redis (expirado/já consumido)
    ticket = jwt.encode(
        {"sub": "u1", "tenant": "t1", "jti": "sem-payload"},
        _SECRET,
        algorithm="HS256",
    )
    with pytest.raises(TicketInvalido):
        await _svc().validar_e_carregar(ticket)


async def test_assinatura_invalida():
    ticket = jwt.encode(
        {"sub": "u1", "tenant": "t1", "jti": "x"},
        "outro-secret",
        algorithm="HS256",
    )
    with pytest.raises(TicketInvalido):
        await _svc().validar_e_carregar(ticket)


async def test_fail_open_redis_carrega_payload():
    r = _FakeRedis(raise_nx=True)  # check de uso único cai → fail-open
    svc = _svc(r)
    ticket = (await svc.emitir("u1", "t1", _PAYLOAD))["ticket"]
    user_id, tenant_id, _correlation_id, payload = await svc.validar_e_carregar(ticket)
    assert user_id == "u1" and tenant_id == "t1" and payload == _PAYLOAD


async def test_emitir_leva_user_name_no_payload_para_o_stream():
    """O EventSource não manda `x-user-name`: o nome vai no payload do ticket (PRL-08)."""
    svc = _svc()
    ticket = (await svc.emitir("u1", "t1", _PAYLOAD, user_name="Ana Souza"))["ticket"]
    _u, _t, _c, payload = await svc.validar_e_carregar(ticket)
    assert svc.user_name_do_payload(payload) == "Ana Souza"
    assert {k: v for k, v in payload.items() if k != "_user_name"} == _PAYLOAD


async def test_payload_sem_user_name():
    svc = _svc()
    ticket = (await svc.emitir("u1", "t1", _PAYLOAD))["ticket"]
    _u, _t, _c, payload = await svc.validar_e_carregar(ticket)
    assert svc.user_name_do_payload(payload) is None

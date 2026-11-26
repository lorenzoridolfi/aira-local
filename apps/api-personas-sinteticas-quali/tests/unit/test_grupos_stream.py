"""Unit do GruposStreamService — ticket JWT (uso único) + pub/sub + stream."""

import time

import jwt
import pytest
from redis.exceptions import RedisError

from personas_sinteticas_quali.application.grupos_stream_service import GruposStreamService
from personas_sinteticas_quali.domain.errors import TicketInvalido

_SECRET = "s3cr3t-sse"


class _FakePubSub:
    async def subscribe(self, ch):
        ...

    async def get_message(self, **kw):
        return None  # timeout → heartbeat

    async def unsubscribe(self):
        ...

    async def aclose(self):
        ...


class _FakeRedis:
    def __init__(self, raise_set=False):
        self._used = set()
        self.published = []
        self._raise = raise_set

    async def set(self, key, val, nx=False, ex=None):
        if self._raise:
            raise RedisError("down")
        if nx and key in self._used:
            return None
        self._used.add(key)
        return True

    async def publish(self, channel, msg):
        self.published.append((channel, msg))

    def pubsub(self):
        return _FakePubSub()


class _FakeGrupos:
    async def listar(self, uid):
        return [{"id": "g1", "label": "G"}]


class _FakeUoW:
    grupos = _FakeGrupos()

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False


class _Req:
    async def is_disconnected(self):
        return True  # encerra o loop após o snapshot inicial


def _svc(redis=None):
    return GruposStreamService(
        redis or _FakeRedis(), lambda: _FakeUoW(),
        ticket_secret=_SECRET, ticket_ttl=45, heartbeat=20,
    )


# --- ticket ------------------------------------------------------------------

def test_emitir_ticket():
    out = _svc().emitir("u1", "tab1", tenant_id="t1")
    assert out["expires_in"] == 45
    claims = jwt.decode(out["ticket"], _SECRET, algorithms=["HS256"])
    assert claims["sub"] == "u1" and claims["tab"] == "tab1" and claims["jti"]
    assert claims["tenant"] == "t1"


async def test_validar_valido_e_uso_unico():
    svc = _svc()
    ticket = svc.emitir("u1", tenant_id="t1")["ticket"]
    assert await svc.validar(ticket) == ("u1", "t1")
    with pytest.raises(TicketInvalido):  # 2ª vez: já usado
        await svc.validar(ticket)


async def test_validar_assinatura_invalida():
    with pytest.raises(TicketInvalido):
        await _svc().validar(jwt.encode({"sub": "u1", "jti": "x"}, "outro-secret", algorithm="HS256"))


async def test_validar_expirado():
    now = time.time()
    ticket = jwt.encode({"sub": "u1", "jti": "x", "exp": now - 10}, _SECRET, algorithm="HS256")
    with pytest.raises(TicketInvalido):
        await _svc().validar(ticket)


async def test_validar_recusa_ticket_sem_tenant():
    # Rede de segurança para tickets emitidos antes do tenant virar obrigatório:
    # sem escopo, o stream listaria por `tenant IS NULL` (nada) em vez de 401.
    now = time.time()
    ticket = jwt.encode(
        {"sub": "u1", "jti": "j1", "iat": now, "exp": now + 45}, _SECRET, algorithm="HS256"
    )
    with pytest.raises(TicketInvalido):
        await _svc().validar(ticket)


async def test_validar_recusa_ticket_com_tenant_nulo():
    now = time.time()
    ticket = jwt.encode(
        {"sub": "u1", "jti": "j2", "tenant": None, "iat": now, "exp": now + 45},
        _SECRET,
        algorithm="HS256",
    )
    with pytest.raises(TicketInvalido):
        await _svc().validar(ticket)


def test_emitir_exige_tenant():
    with pytest.raises(TypeError):
        _svc().emitir("u1", "tab1")


async def test_validar_fail_open_redis():
    svc = _svc(_FakeRedis(raise_set=True))
    ticket = svc.emitir("u1", tenant_id="t1")["ticket"]
    assert await svc.validar(ticket) == ("u1", "t1")  # fail-open


# --- pub/sub + stream --------------------------------------------------------

async def test_publicar_mudanca():
    r = _FakeRedis()
    await _svc(r).publicar_mudanca("u1")
    assert r.published == [("personas_grupos:u1", "changed")]


async def test_stream_emite_snapshot_inicial():
    eventos = [chunk async for chunk in _svc().stream_eventos("u1", "t1", _Req())]
    assert len(eventos) == 1
    assert '"id": "g1"' in eventos[0] and eventos[0].startswith("data: ")

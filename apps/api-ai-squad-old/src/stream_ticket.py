"""Ticket de curta duração para o SSE de sessões (EventSource nativo).

O `EventSource` do browser é GET-only e não envia `Authorization` — o Bearer não
chega ao gateway (que responde 401). Espelha o padrão do api-personas
(`GruposStreamService`): o front minta um ticket JWT HS256 por `POST` autenticado
(Bearer) e abre o `EventSource` com `?ticket=…`; o backend valida o ticket antes de
abrir o stream.

Divergência deliberada vs personas: o cliente Redis do uso único é SÍNCRONO
(`redis.Redis`), porque a rota `GET /sessions/{sid}/stream` é síncrona (o gerador SSE
roda numa thread do pool). Assim a validação não precisa da ponte `db.db_call` nem
casa com o loop do asyncpg. O mecanismo (JWT HS256 + `set nx` de uso único, fail-open
em RedisError) é idêntico.

O ticket carrega o `sid` — a validação confere que o `sid` do claim casa com o da
rota, então um ticket não serve para streamar OUTRA sessão.
"""

from __future__ import annotations

import logging
import time
import uuid

import jwt
import redis
from redis.exceptions import RedisError

import config

logger = logging.getLogger(__name__)

_USED_KEY = "sse_ticket_used:{jti}"

_redis_singleton: redis.Redis | None = None


class TicketInvalido(Exception):
    """Ticket inválido, expirado ou já utilizado."""


def _redis() -> redis.Redis:
    """Cliente Redis síncrono, singleton lazy (a conexão só nasce no 1º uso)."""
    global _redis_singleton
    if _redis_singleton is None:
        _redis_singleton = redis.Redis.from_url(config.REDIS_URL, decode_responses=True)
    return _redis_singleton


def emitir(sid: str) -> dict:
    """Emite um ticket JWT (uso único) ligado a `sid`. Sem Redis: o uso único é
    marcado na validação. Devolve `{ticket, expires_in}` (contrato do api-personas)."""
    now = time.time()
    claims = {
        "sid": sid,
        "jti": str(uuid.uuid4()),
        "iat": now,
        "exp": now + config.SSE_TICKET_TTL,
    }
    ticket = jwt.encode(claims, config.SSE_TICKET_SECRET, algorithm="HS256")
    return {"ticket": ticket, "expires_in": config.SSE_TICKET_TTL}


def validar(ticket: str, sid: str, redis_client: redis.Redis | None = None) -> None:
    """Valida o ticket para o `sid` da rota. Levanta TicketInvalido se a assinatura
    for inválida, o ticket estiver expirado, o `sid` divergir, ou já tiver sido usado.

    Uso único via `set nx`: só o 1º GET com este jti passa — neutraliza a reconexão
    automática do EventSource. Fail-open em RedisError (igual ao api-personas): o Redis
    fora do ar não pode derrubar o stream, só relaxa a garantia de uso único."""
    try:
        claims = jwt.decode(ticket, config.SSE_TICKET_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise TicketInvalido("ticket invalido")

    jti = claims.get("jti")
    if not jti or claims.get("sid") != sid:
        raise TicketInvalido("ticket invalido")

    r = redis_client or _redis()
    try:
        pode_usar = r.set(_USED_KEY.format(jti=jti), "1", nx=True, ex=config.SSE_TICKET_TTL + 5)
    except RedisError:
        logger.warning("Falha ao checar uso único do ticket SSE do squad; fail-open.")
        return
    if not pode_usar:
        raise TicketInvalido("ticket ja utilizado")

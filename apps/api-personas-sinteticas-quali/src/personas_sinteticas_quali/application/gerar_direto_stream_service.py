"""Ticket + payload staging para o SSE de gerar-direto via EventSource nativo.

O `EventSource` do browser é GET-only, sem corpo e sem headers. Para disparar a
geração (que exige payload — instruções + atributos aninhado — e auth), o front:

  1. POST /personas/gerar-direto/ticket (Bearer) → emite ticket JWT (uso único) e
     guarda o payload no Redis por `jti`;
  2. new EventSource(/personas/gerar-direto/stream?ticket=…) → valida o ticket,
     carrega o payload e streama.

Mesmo padrão de ticket do SSE de grupos (`GruposStreamService`): JWT HS256 com o
mesmo secret/TTL, uso único via `sse_ticket_used:{jti}`. O uso único também
neutraliza a reconexão automática do EventSource: um 2º GET com o mesmo ticket
falha (401), então a geração não é re-disparada.
"""

from __future__ import annotations

import json
import logging
import time
import uuid

import jwt
from redis.exceptions import RedisError

from personas_sinteticas_quali.domain.errors import TicketInvalido

logger = logging.getLogger(__name__)

_PAYLOAD_KEY = "gerar_direto_payload:{jti}"
_USED_KEY = "sse_ticket_used:{jti}"
# Chave reservada no payload do Redis com o nome de quem pediu (log de chamadas da
# LLM). Prefixo `_` para não colidir com campo do `GeradorPayload`.
_USER_NAME_KEY = "_user_name"


class GerarDiretoStreamService:
    def __init__(
        self,
        redis_client,
        *,
        ticket_secret: str,
        ticket_ttl: int,
    ) -> None:
        self._r = redis_client
        self._secret = ticket_secret
        self._ttl = ticket_ttl

    async def emitir(
        self,
        user_id: str,
        tenant_id: str,
        payload: dict,
        *,
        user_name: str | None = None,
    ) -> dict:
        """Emite um ticket de uso único e guarda o payload no Redis por `jti`.

        `user_name` (``x-user-name``) vai junto do payload: o stream é aberto por
        EventSource, sem headers, e o log de chamadas da LLM grava quem pediu (PRL-08).
        """
        if user_name:
            payload = {**payload, _USER_NAME_KEY: user_name}
        now = time.time()
        jti = str(uuid.uuid4())
        claims = {
            "sub": user_id,
            "tenant": tenant_id,
            "jti": jti,
            "iat": now,
            "exp": now + self._ttl,
        }
        ticket = jwt.encode(claims, self._secret, algorithm="HS256")
        await self._r.set(
            _PAYLOAD_KEY.format(jti=jti),
            json.dumps(payload, ensure_ascii=False, default=str),
            ex=self._ttl,
        )
        return {"ticket": ticket, "expires_in": self._ttl}

    async def validar_e_carregar(self, ticket: str) -> tuple[str, str, str, dict]:
        """Valida o ticket e devolve identidade, correlacao e payload.

        Levanta TicketInvalido se o ticket for inválido/expirado, já tiver sido
        usado, ou se o payload não estiver mais no Redis.
        """
        try:
            claims = jwt.decode(ticket, self._secret, algorithms=["HS256"])
        except jwt.PyJWTError:
            raise TicketInvalido("ticket invalido")
        jti = claims.get("jti")
        sub = claims.get("sub")
        tenant_id = claims.get("tenant")
        if not jti or not sub or not tenant_id:
            raise TicketInvalido("ticket invalido")

        # Uso único: só o primeiro GET com este jti passa (evita re-disparo na
        # reconexão automática do EventSource). Fail-open em RedisError, igual ao
        # SSE de grupos.
        try:
            pode_usar = await self._r.set(
                _USED_KEY.format(jti=jti), "1", nx=True, ex=self._ttl + 5
            )
        except RedisError:
            logger.warning("Falha ao checar uso único do ticket gerar-direto; fail-open.")
            pode_usar = True
        if not pode_usar:
            raise TicketInvalido("ticket ja utilizado")

        raw = await self._r.get(_PAYLOAD_KEY.format(jti=jti))
        if raw is None:
            raise TicketInvalido("payload expirado ou inexistente")
        if isinstance(raw, bytes):
            raw = raw.decode("utf-8")
        payload = json.loads(raw)
        await self._r.delete(_PAYLOAD_KEY.format(jti=jti))
        return sub, tenant_id, jti, payload

    @staticmethod
    def user_name_do_payload(payload: dict) -> str | None:
        """Nome de quem emitiu o ticket, guardado por `emitir` (ou `None`)."""
        nome = payload.get(_USER_NAME_KEY)
        return nome if isinstance(nome, str) and nome.strip() else None

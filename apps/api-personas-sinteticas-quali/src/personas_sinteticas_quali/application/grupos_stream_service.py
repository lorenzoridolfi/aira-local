"""SSE de grupos em tempo real — ticket JWT (uso único) + Redis Pub/Sub.

Porta services/persona_grupos_stream.py para async. Implementa os ports
EventBus (publicar_mudanca/stream_eventos) e TicketStore (emitir/validar).
O snapshot da lista de grupos vem do UoW (uow.grupos.listar).
"""

from __future__ import annotations

import json
import logging
import time
import uuid
from collections.abc import AsyncGenerator, Callable
from typing import Optional

import jwt
from redis.exceptions import RedisError

from personas_sinteticas_quali.domain.errors import TicketInvalido
from personas_sinteticas_quali.ports import UnitOfWork

logger = logging.getLogger(__name__)


def _formatar_evento(snapshot: list) -> str:
    return f"data: {json.dumps(snapshot, ensure_ascii=False, default=str)}\n\n"


class GruposStreamService:
    def __init__(
        self,
        redis_client,
        uow_factory: Callable[[], UnitOfWork],
        *,
        ticket_secret: str,
        ticket_ttl: int,
        heartbeat: int,
    ) -> None:
        self._r = redis_client
        self._uow_factory = uow_factory
        self._secret = ticket_secret
        self._ttl = ticket_ttl
        self._heartbeat = heartbeat

    # --- TicketStore ---------------------------------------------------------

    def emitir(self, user_id: str, tab_id: Optional[str] = None, *, tenant_id: str) -> dict:
        """Emite o ticket do SSE. `tenant_id` é OBRIGATÓRIO.

        O `EventSource` não envia headers, então o tenant precisa viajar dentro do
        ticket — é a única fonte de escopo que o stream tem. Aceitar `None` aqui
        produzia um stream que listava por `tenant IS NULL`, isto é, nada.
        """
        now = time.time()
        claims = {
            "sub": user_id,
            "tenant": tenant_id,
            "jti": str(uuid.uuid4()),
            "tab": tab_id,
            "iat": now,
            "exp": now + self._ttl,
        }
        ticket = jwt.encode(claims, self._secret, algorithm="HS256")
        return {"ticket": ticket, "expires_in": self._ttl}

    async def _reservar_uso(self, jti: str) -> bool:
        """Marca o ticket como usado. False = já tinha sido usado antes.

        FAIL-OPEN deliberado: se o Redis não responde, devolve True e o ticket passa.
        A alternativa seria derrubar todo SSE quando o Redis cai — o ticket já foi
        autenticado por assinatura e tem TTL curto, então o risco aceito é um replay
        dentro da janela, durante uma indisponibilidade.

        ⚠️ A chave e o TTL (`_ttl + 5`) NÃO podem mudar: tickets emitidos antes de um
        deploy precisam continuar sendo reconhecidos pelo processo novo.
        """
        try:
            return bool(await self._r.set(f"sse_ticket_used:{jti}", "1", nx=True, ex=self._ttl + 5))
        except RedisError:
            logger.warning("Falha ao checar uso único do ticket SSE; fail-open.")
            return True

    async def validar(self, ticket: str) -> tuple[str, str]:
        """Valida o ticket (uso único) e devolve `(sub, tenant)`.

        Ticket sem `tenant` é inválido (401), não um stream sem escopo — é a rede
        de segurança para tickets emitidos antes desta mudança.
        """
        try:
            claims = jwt.decode(ticket, self._secret, algorithms=["HS256"])
        except jwt.PyJWTError:
            raise TicketInvalido("ticket invalido")

        jti = claims.get("jti")
        sub = claims.get("sub")
        tenant = claims.get("tenant")
        if not jti or not sub or not tenant:
            raise TicketInvalido("ticket invalido")

        if not await self._reservar_uso(jti):
            raise TicketInvalido("ticket ja utilizado")

        return sub, tenant

    # --- EventBus ------------------------------------------------------------

    async def publicar_mudanca(self, user_id: str) -> None:
        try:
            await self._r.publish(f"personas_grupos:{user_id}", "changed")
        except RedisError:
            logger.warning("Falha ao publicar mudança de grupos para user_id=%s.", user_id)

    async def stream_eventos(
        self, user_id: str, tenant_id: str, request
    ) -> AsyncGenerator[str, None]:
        # Canal de push é por usuário; o snapshot da lista é por tenant (grupos
        # são compartilhados no tenant), consistente com GET /grupos.
        canal = f"personas_grupos:{user_id}"
        pubsub = self._r.pubsub()
        try:
            async with self._uow_factory() as u:
                snapshot = await u.grupos.listar(tenant_id)
            yield _formatar_evento(snapshot)

            await pubsub.subscribe(canal)
            while True:
                if await request.is_disconnected():
                    break
                try:
                    message = await pubsub.get_message(
                        ignore_subscribe_messages=True, timeout=self._heartbeat
                    )
                except RedisError:
                    logger.warning("Falha no pub/sub Redis (user_id=%s); re-subscrevendo.", user_id)
                    try:
                        await pubsub.subscribe(canal)
                    except RedisError:
                        pass
                    yield ": ping\n\n"
                    continue
                if message is not None:
                    async with self._uow_factory() as u:
                        snapshot = await u.grupos.listar(tenant_id)
                    yield _formatar_evento(snapshot)
                else:
                    yield ": ping\n\n"
        finally:
            try:
                await pubsub.unsubscribe()
                await pubsub.aclose()
            except Exception:  # pragma: no cover - cleanup best-effort
                pass

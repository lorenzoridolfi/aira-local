"""Adapter do port UserDirectory — resolução cross-schema em `public.*`.

Porta as funções raw-SQL de `db.py` (get_public_user_id_by_email,
get_tenant_for_user, mjv_assigned, get_default_customer_for_mjv) para async.

⚠️ O `x-user-sub` **NÃO** é mais um `keycloak_id`: depois da remoção do Keycloak,
a api-auth assina `sub = public.users.id`, e `public.users.keycloak_id` guarda o
`sub` do **Google** (quando guarda algo). Casar por `keycloak_id` aqui nunca
casava — e o fallback de tenant de dev escondia isso. As consultas de MJV casam
pelo id do usuário.

Semântica preservada do original: os métodos toleram falha/ausência devolvendo
None/False — quem decide o 503 é a dependência de auth, no ramo MJV.

Cada método abre a sua própria sessão (leitura pura, sem commit), como no
original — os SELECTs em `public.*` são independentes das escritas em `personas`.
"""

from __future__ import annotations

import logging
from typing import Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

logger = logging.getLogger(__name__)


class SQLAlchemyUserDirectory:
    """Implementa o port `UserDirectory` sobre `public.*` (mesma engine)."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._sf = session_factory

    async def mjv_atribuido(self, user_id: str, customer_id: str) -> bool:
        """True se o MJV user está atribuído ao customer (ausente/erro → False).

        `user_id` é o `public.users.id` que chega em `x-user-sub`. Um valor que
        não seja UUID faz o `CAST` falhar — e o `except` devolve False, que é o
        desfecho seguro (nega o acesso) e não derruba o request.
        """
        if not user_id or not customer_id:
            return False
        try:
            async with self._sf() as session:
                row = (
                    await session.execute(
                        text(
                            "SELECT 1 FROM public.mjv_customer_assignments "
                            "WHERE mjv_user_id = CAST(:sub AS uuid) "
                            "AND customer_id = CAST(:customer AS uuid) LIMIT 1"
                        ),
                        {"sub": user_id, "customer": customer_id},
                    )
                ).first()
            return row is not None
        except Exception:
            logger.exception(
                "mjv_atribuido: falha ao consultar public.mjv_customer_assignments"
            )
            return False

    async def customer_default_mjv(self, user_id: str) -> Optional[str]:
        """Customer mais recente do MJV user (None se ausente/erro).

        `user_id` é o `public.users.id` que chega em `x-user-sub` (ver o aviso do
        cabeçalho do módulo).
        """
        if not user_id:
            return None
        try:
            async with self._sf() as session:
                row = (
                    await session.execute(
                        text(
                            "SELECT customer_id FROM public.mjv_customer_assignments "
                            "WHERE mjv_user_id = CAST(:sub AS uuid) "
                            "ORDER BY assigned_at DESC LIMIT 1"
                        ),
                        {"sub": user_id},
                    )
                ).first()
            return str(row[0]) if row and row[0] is not None else None
        except Exception:
            logger.exception(
                "customer_default_mjv: falha ao consultar public.mjv_customer_assignments"
            )
            return None

"""Adapter do Protocol `UserDirectory` — as consultas do ramo MJV em `public.*`.

Porte de `api-personas.../adapters/persistence/user_directory.py:40-90`, com UMA troca
deliberada: onde o personas abre sessão por um sessionmaker próprio, aqui se usa `db.read`.

⚠ O `x-user-sub` **NÃO** é um `keycloak_id`. Depois da remoção do Keycloak a api-auth assina
`sub = public.users.id` (`jwt-token.service.ts:14-31`), e `public.users.keycloak_id` guarda o
sub do **Google** (`api-auth/.../app-provision.client.ts:96-103`) — quando guarda algo. A
versão anterior deste arquivo casava por `keycloak_id` nas três consultas: nenhuma casava
jamais (medido no RDS dev em 02/09/2026: `keycloak_id = id` em **0 de 13** usuários), e o
`or DEFAULT_DEV_TENANT_ID` do `tenant.py` escondia o buraco jogando todo mundo no mesmo
tenant. Agora o predicado é direto: `mjv_user_id = CAST(:sub AS uuid)`, porque o `sub` **é**
o id do usuário — e o JOIN com `public.users` sumiu junto, por não ter mais função.

`tenant_do_usuario` foi REMOVIDO: o tenant do não-MJV vem do claim (`x-tenant-id`), sem ida
ao banco. Ver `tenant.py` e `.specs/features/squad-sessoes-tenant-real-do-token/`.

POR QUE `db.read` E NÃO SESSIONMAKER PRÓPRIO: o `db.read` embrulha a operação num
`asyncio.shield` (`db.py:86-113`). Sem ele, quando o cliente aborta no meio de um `await`
(o caso comum é o front fechar o SSE), o `CancelledError` cai dentro do `session.execute`
antes de a conexão asyncpg voltar ao pool — e o GC a coleta depois, com o warning
`AsyncAdaptedQueuePool ... non-checked-in connection`. É bug já visto NESTE serviço.

⚠ CROSS-SCHEMA, e é o custo aceito da decisão C-4: este serviço só falava com o schema
`crew`. `public.*` é povoado por OUTRO serviço (o `api-app`), e o Alembic daqui **não** o
versiona — por isso a fixture `public_doubles` existe na suíte `-m pg`. Não há infra nova:
a `DATABASE_URL` do secret compartilhado já aponta para o `airadb`, o MESMO banco onde o
`crew` e o `public` coexistem (`README.md:100-101`). Mesma engine, schemas diferentes.

SEMÂNTICA DE ERRO — preservada do personas e afirmada em teste: os dois métodos TOLERAM
falha devolvendo `None`/`False` e logam. Quem traduz indisponibilidade em 503 é
`tenant.get_resolved_tenant_id`. Divergir aqui (propagar) trocaria o 503 opaco por um 500
com stack — e é por isso que o `except Exception` abaixo é largo de propósito, não descuido.
"""

import logging
from typing import Optional

from sqlalchemy import text

import db

logger = logging.getLogger(__name__)


class SQLAlchemyUserDirectory:
    """Implementa `tenant.UserDirectory` sobre `public.*`, na engine do processo."""

    async def mjv_atribuido(self, user_id: str, customer_id: str) -> bool:
        """True se o usuário MJV está atribuído ao customer (ausente/erro → False).

        ⚠ Os dois `CAST(... AS uuid)` são ESSENCIAIS e não cosméticos: `user_id` e
        `customer_id` chegam de headers (`x-user-sub`, `x-customer-id`), logo são texto
        arbitrário. Sem o cast explícito, um valor malformado vira erro de tipo do Postgres
        — que aqui seria engolido pelo `except` e devolveria False do mesmo jeito, mas
        depois de um round-trip e de uma exception logada por requisição.
        """
        if not user_id or not customer_id:
            return False
        try:

            async def _q(s):
                return (
                    await s.execute(
                        text(
                            "SELECT 1 FROM public.mjv_customer_assignments "
                            "WHERE mjv_user_id = CAST(:sub AS uuid) "
                            "AND customer_id = CAST(:customer AS uuid) LIMIT 1"
                        ),
                        {"sub": user_id, "customer": customer_id},
                    )
                ).first()

            return await db.read(_q) is not None
        except Exception:
            logger.exception(
                "mjv_atribuido: falha ao consultar public.mjv_customer_assignments"
            )
            return False

    async def customer_default_mjv(self, user_id: str) -> Optional[str]:
        """Customer atribuído mais RECENTEMENTE ao usuário MJV (None se ausente/erro).

        O `ORDER BY assigned_at DESC` é o que faz "mais recente" ser fato, e não a ordem
        física das linhas — é o customer que o MJV vê quando não escolhe nenhum na interface.
        """
        if not user_id:
            return None
        try:

            async def _q(s):
                return (
                    await s.execute(
                        text(
                            "SELECT customer_id FROM public.mjv_customer_assignments "
                            "WHERE mjv_user_id = CAST(:sub AS uuid) "
                            "ORDER BY assigned_at DESC LIMIT 1"
                        ),
                        {"sub": user_id},
                    )
                ).first()

            row = await db.read(_q)
            return str(row[0]) if row and row[0] is not None else None
        except Exception:
            logger.exception(
                "customer_default_mjv: falha ao consultar public.mjv_customer_assignments"
            )
            return None

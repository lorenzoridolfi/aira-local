"""backfill tenant_id em personas.* a partir de public.users

A migration `j0e1f2a3b4c5` gravou o tenant constante de dev
(`00000000-0000-0000-0000-000000000000`) em 100% das linhas — na época o tenant
não era resolvido de verdade. Com a identidade vindo do JWT (feature
`personas-identidade-via-jwt`), as leituras passam a filtrar pelo tenant REAL, e
sem este backfill todo o acervo existente ficaria invisível.

Preenche `tenant_id` a partir do `public.users.tenant_id` do DONO (`user_id`),
somente nas linhas ainda no tenant constante (ou NULL, no caso de `entrevistas`,
cuja coluna é nullable). Linhas já com tenant real não são tocadas.

⚠️ Duas limitações registradas de propósito:

1. **Linhas órfãs** — dono ausente de `public.users` — permanecem no tenant
   constante e seguem invisíveis. A migration CONTA e LOGA quantas sobraram por
   tabela; falhar em silêncio aqui seria o pior desfecho.
2. **Aproximação para donos MJV** — o `public.users.tenant_id` é o tenant de
   ORIGEM do usuário. Uma linha criada por um usuário MJV que operava para o
   cliente C recebe o tenant MJV, não C. É o melhor que o dado permite inferir;
   remapear esses casos é trabalho manual, guiado pelo log.

`downgrade` é no-op deliberado: devolver tudo ao tenant constante apagaria a
distinção entre o que foi backfillado e o que já tinha tenant real.

Revision ID: n4g5b6c7d8e9
Revises: m3f4a5b6c7d8
Create Date: 2026-08-19 00:00:00.000000

"""
import logging
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'n4g5b6c7d8e9'
down_revision: Union[str, Sequence[str], None] = 'm3f4a5b6c7d8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

logger = logging.getLogger("alembic.runtime.migration")

DEV_TENANT_ID = "00000000-0000-0000-0000-000000000000"

# Tabelas de `personas` que têm `tenant_id` E `user_id` (o dono é a única ponte
# para o tenant real). `entrevistas` tem a coluna nullable; as outras, NOT NULL
# com server_default no tenant constante.
TABELAS = ("grupos_persona", "personas", "entrevistas", "preview_personas")


def _public_users_existe(bind) -> bool:
    return sa.inspect(bind).has_table("users", schema="public")


def upgrade() -> None:
    bind = op.get_bind()

    if not _public_users_existe(bind):
        logger.warning(
            "backfill de tenant_id PULADO: public.users não existe neste banco. "
            "As linhas seguem no tenant constante %s.", DEV_TENANT_ID
        )
        return

    for tabela in TABELAS:
        alvo = (
            f"(t.tenant_id IS NULL OR t.tenant_id = '{DEV_TENANT_ID}')"
        )
        atualizadas = bind.execute(
            sa.text(
                f"UPDATE personas.{tabela} AS t "
                "SET tenant_id = u.tenant_id::text "
                "FROM public.users AS u "
                "WHERE u.id = t.user_id "
                f"AND {alvo} "
                "AND u.tenant_id IS NOT NULL"
            )
        ).rowcount

        orfas = bind.execute(
            sa.text(
                f"SELECT count(*) FROM personas.{tabela} AS t "
                f"WHERE {alvo}"
            )
        ).scalar()

        logger.info(
            "backfill tenant_id: personas.%s → %s linha(s) remapeada(s), "
            "%s ainda no tenant constante (dono ausente de public.users ou "
            "usuário sem tenant).",
            tabela, atualizadas, orfas,
        )
        if orfas:
            logger.warning(
                "personas.%s: %s linha(s) seguem em %s e ficarão INVISÍVEIS nas "
                "leituras escopadas por tenant.", tabela, orfas, DEV_TENANT_ID
            )


def downgrade() -> None:
    """No-op deliberado — ver o cabeçalho do módulo."""
    logger.info(
        "downgrade de n4g5b6c7d8e9 é no-op: reverter o backfill apagaria a "
        "distinção entre linha remapeada e linha que já tinha tenant real."
    )

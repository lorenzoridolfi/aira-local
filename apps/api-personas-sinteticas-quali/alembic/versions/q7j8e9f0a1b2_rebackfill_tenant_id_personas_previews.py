"""rebackfill de tenant_id em personas.* — as linhas nascidas no tenant constante

A `n4g5b6c7d8e9` já remapeou o acervo uma vez, mas a ESCRITA continuou gravando
`00000000-0000-0000-0000-000000000000`: nenhum caminho de criação de persona ou
preview informava `tenant_id`, e o `or DEV_TENANT_ID` do mapper preenchia o vazio
em silêncio (feature `personas-tenant-na-escrita`, que corrige a escrita). Toda
persona criada entre aquele backfill e este deploy voltou para o balde errado.

Esta revision repete o mesmo UPDATE, e é **idempotente por construção**: só toca
linha que ainda está no tenant constante (ou NULL), então rodar de novo não muda
nada e não depende de a `n4g5b6c7d8e9` ter sido aplicada antes — as duas ordens
convergem para o mesmo estado.

Cobre as quatro tabelas, não só as duas cujo caminho de escrita foi corrigido:
`grupos_persona` e `entrevistas` já gravavam o tenant certo, mas qualquer linha
criada por elas ANTES daquele deploy está na mesma situação, e reconciliá-las
custa o mesmo SELECT.

Limitações herdadas e mantidas de propósito (ver o cabeçalho da `n4g5b6c7d8e9`):
linha órfã — dono ausente de `public.users` ou usuário sem tenant — permanece no
tenant constante e é CONTADA e LOGADA; e o tenant do dono é o de ORIGEM, então
linha criada por usuário MJV operando para outro cliente recebe o tenant MJV.
Tenant não se inventa.

`downgrade` é no-op deliberado: reverter apagaria a distinção entre linha
remapeada e linha que já tinha tenant real.

Revision ID: q7j8e9f0a1b2
Revises: p6i7d8e9f0a1
Create Date: 2026-09-01 00:00:00.000000

"""
import logging
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'q7j8e9f0a1b2'
down_revision: Union[str, Sequence[str], None] = 'p6i7d8e9f0a1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

logger = logging.getLogger("alembic.runtime.migration")

DEV_TENANT_ID = "00000000-0000-0000-0000-000000000000"

TABELAS = ("grupos_persona", "personas", "entrevistas", "preview_personas")


def _public_users_existe(bind) -> bool:
    return sa.inspect(bind).has_table("users", schema="public")


def upgrade() -> None:
    bind = op.get_bind()

    if not _public_users_existe(bind):
        logger.warning(
            "rebackfill de tenant_id PULADO: public.users não existe neste banco. "
            "As linhas seguem no tenant constante %s.", DEV_TENANT_ID
        )
        return

    for tabela in TABELAS:
        alvo = f"(t.tenant_id IS NULL OR t.tenant_id = '{DEV_TENANT_ID}')"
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
            sa.text(f"SELECT count(*) FROM personas.{tabela} AS t WHERE {alvo}")
        ).scalar()

        logger.info(
            "rebackfill tenant_id: personas.%s → %s linha(s) remapeada(s), "
            "%s ainda no tenant constante.",
            tabela, atualizadas, orfas,
        )
        if orfas:
            logger.warning(
                "personas.%s: %s linha(s) seguem em %s — dono ausente de "
                "public.users ou usuário sem tenant.", tabela, orfas, DEV_TENANT_ID
            )


def downgrade() -> None:
    """No-op deliberado — ver o cabeçalho do módulo."""
    logger.info(
        "downgrade de q7j8e9f0a1b2 é no-op: reverter o rebackfill apagaria a "
        "distinção entre linha remapeada e linha que já tinha tenant real."
    )

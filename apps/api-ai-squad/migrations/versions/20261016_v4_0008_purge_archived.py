"""INV-10 abre para o arquivado: a versão publicada de um squad ou agente arquivado sai no DELETE

Exclusão de vez do arquivado (PFS-04, porte do ``a65fdb4`` da flint-squads; regra do patch
``287330697`` do motor antigo). Reescreve ``ai_crew.recusa_alterar_publicada()``, a função
dos triggers ``trg_<ent>_version_imutavel``, com duas mudanças:

1. Num ``DELETE``, a versão publicada de ``squad_version`` ou ``expert_version`` pode sair
   quando a identidade dona (``squad``/``expert``) existe e está ARQUIVADA. O INV-10 protege
   a versão no ar de quem a roda; arquivado, o item já não está no ar, e a exclusão de vez
   é a única saída para o slug que o arquivamento reserva. Método, dossiê, fatia e artefato
   seguem imutáveis (só arquivam). ``UPDATE`` de publicada segue recusado sempre.
2. No ``DELETE`` a função devolve ``OLD``. A versão antiga devolvia ``NEW``, que é nulo num
   ``DELETE``: um trigger ``BEFORE … FOR EACH ROW`` que devolve nulo faz o PostgreSQL PULAR
   a linha sem erro, e nem um rascunho saía.

Como a função lê a identidade no ato, quem exclui apaga as versões ANTES da identidade
(``SqlAlchemyIdentityRepository.purge``).

``downgrade``: a função volta exatamente ao texto anterior (o do ``8b1e4c9a2d70`` do motor
antigo, que é o do ``tests/fixtures/ai_crew_schema.sql``).

Revision ID: v4_0008_purge_archived
Revises: v4_0007_agent_art_generic_names
Create Date: 2026-10-16
"""

from collections.abc import Sequence

from alembic import op

revision: str = "v4_0008_purge_archived"
down_revision: str | None = "v4_0007_agent_art_generic_names"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"

UPGRADE = f"""CREATE OR REPLACE FUNCTION {SCHEMA}.recusa_alterar_publicada() RETURNS trigger AS $$
        DECLARE
            owner_archived boolean := false;
        BEGIN
            IF OLD.status = 'published' THEN
                IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'squad_version' THEN
                    SELECT i.archived_at IS NOT NULL INTO owner_archived
                      FROM {SCHEMA}.squad i WHERE i.id = OLD.squad_id;
                ELSIF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'expert_version' THEN
                    SELECT i.archived_at IS NOT NULL INTO owner_archived
                      FROM {SCHEMA}.expert i WHERE i.id = OLD.expert_id;
                END IF;
                IF NOT coalesce(owner_archived, false) THEN
                    RAISE EXCEPTION
                        'versao publicada e imutavel (INV-10): %.% id=%',
                        TG_TABLE_SCHEMA, TG_TABLE_NAME, OLD.id
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
            END IF;
            IF TG_OP = 'DELETE' THEN
                RETURN OLD;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql"""

# Byte for byte the body of the pre-existing function (the downgrade test compares dumps).
DOWNGRADE = f"""CREATE OR REPLACE FUNCTION {SCHEMA}.recusa_alterar_publicada() RETURNS trigger AS $$
        BEGIN
            IF OLD.status = 'published' THEN
                RAISE EXCEPTION
                    'versao publicada e imutavel (INV-10): %.% id=%',
                    TG_TABLE_SCHEMA, TG_TABLE_NAME, OLD.id
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

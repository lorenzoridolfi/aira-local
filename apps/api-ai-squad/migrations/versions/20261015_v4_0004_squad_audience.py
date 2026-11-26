"""squad audience: N:N ai_crew.squad_tenant, all_clients/personalizar e slug global

Audiência do squad (AUD-01..04, D-1..D-8):

* ``ai_crew.squad_tenant(squad_id, tenant_id, created_at, created_by)``, PK
  ``(squad_id, tenant_id)``, FK para ``squad`` com ``ON DELETE CASCADE`` e índice em
  ``tenant_id``. A tabela pertence a este projeto (``OWN_TABLES``).
* ``squad.all_clients`` ("Geral", D-6) e ``squad.personalizar`` (D-7): ``boolean NOT NULL
  DEFAULT false``.
* Dados (D-2, D-3): a cópia de tenant cujo slug colide com um squad compartilhado é renomeada
  para ``<slug>-<left(tenant_id, 8)>``; todo squad de tenant ganha a linha do seu tenant; os
  compartilhados ficam sem linha (= Interno). Se depois disso algum slug ainda se repetir
  (o slug novo colide, ou dois tenants têm o mesmo slug), a migração ABORTA listando-os.
* ``squad.tenant_id`` sai com ``ix_ai_crew_squad_tenant_id``, ``uq_squad_slug_compartilhado`` e
  ``uq_squad_slug_do_tenant``; entra ``uq_squad_slug UNIQUE(slug)`` (D-8).

Os passos são idempotentes (``IF [NOT] EXISTS``): um banco antigo pode não ter tudo.

``downgrade`` (AUD-04): ``tenant_id`` volta a partir da N:N — squad com exatamente um cliente
e sem ``all_clients`` → esse cliente; os demais → NULL. Os índices antigos voltam. As
renomeações NÃO são desfeitas; ``all_clients``, ``personalizar`` e as associações extras são
perdidos. O PostgreSQL não reordena colunas: ``tenant_id`` volta no FIM da tabela.

Revision ID: v4_0004_squad_audience
Revises: v4_0003_deliverable_chat
Create Date: 2026-10-15
"""

from collections.abc import Sequence

from alembic import op

revision: str = "v4_0004_squad_audience"
down_revision: str | None = "v4_0003_deliverable_chat"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"

_HAS_TENANT_COLUMN = (
    "EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'ai_crew' "
    "AND table_name = 'squad' AND column_name = 'tenant_id')"
)

# asyncpg runs ONE statement per execute: every step below is a separate statement.
UPGRADE_DDL: tuple[str, ...] = (
    f"""CREATE TABLE IF NOT EXISTS {SCHEMA}.squad_tenant (
    squad_id bigint NOT NULL,
    tenant_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by text,
    CONSTRAINT pk_squad_tenant PRIMARY KEY (squad_id, tenant_id),
    CONSTRAINT fk_squad_tenant_squad_id_squad FOREIGN KEY (squad_id)
        REFERENCES {SCHEMA}.squad (id) ON DELETE CASCADE
)""",
    f"CREATE INDEX IF NOT EXISTS ix_squad_tenant_tenant_id ON {SCHEMA}.squad_tenant (tenant_id)",
    f"ALTER TABLE {SCHEMA}.squad ADD COLUMN IF NOT EXISTS all_clients boolean DEFAULT false NOT NULL",
    f"ALTER TABLE {SCHEMA}.squad ADD COLUMN IF NOT EXISTS personalizar boolean DEFAULT false NOT NULL",
)

# D-3 + D-2. Dynamic SQL: ``squad.tenant_id`` may already be gone (re-run on a migrated DB).
UPGRADE_DATA = f"""DO $$
BEGIN
    IF {_HAS_TENANT_COLUMN} THEN
        EXECUTE $sql$
            UPDATE {SCHEMA}.squad t
               SET slug = t.slug || '-' || left(t.tenant_id, 8)
             WHERE t.tenant_id IS NOT NULL
               AND EXISTS (SELECT 1 FROM {SCHEMA}.squad s
                            WHERE s.tenant_id IS NULL AND s.slug = t.slug)
        $sql$;
        EXECUTE $sql$
            INSERT INTO {SCHEMA}.squad_tenant (squad_id, tenant_id, created_at, created_by)
            SELECT id, tenant_id, now(), created_by
              FROM {SCHEMA}.squad
             WHERE tenant_id IS NOT NULL
            ON CONFLICT DO NOTHING
        $sql$;
    END IF;
END $$"""

# Fails with the offending slugs instead of a bare unique violation.
CHECK_UNIQUE_SLUGS = f"""DO $$
DECLARE
    duplicated text;
BEGIN
    SELECT string_agg(slug, ', ' ORDER BY slug) INTO duplicated
      FROM (SELECT slug FROM {SCHEMA}.squad GROUP BY slug HAVING count(*) > 1) d;
    IF duplicated IS NOT NULL THEN
        RAISE EXCEPTION 'v4_0004_squad_audience: squad slugs still duplicated: %', duplicated;
    END IF;
END $$"""

UPGRADE_DROP: tuple[str, ...] = (
    f"DROP INDEX IF EXISTS {SCHEMA}.uq_squad_slug_compartilhado",
    f"DROP INDEX IF EXISTS {SCHEMA}.uq_squad_slug_do_tenant",
    f"DROP INDEX IF EXISTS {SCHEMA}.ix_ai_crew_squad_tenant_id",
    f"ALTER TABLE {SCHEMA}.squad DROP COLUMN IF EXISTS tenant_id",
    f"""DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conname = 'uq_squad_slug'
                      AND conrelid = '{SCHEMA}.squad'::regclass) THEN
        ALTER TABLE {SCHEMA}.squad ADD CONSTRAINT uq_squad_slug UNIQUE (slug);
    END IF;
END $$""",
)

DOWNGRADE: tuple[str, ...] = (
    f"ALTER TABLE {SCHEMA}.squad DROP CONSTRAINT IF EXISTS uq_squad_slug",
    f"ALTER TABLE {SCHEMA}.squad ADD COLUMN IF NOT EXISTS tenant_id text",
    f"""DO $$
BEGIN
    IF to_regclass('{SCHEMA}.squad_tenant') IS NOT NULL THEN
        EXECUTE $sql$
            UPDATE {SCHEMA}.squad s
               SET tenant_id = one.tenant_id
              FROM (SELECT squad_id, min(tenant_id) AS tenant_id
                      FROM {SCHEMA}.squad_tenant
                     GROUP BY squad_id
                    HAVING count(*) = 1) one
             WHERE one.squad_id = s.id AND NOT s.all_clients
        $sql$;
    END IF;
END $$""",
    f"CREATE INDEX IF NOT EXISTS ix_ai_crew_squad_tenant_id ON {SCHEMA}.squad USING btree (tenant_id)",
    f"CREATE UNIQUE INDEX IF NOT EXISTS uq_squad_slug_compartilhado ON {SCHEMA}.squad "
    "USING btree (slug) WHERE (tenant_id IS NULL)",
    f"CREATE UNIQUE INDEX IF NOT EXISTS uq_squad_slug_do_tenant ON {SCHEMA}.squad "
    "USING btree (tenant_id, slug) WHERE (tenant_id IS NOT NULL)",
    f"ALTER TABLE {SCHEMA}.squad DROP COLUMN IF EXISTS all_clients",
    f"ALTER TABLE {SCHEMA}.squad DROP COLUMN IF EXISTS personalizar",
    f"DROP TABLE IF EXISTS {SCHEMA}.squad_tenant",
)


def upgrade() -> None:
    for statement in UPGRADE_DDL:
        op.execute(statement)
    op.execute(UPGRADE_DATA)
    op.execute(CHECK_UNIQUE_SLUGS)
    for statement in UPGRADE_DROP:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE:
        op.execute(statement)

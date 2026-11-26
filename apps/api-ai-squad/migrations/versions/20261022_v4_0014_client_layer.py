"""camada do cliente: ai_crew.client_layer_doc (diretrizes e documentos de contexto)

A personalização do cliente (spec ``2026-09-22-personalizacao-do-cliente-design.md`` §4):
a MJV guarda, por cliente (``tenant_id``), diretrizes e documentos de contexto. Uma camada é
a do cliente (``squad_slug IS NULL``) ou a de um squad para aquele cliente
(``squad_slug = <slug>``). Num run de squad com ``personalizar``, o motor lê as duas.

* ``kind``: ``diretrizes`` (no máximo uma por camada, índice único parcial) ou ``documento``.
* ``origem``: ``texto``, ``link`` (pode ser recapturado) ou ``arquivo``; ``fonte`` (jsonb)
  guarda ``{localizador, tipo, capturado_em?}``.
* ``squad_slug`` não tem FK: o slug é global (``v4_0004``) e a camada sobrevive a um squad
  arquivado.

A tabela pertence a este projeto (``OWN_TABLES``).

``downgrade``: apaga a tabela e tudo o que foi cadastrado nela.

Revision ID: v4_0014_client_layer
Revises: v4_0013_squad_deliverable_layout
Create Date: 2026-10-22
"""

from collections.abc import Sequence

from alembic import op

revision: str = "v4_0014_client_layer"
down_revision: str | None = "v4_0013_squad_deliverable_layout"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"
TABLE = f"{SCHEMA}.client_layer_doc"

# asyncpg runs ONE statement per execute: every step below is a separate statement.
UPGRADE_DDL: tuple[str, ...] = (
    f"""CREATE TABLE {TABLE} (
    id uuid NOT NULL,
    tenant_id text NOT NULL,
    squad_slug text,
    kind text NOT NULL,
    nome text NOT NULL,
    descricao text DEFAULT '' NOT NULL,
    corpo_md text NOT NULL,
    origem text NOT NULL,
    fonte jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text,
    CONSTRAINT pk_client_layer_doc PRIMARY KEY (id),
    CONSTRAINT ck_client_layer_doc_kind CHECK (kind IN ('diretrizes', 'documento')),
    CONSTRAINT ck_client_layer_doc_origem CHECK (origem IN ('texto', 'link', 'arquivo')),
    CONSTRAINT ck_client_layer_doc_link_fonte CHECK (origem <> 'link' OR fonte IS NOT NULL)
)""",
    f"CREATE INDEX ix_client_layer_doc_tenant_squad ON {TABLE} (tenant_id, squad_slug)",
    f"CREATE UNIQUE INDEX uq_client_layer_doc_diretrizes ON {TABLE} "
    "(tenant_id, (COALESCE(squad_slug, ''))) WHERE kind = 'diretrizes'",
)


def upgrade() -> None:
    for statement in UPGRADE_DDL:
        op.execute(statement)


def downgrade() -> None:
    op.execute(f"DROP TABLE {TABLE}")

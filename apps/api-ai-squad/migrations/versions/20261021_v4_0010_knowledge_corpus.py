"""RAG do cliente: ``orch_document``/``orch_chunk`` viram o corpus de cada tenant

Spec ``api-ai-squad-v4-rag-do-cliente``. O RAG dos dossiês passa a guardar também os anexos
do usuário e os entregáveis das sessões concluídas, todos do mesmo cliente (D-1):

- ``orch_document``:
  - ganha ``tenant_id``, ``kind`` (``dossier``/``attachment``/``deliverable``), ``run_id``,
    ``storage_key``, ``source_type`` e ``source_name``;
  - ``dossier_id`` passa a ser opcional, e só o documento de dossiê o tem.
- ``orch_chunk``:
  - ganha ``tenant_id``, a cópia do dono do documento. Assim o filtro do corpus roda só na
    tabela de chunks.
- As constraints garantem o isolamento (RAG-07): uma linha sem dossiê sempre tem
  ``tenant_id``, então o filtro ``dossier_id IS NULL AND tenant_id = :t`` nunca deixa passar
  linha de outro cliente.
- Backfill: documentos e chunks que já existem herdam o ``tenant_id`` do dossiê (``NULL`` no
  acervo compartilhado).

Vem depois da 0009 (``phase_inject_methods``, corte de métodos por fase).

``downgrade``: só é possível sem anexos nem entregáveis. Esses documentos são apagados antes
de o ``dossier_id`` voltar a ``NOT NULL``.

Revision ID: v4_0010_knowledge_corpus
Revises: v4_0008_purge_archived
Create Date: 2026-10-21
"""

from collections.abc import Sequence

from alembic import op

revision: str = "v4_0010_knowledge_corpus"
down_revision: str | None = "v4_0009_phase_inject_methods"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"
DOC = f"{SCHEMA}.orch_document"
CHUNK = f"{SCHEMA}.orch_chunk"


def upgrade() -> None:
    op.execute(
        f"""
        ALTER TABLE {DOC}
            ALTER COLUMN dossier_id DROP NOT NULL,
            ADD COLUMN tenant_id text,
            ADD COLUMN kind text NOT NULL DEFAULT 'dossier',
            ADD COLUMN run_id uuid,
            ADD COLUMN storage_key text,
            ADD COLUMN source_type text,
            ADD COLUMN source_name text
        """
    )
    op.execute(
        f"""
        UPDATE {DOC} AS d SET tenant_id = s.tenant_id
          FROM {SCHEMA}.dossier AS s
         WHERE s.id = d.dossier_id AND s.tenant_id IS NOT NULL
        """
    )
    op.execute(
        f"""
        ALTER TABLE {DOC}
            ADD CONSTRAINT ck_orch_document_kind
                CHECK (kind IN ('dossier', 'attachment', 'deliverable')),
            ADD CONSTRAINT ck_orch_document_dossier_kind
                CHECK ((kind = 'dossier') = (dossier_id IS NOT NULL)),
            ADD CONSTRAINT ck_orch_document_owner
                CHECK (kind = 'dossier' OR tenant_id IS NOT NULL),
            ADD CONSTRAINT ck_orch_document_deliverable_run
                CHECK (kind <> 'deliverable' OR run_id IS NOT NULL)
        """
    )
    op.execute(
        f"CREATE INDEX ix_orch_document_tenant_id_kind ON {DOC} (tenant_id, kind, created_at)"
    )
    op.execute(
        f"CREATE UNIQUE INDEX uq_orch_document_deliverable_run ON {DOC} (run_id) "
        "WHERE kind = 'deliverable'"
    )

    op.execute(
        f"""
        ALTER TABLE {CHUNK}
            ALTER COLUMN dossier_id DROP NOT NULL,
            ADD COLUMN tenant_id text
        """
    )
    op.execute(
        f"""
        UPDATE {CHUNK} AS c SET tenant_id = s.tenant_id
          FROM {SCHEMA}.dossier AS s
         WHERE s.id = c.dossier_id AND s.tenant_id IS NOT NULL
        """
    )
    op.execute(
        f"""
        ALTER TABLE {CHUNK}
            ADD CONSTRAINT ck_orch_chunk_owner
                CHECK (dossier_id IS NOT NULL OR tenant_id IS NOT NULL)
        """
    )
    op.execute(
        f"CREATE INDEX ix_orch_chunk_tenant_id ON {CHUNK} (tenant_id) WHERE dossier_id IS NULL"
    )


def downgrade() -> None:
    op.execute(f"DROP INDEX {SCHEMA}.ix_orch_chunk_tenant_id")
    op.execute(f"ALTER TABLE {CHUNK} DROP CONSTRAINT ck_orch_chunk_owner")
    op.execute(f"DELETE FROM {DOC} WHERE kind <> 'dossier'")  # cascades to their chunks
    op.execute(f"ALTER TABLE {CHUNK} DROP COLUMN tenant_id, ALTER COLUMN dossier_id SET NOT NULL")
    op.execute(f"DROP INDEX {SCHEMA}.uq_orch_document_deliverable_run")
    op.execute(f"DROP INDEX {SCHEMA}.ix_orch_document_tenant_id_kind")
    op.execute(
        f"""
        ALTER TABLE {DOC}
            DROP CONSTRAINT ck_orch_document_deliverable_run,
            DROP CONSTRAINT ck_orch_document_owner,
            DROP CONSTRAINT ck_orch_document_dossier_kind,
            DROP CONSTRAINT ck_orch_document_kind,
            DROP COLUMN source_name,
            DROP COLUMN source_type,
            DROP COLUMN storage_key,
            DROP COLUMN run_id,
            DROP COLUMN kind,
            DROP COLUMN tenant_id,
            ALTER COLUMN dossier_id SET NOT NULL
        """
    )

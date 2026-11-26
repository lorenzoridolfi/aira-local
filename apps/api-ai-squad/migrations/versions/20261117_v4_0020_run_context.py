"""contexto novo com a sessão em curso: ``REWINDING``, ``orch_run_context`` e o destino do chat

Spec ``api-ai-squad-v4-pausar-sessao``, Parte 2 (CTX-*, AD-13, AD-14, AD-18):

* ``ck_orch_run_status`` passa a aceitar ``REWINDING`` (a sessão vai refazer desde uma fase);
* ``uq_orch_run_tenant_em_andamento`` passa a cobrir ``RUNNING``/``WAITING_HUMAN``/``PAUSED``/
  ``REWINDING``: refazendo, a sessão segura a vaga do cliente. Nenhuma linha é ``REWINDING``
  antes desta migration, então o índice novo não encontra duplicatas que o antigo não via;
* ``orch_run.rewind_from_phase`` (``int NULL``): a fase (0-based) de onde refazer, pendente até
  o worker apagar os passos;
* ``orch_run_context``: o contexto proposto pelo chat (o card) e o aceite, com o índice
  ``(run_id, status)``; ``ON DELETE CASCADE`` no run;
* ``orch_chat.intent`` (``text NULL``) e ``orch_chat.effect`` (``jsonb NULL``): o destino da
  mensagem e o efeito que o front reconstrói. As falas existentes ficam ``NULL``.

``downgrade``: **aborta** se houver run ``REWINDING`` (o CHECK antigo não a aceitaria; espere o
worker devolvê-la à fila ou cancele a sessão e reaplique); senão remove as colunas e a tabela
(os contextos gravados se perdem) e restaura o CHECK e o índice da v4_0019.

⚠ A nota 43 reservou ``v4_0020`` a ``v4_0022`` para a cadeia da Flint: conferir a cadeia no merge e
renumerar quem chegar depois.

Revision ID: v4_0020_run_context
Revises: v4_0019_run_paused
Create Date: 2026-11-17
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "v4_0020_run_context"
down_revision: str | None = "v4_0019_run_paused"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"
TABLE = f"{SCHEMA}.orch_run"
CHECK = "ck_orch_run_status"
INDEX = "uq_orch_run_tenant_em_andamento"
STATUSES = (
    "'QUEUED', 'RUNNING', 'WAITING_HUMAN', 'PAUSED', 'REWINDING', 'COMPLETED', 'FAILED', "
    "'CANCELLED'"
)
OLD_STATUSES = "'QUEUED', 'RUNNING', 'WAITING_HUMAN', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED'"
IN_PROGRESS = "status IN ('RUNNING', 'WAITING_HUMAN', 'PAUSED', 'REWINDING')"
OLD_IN_PROGRESS = "status IN ('RUNNING', 'WAITING_HUMAN', 'PAUSED')"
CONTEXT = "orch_run_context"


def _replace(statuses: str, in_progress: str) -> None:
    # Same calls as v4_0019: alembic resolves the name through the ``OwnBase`` convention.
    op.drop_constraint(CHECK, "orch_run", schema=SCHEMA, type_="check")
    op.create_check_constraint(CHECK, "orch_run", f"status IN ({statuses})", schema=SCHEMA)
    op.execute(f"DROP INDEX {SCHEMA}.{INDEX}")
    op.execute(f"CREATE UNIQUE INDEX {INDEX} ON {TABLE} (tenant_id) WHERE {in_progress}")


def upgrade() -> None:
    _replace(STATUSES, IN_PROGRESS)
    op.add_column("orch_run", sa.Column("rewind_from_phase", sa.Integer()), schema=SCHEMA)
    op.create_check_constraint(
        "ck_orch_run_rewind_from_phase",
        "orch_run",
        "rewind_from_phase IS NULL OR rewind_from_phase >= 0",
        schema=SCHEMA,
    )
    op.create_table(
        CONTEXT,
        sa.Column("id", sa.UUID(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column("run_id", sa.UUID(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("suggested_phase_key", sa.Text(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("phase_index_at_proposal", sa.Integer(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("choice", sa.Text(), nullable=True),
        sa.Column("since_phase", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("accepted_by", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "status IN ('PROPOSED', 'ACCEPTED', 'EXPIRED')", name="ck_orch_run_context_status"
        ),
        sa.CheckConstraint(
            "choice IS NULL OR choice IN ('AHEAD', 'REDO')", name="ck_orch_run_context_choice"
        ),
        sa.CheckConstraint(
            "since_phase IS NULL OR since_phase >= 0", name="ck_orch_run_context_since_phase"
        ),
        sa.ForeignKeyConstraint(
            ["run_id"],
            [f"{SCHEMA}.orch_run.id"],
            name="fk_orch_run_context_run_id_orch_run",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_orch_run_context"),
        schema=SCHEMA,
    )
    op.create_index(
        "ix_orch_run_context_run_id_status", CONTEXT, ["run_id", "status"], schema=SCHEMA
    )
    op.add_column("orch_chat", sa.Column("intent", sa.Text()), schema=SCHEMA)
    op.add_column(
        "orch_chat", sa.Column("effect", postgresql.JSONB(astext_type=sa.Text())), schema=SCHEMA
    )


def downgrade() -> None:
    rewinding = (
        op.get_bind()
        .execute(sa.text(f"SELECT count(*) FROM {TABLE} WHERE status = 'REWINDING'"))  # noqa: S608
        .scalar_one()
    )
    if rewinding:
        raise RuntimeError(
            f"v4_0020: {rewinding} run(s) REWINDING. Espere o worker devolvê-las à fila ou "
            "cancele essas sessões e reaplique o downgrade."
        )
    op.drop_column("orch_chat", "effect", schema=SCHEMA)
    op.drop_column("orch_chat", "intent", schema=SCHEMA)
    op.drop_table(CONTEXT, schema=SCHEMA)
    op.drop_constraint("ck_orch_run_rewind_from_phase", "orch_run", schema=SCHEMA, type_="check")
    op.drop_column("orch_run", "rewind_from_phase", schema=SCHEMA)
    _replace(OLD_STATUSES, OLD_IN_PROGRESS)

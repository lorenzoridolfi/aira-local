"""ai_crew: versão publicada é imutável (INV-10) — por trigger, não por convenção

A spec pedia "o sistema SHALL rejeitar" UPDATE/DELETE em versão `published`. Validador
não rejeita: ele PERCEBE, e só depois do fato — a linha já foi reescrita quando alguém
roda a consulta de checagem. Trigger é a única coisa neste desenho que de fato recusa.

A exceção é a própria publicação: promover um rascunho é um UPDATE que muda `status` de
`draft` para `published`. O trigger a distingue olhando o valor ANTIGO — só bloqueia
quando a linha JÁ era publicada.

`published_version_id` da identidade não passa por aqui: é coluna de outra tabela, e
repontar o ponteiro é justamente o que uma publicação nova faz.

Revision ID: 8b1e4c9a2d70
Revises: 707c3224e148
"""

import os
from typing import Sequence, Union

from alembic import op

revision: str = "8b1e4c9a2d70"
down_revision: Union[str, Sequence[str], None] = "707c3224e148"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SCHEMA = (os.environ.get("AI_CREW_DB_SCHEMA") or "").strip()
if not _SCHEMA:
    raise RuntimeError(
        "AI_CREW_DB_SCHEMA não definida: esta migration não assume um schema (o banco é "
        "compartilhado com o `crew` deste serviço, o `ai_squad` do legado e o `personas`)."
    )

_VERSOES = (
    "expert_version",
    "method_version",
    "dossier_version",
    "dossier_slice_version",
    "visual_artifact_version",
    "squad_version",
)


def upgrade() -> None:
    op.execute(
        f"""
        CREATE FUNCTION {_SCHEMA}.recusa_alterar_publicada() RETURNS trigger AS $$
        BEGIN
            IF OLD.status = 'published' THEN
                RAISE EXCEPTION
                    'versao publicada e imutavel (INV-10): %.% id=%',
                    TG_TABLE_SCHEMA, TG_TABLE_NAME, OLD.id
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    for tabela in _VERSOES:
        op.execute(
            f"""
            CREATE TRIGGER trg_{tabela}_imutavel
            BEFORE UPDATE OR DELETE ON {_SCHEMA}.{tabela}
            FOR EACH ROW EXECUTE FUNCTION {_SCHEMA}.recusa_alterar_publicada();
            """
        )


def downgrade() -> None:
    for tabela in _VERSOES:
        op.execute(f"DROP TRIGGER IF EXISTS trg_{tabela}_imutavel ON {_SCHEMA}.{tabela}")
    op.execute(f"DROP FUNCTION IF EXISTS {_SCHEMA}.recusa_alterar_publicada()")

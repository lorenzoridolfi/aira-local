"""ai_crew: squad, agente, método e dossiê podem ser arquivados; `source_path` anulável

O CRUD v3 (`/squad/v3`, spec `squad-v3-crud-ai-crew`) exclui **arquivando**. As quatro
identidades com posse ganham `archived_at` e `archived_by`, e um índice parcial dos ativos.

**Substitui `d1a4b7e92c05`** (branch `feat/squad_studio_crud`, só `expert`). Pela decisão
D-1 da spec, a v3 é o caminho único de escrita do acervo. Os nomes de coluna e de índice
são os MESMOS daquela migration, então o schema resultante é compatível — mas as duas não
podem ser mergeadas juntas: partem do mesmo `c9f2a7d31b04` e adicionam as mesmas colunas.

**Por que arquivar, e não apagar.** `squad_expert`, `expert_method`, `expert_dossier`,
`squad_method` e `squad_expert.dossier_id` apontam as identidades com `ondelete="RESTRICT"`,
e o trigger de INV-10 (`8b1e4c9a2d70`) recusa `DELETE` em versão publicada — então nem a
cascata das versões passaria.

**Nenhuma linha muda de estado.** Sem backfill: toda linha existente fica
`archived_at IS NULL`, que é o ativo. Os índices de slug não mudam — o slug de um arquivado
continua reservado.

**`source_path` anulável em `expert_version`, `method_version` e `dossier_version`.** Era
`NOT NULL` porque toda versão vinha de um arquivo de `crew_data/`; a versão gravada pela v3
não vem de arquivo nenhum. Mesmo passo que `c9f2a7d31b04` deu em `squad_version`. `NULL`
ali é também o sinal que distingue o que a v3 gravou do que o ingestor gravou.

Revision ID: a7c3e9f1b2d4
Revises: c9f2a7d31b04
"""

import os
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a7c3e9f1b2d4"
down_revision: Union[str, Sequence[str], None] = "c9f2a7d31b04"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SCHEMA = (os.environ.get("AI_CREW_DB_SCHEMA") or "").strip()
if not _SCHEMA:
    raise RuntimeError(
        "AI_CREW_DB_SCHEMA não definida: esta migration não assume um schema (o banco é "
        "compartilhado com o `crew` deste serviço, o `ai_squad` do legado e o `personas`)."
    )

_IDENTIDADES = ("expert", "method", "dossier", "squad")
# `squad_version.source_path` já é anulável desde `c9f2a7d31b04`.
_VERSOES_COM_ARQUIVO = ("expert_version", "method_version", "dossier_version")


def upgrade() -> None:
    for tabela in _IDENTIDADES:
        op.add_column(
            tabela,
            sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
            schema=_SCHEMA,
        )
        op.add_column(tabela, sa.Column("archived_by", sa.Text(), nullable=True), schema=_SCHEMA)
        op.create_index(
            f"ix_{tabela}_ativo",
            tabela,
            ["slug"],
            schema=_SCHEMA,
            postgresql_where=sa.text("archived_at IS NULL"),
        )
    for tabela in _VERSOES_COM_ARQUIVO:
        op.alter_column(
            tabela, "source_path", existing_type=sa.Text(), nullable=True, schema=_SCHEMA
        )


def downgrade() -> None:
    # Descer APAGA o registro de quem foi arquivado e quando: os arquivados voltam a ser
    # indistinguíveis dos ativos. Nenhuma versão nem aresta depende destas colunas.
    #
    # `source_path` volta a NOT NULL. Se a v3 já gravou alguma versão, ela tem `NULL` ali e
    # o ALTER FALHA — de propósito, como em `c9f2a7d31b04`: descer apagaria a única marca
    # de procedência dessas linhas.
    for tabela in _VERSOES_COM_ARQUIVO:
        op.alter_column(
            tabela, "source_path", existing_type=sa.Text(), nullable=False, schema=_SCHEMA
        )
    for tabela in reversed(_IDENTIDADES):
        op.drop_index(f"ix_{tabela}_ativo", table_name=tabela, schema=_SCHEMA)
        op.drop_column(tabela, "archived_by", schema=_SCHEMA)
        op.drop_column(tabela, "archived_at", schema=_SCHEMA)

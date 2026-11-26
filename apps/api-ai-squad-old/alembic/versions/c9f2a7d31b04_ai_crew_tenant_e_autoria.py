"""ai_crew: posse por tenant, procedência `panel` e a cadeia de objetivo

Três coisas que o Estúdio precisa e o schema não tinha.

**1. Posse.** `squad`, `expert`, `method` e `dossier` ganham `tenant_id` e `created_by`.
`tenant_id NULL` = acervo compartilhado da MJV (o corpus ingerido de `crew_data/`, que
todo cliente enxerga); preenchido = do cliente, só ele vê. Toda linha que já existe fica
`NULL` — **não há backfill**, e é o que preserva o corpus como compartilhado.

Na IDENTIDADE e não na versão: posse não muda entre versões. `Text` e sem FK, como
`crew.sessions.tenant_id` — `public.users` é de outro serviço, não há a que apontar.

**2. A unicidade de slug passa a ser por dono.** `uq_<ent>_slug` era UNIQUE global: com
ela de pé, o cliente B não consegue criar um agente com slug que o cliente A já usou —
e personalizar um agente da MJV exigiria renomear.

Dois índices PARCIAIS, e não um `UNIQUE (tenant_id, slug)`: em Postgres `NULL` é distinto
de `NULL` num UNIQUE comum, então a forma composta aceitaria **dois** registros
compartilhados com o mesmo slug, perdendo justamente a garantia que o índice antigo dava
ao corpus. `UNIQUE NULLS NOT DISTINCT` resolveria em uma linha, mas exige PG 15+ e a
versão do RDS não foi verificada. Índice parcial não depende de versão, e é o idioma que
`uq_<versao>_um_rascunho` (INV-08) já usa aqui.

**3. `squad_version` ganha a cadeia de objetivo** (`objective_goal`/`decision`/`truth`) e
`context_strategic`, e `source_path` vira anulável. `objective_decision` é a resposta da
primeira pergunta do fluxo de criação ("qual decisão esta squad ajuda a tomar?"): até
aqui ela não tinha coluna, virava rascunho em memória e morria no F5. `source_path` era
`NOT NULL` porque todo squad vinha de arquivo; o do painel não vem de nenhum.

E `origin` passa a aceitar `'panel'` — procedência do squad escrito pelo Estúdio.

⚠ O trigger de imutabilidade de `8b1e4c9a2d70` é `BEFORE UPDATE OR DELETE` **de linha**.
`ALTER TABLE` é DDL e não o dispara, nos dois sentidos. Por isso nem o upgrade nem o
downgrade reescrevem linha nenhuma — se algum dia precisarem, terão de desativar o
trigger antes, e isso teria de ser explícito.

Revision ID: c9f2a7d31b04
Revises: f6a7b8c9d0e1
"""

import os
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c9f2a7d31b04"
down_revision: Union[str, Sequence[str], None] = "f6a7b8c9d0e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SCHEMA = (os.environ.get("AI_CREW_DB_SCHEMA") or "").strip()
if not _SCHEMA:
    raise RuntimeError(
        "AI_CREW_DB_SCHEMA não definida: esta migration não assume um schema (o banco é "
        "compartilhado com o `crew` deste serviço, o `ai_squad` do legado e o `personas`)."
    )

# As identidades que ganham dono. `dossier_slice` NÃO entra: a fatia é composição do
# dossiê (`dossier_id` CASCADE), então o dono dela é o do pai. `visual_artifact` também
# não: é template de renderização, não conteúdo de cliente, e nenhuma tela o cria.
_IDENTIDADES = ("squad", "expert", "method", "dossier")

_ORIGENS_NOVAS = "'squads', 'squads-inprogress', 'recipe-template', 'panel'"
_ORIGENS_ANTIGAS = "'squads', 'squads-inprogress', 'recipe-template'"


def upgrade() -> None:
    # ── 1. Posse ─────────────────────────────────────────────────────────────
    for ent in _IDENTIDADES:
        op.add_column(ent, sa.Column("tenant_id", sa.Text(), nullable=True), schema=_SCHEMA)
        op.add_column(ent, sa.Column("created_by", sa.Text(), nullable=True), schema=_SCHEMA)
        op.create_index(
            f"ix_{_SCHEMA}_{ent}_tenant_id", ent, ["tenant_id"], schema=_SCHEMA
        )

    # ── 2. Slug único por dono ───────────────────────────────────────────────
    for ent in _IDENTIDADES:
        op.drop_constraint(f"uq_{ent}_slug", ent, schema=_SCHEMA, type_="unique")
        op.create_index(
            f"uq_{ent}_slug_compartilhado",
            ent,
            ["slug"],
            unique=True,
            schema=_SCHEMA,
            postgresql_where=sa.text("tenant_id IS NULL"),
        )
        op.create_index(
            f"uq_{ent}_slug_do_tenant",
            ent,
            ["tenant_id", "slug"],
            unique=True,
            schema=_SCHEMA,
            postgresql_where=sa.text("tenant_id IS NOT NULL"),
        )

    # ── 3. Cadeia de objetivo, contexto estratégico e source_path anulável ───
    for col in ("objective_goal", "objective_decision", "objective_truth", "context_strategic"):
        op.add_column("squad_version", sa.Column(col, sa.Text(), nullable=True), schema=_SCHEMA)

    op.alter_column(
        "squad_version", "source_path", existing_type=sa.Text(), nullable=True, schema=_SCHEMA
    )

    op.drop_constraint("ck_squad_version_origin", "squad_version", schema=_SCHEMA, type_="check")
    op.create_check_constraint(
        "ck_squad_version_origin",
        "squad_version",
        f"origin IN ({_ORIGENS_NOVAS})",
        schema=_SCHEMA,
    )


def downgrade() -> None:
    # A ordem espelha o upgrade ao contrário. O `origin` volta primeiro: se houver squad
    # `panel` no banco, o CHECK antigo recusa a própria recriação — e é bom que recuse,
    # porque descer com dado do painel gravado perderia o dado em seguida.
    op.drop_constraint("ck_squad_version_origin", "squad_version", schema=_SCHEMA, type_="check")
    op.create_check_constraint(
        "ck_squad_version_origin",
        "squad_version",
        f"origin IN ({_ORIGENS_ANTIGAS})",
        schema=_SCHEMA,
    )

    # `source_path` volta a NOT NULL. Mesma lógica: linha do painel tem `NULL` ali e o
    # ALTER falha — de propósito.
    op.alter_column(
        "squad_version", "source_path", existing_type=sa.Text(), nullable=False, schema=_SCHEMA
    )

    for col in ("context_strategic", "objective_truth", "objective_decision", "objective_goal"):
        op.drop_column("squad_version", col, schema=_SCHEMA)

    # ⚠ Este laço FALHA — de propósito — se algum cliente já tiver criado uma entidade
    # com slug que outro cliente (ou o acervo compartilhado) também usa. Restaurar o
    # UNIQUE global sobre `slug` é impossível com duplicata entre donos, e o erro é
    # `could not create unique index "uq_<ent>_slug" ... Key (slug)=(x) is duplicated`.
    #
    # Não há conserto automático possível: escolher qual das linhas sobrevive é decisão
    # de negócio, não de migration. Quem precisar descer com dado do painel no banco
    # resolve as duplicatas à mão primeiro. Medido em 2026-09-23.
    for ent in _IDENTIDADES:
        op.drop_index(f"uq_{ent}_slug_do_tenant", table_name=ent, schema=_SCHEMA)
        op.drop_index(f"uq_{ent}_slug_compartilhado", table_name=ent, schema=_SCHEMA)
        op.create_unique_constraint(f"uq_{ent}_slug", ent, ["slug"], schema=_SCHEMA)

    for ent in _IDENTIDADES:
        op.drop_index(f"ix_{_SCHEMA}_{ent}_tenant_id", table_name=ent, schema=_SCHEMA)
        op.drop_column(ent, "created_by", schema=_SCHEMA)
        op.drop_column(ent, "tenant_id", schema=_SCHEMA)

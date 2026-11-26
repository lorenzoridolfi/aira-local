"""ai_crew: avatar, grupo e traços passam a ser autorados na versão do agente

`expert_version` ganha `avatar_url`, `group_label` e `traits`. São os três campos do
"crachá" do agente que a tela do Estúdio mostra e deixa editar, e que até aqui **não
existiam no corpus versionado**.

**De onde eles vinham.** Da vitrine `crew.experts` — a tabela de exibição, alimentada pelo
ingestor a partir do JSON do front. Quer dizer: a tela editava três campos que ninguém
gravava, e que reapareciam no F5 com o valor da vitrine. É a decisão **D-1** da spec
`studio-agentes-sem-mock`: em vez de ler da vitrine (que não é fonte de verdade e não tem
posse nem versionamento) ou tirar os campos da tela (que é perder função), eles passam a
ser **autorados** aqui, onde há `tenant_id`, `created_by`, versão e publicação.

**Por que `group_label` e não `group`.** `GROUP` é palavra reservada em SQL. O `ai_crew`
monta as consultas por f-string a partir de `leitura.CAMPOS` — `SELECT v.group, ...` seria
erro de sintaxe, e a alternativa (aspear tudo) contaminaria um idioma que hoje é limpo. O
contrato HTTP continua expondo **`group`**: o alias mora em `v3/schemas.py`, não no banco.
É a decisão **TD-1** do design.

**`traits` é `NOT NULL DEFAULT '{}'`, como `tensions`.** E `server_default`, não `default=`:
o ingestor escreve por Core/SQL, não por instância mapeada, então um default de ORM não
alcançaria os INSERTs dele — o mesmo motivo que `uses_methods` e `default_knowledge` já
documentam em `models.py`. Lista vazia e `NULL` diriam a mesma coisa aqui, e ter só uma
forma de dizer "sem traços" evita que a leitura tenha de tratar as duas.

**Nenhum backfill.** Toda versão já gravada fica com `NULL`, `NULL` e `{}`. Não se inventa
procedência: o que a vitrine mostra hoje não foi autorado por ninguém, e copiá-lo para cá
faria versões antigas parecerem ter escolhas que nunca tiveram. Quem quiser o crachá
preenchido grava uma versão nova — que é justamente o que a tela passa a fazer.

⚠ `expert_version` É tabela de versão, e o trigger de imutabilidade de `8b1e4c9a2d70`
(INV-10) vive nela. Ele é `BEFORE UPDATE OR DELETE` **de linha**, e `ALTER TABLE` é DDL —
não o dispara. Nem o upgrade nem o downgrade reescrevem linha, então nenhuma versão
publicada é tocada.

Revision ID: b4d7f2e6c318
Revises: e3c6d9a15b28
"""

import os
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b4d7f2e6c318"
down_revision: Union[str, Sequence[str], None] = "e3c6d9a15b28"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SCHEMA = (os.environ.get("AI_CREW_DB_SCHEMA") or "").strip()
if not _SCHEMA:
    raise RuntimeError(
        "AI_CREW_DB_SCHEMA não definida: esta migration não assume um schema (o banco é "
        "compartilhado com o `crew` deste serviço, o `ai_squad` do legado e o `personas`)."
    )


def upgrade() -> None:
    op.add_column(
        "expert_version", sa.Column("avatar_url", sa.Text(), nullable=True), schema=_SCHEMA
    )
    op.add_column(
        "expert_version", sa.Column("group_label", sa.Text(), nullable=True), schema=_SCHEMA
    )
    op.add_column(
        "expert_version",
        sa.Column("traits", sa.ARRAY(sa.Text()), server_default="{}", nullable=False),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    # Descer APAGA o crachá autorado — avatar, grupo e traços escolhidos na tela somem, e
    # não há de onde recuperá-los: a vitrine `crew.experts` é derivada do ingestor, não
    # destas colunas. Diferente das colunas de arquivamento, aqui a perda é de DADO, não
    # só de informação. Está declarado para que a descida seja uma decisão, não um reflexo.
    op.drop_column("expert_version", "traits", schema=_SCHEMA)
    op.drop_column("expert_version", "group_label", schema=_SCHEMA)
    op.drop_column("expert_version", "avatar_url", schema=_SCHEMA)

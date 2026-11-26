"""ai_crew: a slice do dossiê pode ser arquivada

O Estúdio ganha CRUD de dossiê (spec `studio-dossies-crud`), e a operação de excluir
**arquiva** em vez de apagar. `dossier_slice` ganha `archived_at` e `archived_by`.

⚠ **Esta migration foi LINEARIZADA** (spec `studio-agentes-sem-mock`, achado F-1 do design,
caminho A). A forma original partia de `d1a4b7e92c05` e cobria `dossier` **e**
`dossier_slice`. O merge de develop (`08aa9012`) trouxe `a7c3e9f1b2d4`, que declara
substituir `d1a4b7e92c05` e dá arquivamento às QUATRO identidades — `expert`, `method`,
`dossier` e `squad` — com os mesmos nomes de coluna e de índice. O resultado eram dois
heads, e o `upgrade head` morria com `Multiple head revisions`, derrubando a suíte `-m pg`
inteira no setup.

A linearização é isto: `d1a4b7e92c05` e `f2b8c5a91d47` foram **apagadas** porque
`a7c3e9f1b2d4` já faz tudo o que elas faziam, e esta aqui passou a encadear em
`a7c3e9f1b2d4` guardando **só a parte que ninguém mais faz** — a `dossier_slice`. Nenhum
comportamento de dossiê mudou: o schema final é o mesmo, só a ordem das revisões é outra.

**Por que a slice sobra.** `a7c3e9f1b2d4` cobre as quatro IDENTIDADES com posse. A
`dossier_slice` não é identidade com posse — é o documento dentro da pasta —, então ela
ficou de fora de lá, e é o que resta aqui.

**Por que arquivar, e não apagar.** `expert_dossier_slice.dossier_slice_id` aponta para
`dossier_slice.id` com `ondelete="RESTRICT"`. Um `DELETE` de slice que qualquer versão de
agente cite falharia no próprio banco. O arquivamento é a única forma de "sair do acervo"
que este schema admite sem reescrever aresta: a slice some das listagens, e as versões e
arestas dela ficam onde estão.

**Dois gestos, não um.** Arquivar o dossiê arquiva as slices junto, na mesma transação —
mas a slice também sai sozinha, e para isso ela precisa do próprio marcador. É por isso que
a coluna não podia morar só na identidade.

**Nenhuma linha muda de estado.** Não há backfill: toda linha já ingerida fica
`archived_at IS NULL`, que é o ativo. Mesma disciplina de `c9f2a7d31b04`, que introduziu
`tenant_id` sem tocar em dado, e de `a7c3e9f1b2d4`.

**O índice de arquivo não muda.** `uq_dossier_slice_arquivo` (`dossier_id`, `filename`)
segue sem enxergar `archived_at`, então o `filename` de uma slice arquivada continua
OCUPADO dentro do dossiê dela. Deliberado, e pelo mesmo motivo dos slugs em
`a7c3e9f1b2d4`: reaproveitá-lo faria dois documentos distintos responderem pelo mesmo nome
no histórico dos agentes que os citam. É o que faz `mover_slice` recusar com 409 em vez de
colidir na gravação.

⚠ O trigger de imutabilidade de `8b1e4c9a2d70` é `BEFORE UPDATE OR DELETE` **de linha** nas
tabelas `*_version`. `dossier_slice` é identidade, não versão — arquivar nunca o dispara. E
`ALTER TABLE` é DDL, que não o dispara em tabela nenhuma. Como em `c9f2a7d31b04` e
`a7c3e9f1b2d4`, nem o upgrade nem o downgrade reescrevem linha.

Revision ID: e3c6d9a15b28
Revises: a7c3e9f1b2d4
"""

import os
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e3c6d9a15b28"
down_revision: Union[str, Sequence[str], None] = "a7c3e9f1b2d4"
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
        "dossier_slice",
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        schema=_SCHEMA,
    )
    op.add_column(
        "dossier_slice", sa.Column("archived_by", sa.Text(), nullable=True), schema=_SCHEMA
    )

    # Parcial, mesmo idioma de `ix_dossier_ativo` (em `a7c3e9f1b2d4`) e de
    # `uq_dossier_version_um_rascunho`: a regra vale para um recorte das linhas. Toda
    # listagem do acervo filtra por ativo, e o arquivado é a minoria — o índice serve o
    # caminho quente sem carregar o resto.
    #
    # A slice é listada SEMPRE dentro de um dossiê — nunca por `filename` solto —, então a
    # coluna de recorte vem primeiro. É a ordem que `uq_dossier_slice_arquivo` já usa.
    op.create_index(
        "ix_dossier_slice_ativa",
        "dossier_slice",
        ["dossier_id", "filename"],
        schema=_SCHEMA,
        postgresql_where=sa.text("archived_at IS NULL"),
    )


def downgrade() -> None:
    # Descer APAGA o registro de quem arquivou e quando — as linhas voltam a ser
    # indistinguíveis das ativas. É perda de informação, não de dado: nenhuma versão nem
    # aresta depende destas colunas, e nada volta a aparecer que não devesse, porque o
    # arquivado nunca saiu das tabelas.
    op.drop_index("ix_dossier_slice_ativa", table_name="dossier_slice", schema=_SCHEMA)
    op.drop_column("dossier_slice", "archived_by", schema=_SCHEMA)
    op.drop_column("dossier_slice", "archived_at", schema=_SCHEMA)

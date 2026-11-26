"""ai_crew: a fase do squad guarda tarefa, teto, consolidação, quem escreve e a pausa em texto

O `Continuar` do bloco Processo do Estúdio grava as fases pela v3 (spec
`studio-salvar-fases-v3`). O painel edita seis coisas por fase, e `squad_phase` guardava
três (nome, participantes e um `hitl` booleano). Esta migration completa a linha:

- `task` — a tarefa DA FASE (N2.1). Distinta de `tasks` (JSONB), que é a nuance por
  assento e continua onde está.
- `budget` — o teto de palavras. NULL não é "sem teto": é "calculado pela primitiva"
  (`runner._phase_word_cap`), por isso não há default.
- `consolidate` — a chave de onde "quem escreve" é derivado. Sem ela a tela não
  recalcularia o mesmo escritor ao reabrir.
- `writer` — o resultado dessa conta como o painel mostra: slug do agente ou
  `orchestrator` (decisão D-2 do usuário, 28/09). É redundante de propósito, para quem lê
  a tabela sem refazer a conta; a tela continua recalculando de `consolidate`.

**`hitl` muda de BOOLEAN para TEXT** (D-3, pedido do usuário). A tela responde "a fase
pausa para o usuário?" com três valores — `nunca`, `manual` (só com a sessão em Manual) e
`sempre` (mesmo em Auto) — e o booleano perdia o terceiro. O vocabulário é o do
`PausaDaFase` do front. Conversão: `true → 'manual'`, porque o `hitl: true` legado é o
grau `gate`, que pausa só no Manual; `false → 'nunca'`.

`squad_phase` não tem o trigger de INV-10 (só as tabelas `*_version` têm), e o
`ALTER … TYPE … USING` não dispara trigger de linha de qualquer forma.

Revision ID: e2b7d4c1a9f3
Revises: a7c3e9f1b2d4
"""

import os
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e2b7d4c1a9f3"
down_revision: Union[str, Sequence[str], None] = "a7c3e9f1b2d4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SCHEMA = (os.environ.get("AI_CREW_DB_SCHEMA") or "").strip()
if not _SCHEMA:
    raise RuntimeError(
        "AI_CREW_DB_SCHEMA não definida: esta migration não assume um schema (o banco é "
        "compartilhado com o `crew` deste serviço, o `ai_squad` do legado e o `personas`)."
    )

_T = f"{_SCHEMA}.squad_phase"


def upgrade() -> None:
    op.add_column("squad_phase", sa.Column("task", sa.Text(), nullable=True), schema=_SCHEMA)
    op.add_column("squad_phase", sa.Column("budget", sa.Integer(), nullable=True), schema=_SCHEMA)
    op.add_column(
        "squad_phase", sa.Column("consolidate", sa.Text(), nullable=True), schema=_SCHEMA
    )
    op.add_column("squad_phase", sa.Column("writer", sa.Text(), nullable=True), schema=_SCHEMA)
    op.create_check_constraint(
        "ck_squad_phase_budget", "squad_phase", "budget IS NULL OR budget >= 0", schema=_SCHEMA
    )

    # O default booleano não converte para texto: sai antes do tipo, volta depois.
    op.execute(f"ALTER TABLE {_T} ALTER COLUMN hitl DROP DEFAULT")
    op.execute(
        f"ALTER TABLE {_T} ALTER COLUMN hitl TYPE TEXT "
        "USING CASE WHEN hitl THEN 'manual' ELSE 'nunca' END"
    )
    op.execute(f"ALTER TABLE {_T} ALTER COLUMN hitl SET DEFAULT 'nunca'")
    op.create_check_constraint(
        "ck_squad_phase_hitl", "squad_phase", "hitl IN ('nunca', 'manual', 'sempre')",
        schema=_SCHEMA,
    )


def downgrade() -> None:
    # Descer PERDE a diferença entre `manual` e `sempre` (os dois voltam a `true`) e apaga
    # tarefa, teto, consolidação e escritor de toda fase gravada pela v3.
    op.drop_constraint("ck_squad_phase_hitl", "squad_phase", schema=_SCHEMA)
    op.execute(f"ALTER TABLE {_T} ALTER COLUMN hitl DROP DEFAULT")
    op.execute(f"ALTER TABLE {_T} ALTER COLUMN hitl TYPE BOOLEAN USING hitl <> 'nunca'")
    op.execute(f"ALTER TABLE {_T} ALTER COLUMN hitl SET DEFAULT false")

    op.drop_constraint("ck_squad_phase_budget", "squad_phase", schema=_SCHEMA)
    for coluna in ("writer", "consolidate", "budget", "task"):
        op.drop_column("squad_phase", coluna, schema=_SCHEMA)

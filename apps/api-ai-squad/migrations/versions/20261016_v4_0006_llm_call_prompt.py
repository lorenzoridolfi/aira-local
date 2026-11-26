"""log de chamadas da LLM: o texto exato do prompt enviado (orch_llm_call.prompt)

Relatório de uso da LLM, iteração 2 (RL-22, RL-23):

* ``orch_llm_call.prompt`` (``text NOT NULL``): o texto exato enviado à LLM, todas as
  mensagens na ordem, cada uma com o cabeçalho do papel (``### system``, ``### user``,
  ``### assistant``, ``### tool <nome> (<id>)``) e as tool calls do assistente como
  ``→ nome(<argumentos JSON>)``. Conteúdo sem corte e sem trim.
* As linhas existentes são preenchidas a partir de ``input`` com uma CÓPIA CONGELADA de
  ``render_prompt`` (``app/.../ports/outbound/llm_call_log.py``): a migration não importa
  código da app. Só depois do preenchimento a coluna vira ``NOT NULL``.

``downgrade``: a coluna ``prompt`` é removida (o texto pode ser remontado a partir de
``input``).

Revision ID: v4_0006_llm_call_prompt
Revises: v4_0005_llm_call_log
Create Date: 2026-10-16
"""

import json
from collections.abc import Mapping, Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "v4_0006_llm_call_prompt"
down_revision: str | None = "v4_0005_llm_call_log"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"
BATCH_SIZE = 500


# --- cópia congelada de render_prompt (RL-22) ------------------------------------------------


def _tool_calls(message: Mapping[str, object]) -> list[Mapping[str, object]]:
    calls = message.get("tool_calls")
    if not isinstance(calls, list):
        return []
    return [call for call in calls if isinstance(call, Mapping)]


def _tool_header(message: Mapping[str, object], names: Mapping[str, str]) -> str:
    call_id = message.get("tool_call_id")
    if not isinstance(call_id, str):
        return "### tool"
    name = names.get(call_id)
    return f"### tool {name} ({call_id})" if name else f"### tool ({call_id})"


def render_prompt(messages: Sequence[Mapping[str, object]]) -> str:
    names: dict[str, str] = {}
    blocks: list[str] = []
    for message in messages:
        role = str(message.get("role", ""))
        raw = message.get("content")
        content = "" if raw is None else str(raw)
        calls = _tool_calls(message)
        header = _tool_header(message, names) if role == "tool" else f"### {role}"
        lines = [header]
        if content or not calls:
            lines.append(content)
        for call in calls:
            name = str(call.get("name", ""))
            call_id = call.get("id")
            if isinstance(call_id, str):
                names[call_id] = name
            arguments = json.dumps(call.get("arguments"), ensure_ascii=False, sort_keys=True)
            lines.append(f"→ {name}({arguments})")
        blocks.append("\n".join(lines))
    return "\n\n".join(blocks)


def _messages(value: object) -> list[Mapping[str, object]]:
    if isinstance(value, str):
        value = json.loads(value)
    if not isinstance(value, list):
        return []
    return [message for message in value if isinstance(message, Mapping)]


# ---------------------------------------------------------------------------------------------


def upgrade() -> None:
    op.add_column("orch_llm_call", sa.Column("prompt", sa.Text(), nullable=True), schema=SCHEMA)

    bind = op.get_bind()
    select = sa.text(
        f"SELECT id, input FROM {SCHEMA}.orch_llm_call WHERE prompt IS NULL LIMIT :limit"  # noqa: S608
    ).columns(id=sa.UUID(), input=postgresql.JSONB())
    update = sa.text(
        f"UPDATE {SCHEMA}.orch_llm_call SET prompt = :prompt WHERE id = :id"  # noqa: S608
    ).bindparams(sa.bindparam("id", type_=sa.UUID()))
    while True:
        rows = bind.execute(select, {"limit": BATCH_SIZE}).all()
        if not rows:
            break
        bind.execute(
            update,
            [{"id": row.id, "prompt": render_prompt(_messages(row.input))} for row in rows],
        )

    op.alter_column("orch_llm_call", "prompt", nullable=False, schema=SCHEMA)


def downgrade() -> None:
    op.drop_column("orch_llm_call", "prompt", schema=SCHEMA)

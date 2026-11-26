"""cria a função personas.f_resultado_entrevista(id) — resultado agregado num round-trip

No Postgres uma "view com argumento" é uma FUNÇÃO (view comum não recebe parâmetro).
`personas.f_resultado_entrevista(p_entrevista_id)` retorna **todo** o resultado da
pesquisa num único JSONB (entrevista + respostas + personas + sínteses + geral),
substituindo as 5 leituras paralelas de `_agregar_resultados` por 1 round-trip.

Contrato do JSONB retornado (chaves):
  entrevista          -> objeto (to_jsonb da linha; NULL se inexistente/soft-deleted)
  respostas           -> array {persona_id,bloco,pergunta,resposta,criado_em,persona_nome}
                         ordenado por (persona_nome, criado_em) — LEFT JOIN em personas
  personas            -> array {id,nome,dados} DISTINTO (dados 1× por persona; não repete)
  sinteses            -> array {bloco,sintese,citacoes}   (citacoes/dados como texto JSON)
  sinteses_perguntas  -> array {bloco,pergunta,sintese}   ordenado por (bloco,criado_em)
  sintese_geral       -> payload (texto JSON) ou NULL

`STABLE`: só lê. Colunas de texto-JSON (`dados`/`citacoes`/`payload`/`roteiro`) voltam
como string JSON e são parseadas na aplicação (mesma semântica de `safe_json_load`).

Revision ID: l2f3a4b5c6d7
Revises: k1f2a3b4c5d6
Create Date: 2026-07-04 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op

from personas_sinteticas_quali.adapters.persistence.sql_functions import (
    F_RESULTADO_ENTREVISTA,
    F_RESULTADO_ENTREVISTA_DROP,
)

revision: str = 'l2f3a4b5c6d7'
down_revision: Union[str, Sequence[str], None] = 'k1f2a3b4c5d6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(F_RESULTADO_ENTREVISTA)


def downgrade() -> None:
    op.execute(F_RESULTADO_ENTREVISTA_DROP)

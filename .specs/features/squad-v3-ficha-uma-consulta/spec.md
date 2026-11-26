# Ficha do squad na v3 em UMA consulta

**Escopo:** Medium — 1 função do backend (`ai_crew/leitura.py`), contrato inalterado.

## Problema

`GET /squad/v3/squads/{slug}` (via gateway `:3000`) leva 1,8–3,2s, medido em 26/09 contra o
RDS dev pela VPN. A busca por slug executa em **0,11ms** no Postgres (`EXPLAIN ANALYZE`); o
tempo é **latência de rede**: ~165ms por ida-e-volta × 6 consultas SEQUENCIAIS em
`leitura.ficha` → `_arestas_do_squad` (identidade+versão, papéis, fases, membros, rubrica,
readout, fallback). Trocar slug por id não muda nenhuma dessas idas-e-voltas — pedido
original descartado com a medição.

## Requisitos

- **FICHA1-01** A ficha do squad sai de UMA consulta SQL (arestas em subconsultas
  `json_agg`/escalares), em vez de 6.
- **FICHA1-02** A resposta é idêntica à atual, campo a campo e na ordem das listas
  (papéis por `ordinal, role_id`; fases por `ordinal, phase_id`; membros por
  `ordinal, e.slug`; rubrica/readout = o primeiro por slug/path).
- **FICHA1-03** A versão vigente continua sendo a de `vigente()` (publicada, senão maior
  `version`); `tenant_id IS NULL` e `archived_at IS NULL` continuam filtrando.
- **FICHA1-04** `model`/`quality_gate_judge_model` continuam fora do `SELECT`.
- **FICHA1-05** Agente, método e dossiê NÃO mudam (fora de escopo).

## Fora de escopo

Overhead fixo por requisição (`pool_pre_ping`, BEGIN/ROLLBACK) — opção 2, não escolhida.

## Critério de aceite

- `test_pg_routes_v3_squads.py` verde (`test_ficha_completa_por_slug` e demais) no Postgres local.
- Paridade: ficha nova == ficha antiga para TODOS os squads compartilhados do RDS dev
  (script só-leitura).
- Consultas por ficha: 6 → 1 (contadas por evento do SQLAlchemy); tempo medido antes/depois.

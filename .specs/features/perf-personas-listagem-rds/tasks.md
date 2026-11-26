# Tasks — perf `/personas/grupos`

> Não iniciar antes da aprovação do usuário. Testes: **pytest** (`pytest.ini` na raiz da app).
> Escopo: caminho completo do request `/personas/grupos`. Alterações em auth/engine são compartilhadas —
> exigem teste de não-regressão. Schema só via **migration Alembic versionada**.

## T1 — Medir o `/grupos` (GRP-01) ⭐ baseline antes/depois
- **What:** Logging de timing (atrás de flag de debug) para auth-lookup e query de grupos; rodar baseline
  contra o RDS dev via VPN com `EXPLAIN ANALYZE`, `COUNT` de personas-com-grupo e RTT base.
- **Where:** `routes/personas.py:51` / `db.listar_grupos` (`db.py:350`); script ad-hoc p/ EXPLAIN/RTT.
- **Depends on:** VPN + SSO AIRA-DEV; `DATABASE_URL` de `dev/aira/app`.
- **Reuses:** `logger` já presente em `db.py`.
- **Done when:** seção *Resultado da Medição* do `spec.md` preenchida (baseline).
- **Tests:** flag desligada não loga.
- **Gate:** números registrados; confirmar peso de RC-A vs RC-B.

## T2 — `listar_grupos` com agregação SQL (GRP-02)
- **What:** Trocar fetch-1-linha-por-persona + agregação Python por `GROUP BY grupo` com
  `array_agg(id)`, `count(*)`, `max(criado_em)`.
- **Where:** `db.py:350` `listar_grupos`.
- **Depends on:** —
- **Reuses:** contrato atual (id/label/description/persona_ids/sample_count/generated_at).
- **Done when:** query retorna 1 linha por grupo; resposta byte-equivalente ao contrato atual.
- **Tests:** pytest comparando saída nova vs atual para o mesmo dataset (incluindo grupos com várias
  personas e `generated_at` = max).
- **Gate:** pytest verde.

## T3 — Cache `sub→user_id` no auth (GRP-03)
- **What:** `cachetools.TTLCache` (TTL ~5min, maxsize ~10k) no `get_current_user_id`; cache-hit não consulta o banco. Adicionar `cachetools>=5.3.0` ao `requirements.txt` (hoje ausente / não instalado).
- **Where:** `auth_dependency.py:21`; `requirements.txt`.
- **Depends on:** —
- **Reuses:** `db.get_user_by_sub`/`upsert_user`.
- **Done when:** `cachetools` no requirements; segundo request do mesmo `sub` (dentro do TTL) não faz round-trip; primeiro acesso ainda upserta.
- **Tests:** pytest hit/miss/TTL/expiração; sem regressão de 401.
- **Gate:** pytest verde; round-trips medidos (T1 antes/depois).

## T4 — Ajuste do engine sob alto RTT (GRP-04)
- **What:** `connect_args` (keepalives + `connect_timeout`), reavaliar `pool_pre_ping` (manter ou trocar
  por `pool_recycle`+keepalives, com base em T1), `statement_timeout` nas leituras curtas.
- **Where:** `database.py:16`.
- **Depends on:** T1 (definir valores).
- **Done when:** menos round-trips de verificação; conexões lentas falham rápido; SSE não cortado.
- **Tests:** smoke local; validar geração SSE não afetada pelo timeout.
- **Gate:** endpoints OK; sem regressão no caminho de geração.

## T5 — (Condicional, default = adiar) Índice `(user_id, grupo)` (GRP-05)
- **What:** Migration Alembic com índice composto. **Decisão atual: não criar.** Só executar se T1
  mostrar nó Sort/Seq Scan >25% do tempo da query OU usuário com milhares de personas.
- **Where:** `alembic/versions/*`, `models.py`.
- **Depends on:** T1.
- **Done when:** (se acionado) índice criado; EXPLAIN usa o índice.
- **Tests:** `alembic upgrade head` ok.
- **Gate:** só executa se os critérios do GRP-05 baterem; senão adiar em STATE.md.

---

### Ordem sugerida
`T1` (baseline) → `T2`, `T3`, `T4` em paralelo → re-medir com T1 → `T5` (se justificado).

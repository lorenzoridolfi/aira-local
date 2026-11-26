# Sessões do AI Squad no tenant REAL do token — Tasks

**Status**: **T0–T6 EXECUTADAS** + a MR para `develop` de T7 (02–03/09/2026). Falta a MR
`develop → homolog`, a EXECUÇÃO do runbook (só após o deploy) e T8.
**Branch**: `fix/squad-tenant-real-do-token`, 3 commits.
**MR → develop**: https://gitlab.mjv.com.br/mjv-aira/aira-plataform/-/merge_requests/429 (aberta)

## Resultado medido de T0–T5

| Gate | Baseline (T0) | Depois (T5) | Veredito |
|---|---|---|---|
| default (`pytest tests`) | 2 failed · 1366 passed · 283 skipped | 2 failed · **1372 passed** · 286 skipped | as 2 falhas são as MESMAS de T0 (`test_config_ancoras`, ambientais); +6 testes |
| `-m pg` | 59 failed · 225 passed | 59 failed · **228 passed** | lista de `FAILED` **idêntica** linha a linha (`diff` limpo); +3 testes |
| `ruff check src` | limpo | limpo | — |

⚠ Uma terceira falha apareceu em UMA das rodadas do gate default:
`test_trace_parallel_ratio.py::test_session_wall_time_drops_with_workers`. É teste de
wall-clock (mede ganho de paralelismo) e passa isolado e nas demais rodadas — instabilidade de
carga da máquina, não regressão: nada nesta entrega toca o runner.

As 59 falhas do `-m pg` se concentram em 6 arquivos (`test_pg_corpus_paridade` 25,
`test_api_flow` 13, `test_pg_loader` 9, `test_pg_corpus_ingest` 6, `test_pg_store_corpus` 3,
`test_create_idempotency` 3) e são **pré-existentes**; nenhum arquivo de tenant está entre eles.

⚠ A working tree tem alterações de OUTRA frente (`package.json` modificado,
`.specs/features/codebuild-subnet-esgotada/`, `scripts/dev/ci-subnet-headroom.mjs`). Nenhum
commit desta entrega toca esses caminhos — `git add` sempre por arquivo nomeado, nunca `-A`.

## Comandos de gate (a medir em T0, não copiar)

```bash
# Gate default (ruff + pytest, sem banco)
pnpm --filter api-ai-squad test

# Gate -m pg (exige Postgres local descartável; o secret vence a env, por isso o ponteiro zerado)
cd apps/api-ai-squad && AWS_SECRET_ARN= AWS_SECRET_NAME= \
  AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test \
  .venv/bin/pytest -m pg -q
```

Baselines conhecidas (memória, a CONFIRMAR em T0): gate default ≈ `1343 passed`, 2 falhas
ambientais (31/08); gate `-m pg` com **59 falhas pré-existentes**. O que vale é o número medido
em T0 — é contra ele que T5 compara.

## Execution Plan

| Fase | Tasks | Ordem |
|---|---|---|
| 0 — Linha de base | T0 | sequencial |
| 1 — Borda e consultas | T1, T2 | T2 depois de T1 (o Protocol muda em T1) |
| 2 — Coluna | T3 | depois de T1 |
| 3 — Suíte | T4 | depois de T1–T3 |
| 4 — Gates | T5 | depois de T4 |
| 5 — Entrega e dado | T6, T7 | sequencial; o runbook roda **depois** do deploy |
| 6 — Fechamento | T8 | por último |

---

## Task Breakdown

### T0: Fixar a linha de base dos dois gates neste checkout

**What**: rodar os dois gates ANTES de qualquer edição e salvar a lista de `FAILED`.
**Where**: `apps/api-ai-squad/`; saídas em `$SCRATCHPAD/baseline-default.txt` e
`$SCRATCHPAD/baseline-pg.txt`.
**Depends on**: —

**Done when**:
- [x] `.venv` do serviço existe e o gate default roda até o fim; contagem anotada
- [x] Gate `-m pg` roda com Postgres local descartável; lista de `FAILED` salva
- [x] Se o `-m pg` não subir nesta máquina (sem Postgres local), **registrar isso** e seguir com
      o gate default como único portão — sem inventar que a suíte passou

**Gate**: nenhum (é a medição).

---

### T1: `src/tenant.py` — resolução híbrida, sem tenant de bypass

**What**: trocar a máquina de decisão pela do design (`spec.md` §Design).
**Where**: `apps/api-ai-squad/src/tenant.py`
**Reuses**: `api-personas-sinteticas-quali/.../adapters/http/auth.py:74-133` (mesmo desenho, já em
produção)
**Requisitos**: SQTR-01, SQTR-02, SQTR-04, SQTR-05, SQTR-08

**Done when**:
- [x] `DEFAULT_DEV_TENANT_ID` **removida** do módulo; nasce no lugar `_TENANT_DE_BYPASS` usada só
      para REJEITAR (SQTR-05), com comentário dizendo que ela nunca é retornada
- [x] Ramo não-MJV: lê `x-tenant-id`, **não** chama o directory (nem uma vez)
- [x] Ramo MJV: `x-customer-id` → `customer_default_mjv` → `x-tenant-id` → 401
- [x] `x-tenant-id` ausente **ou** igual ao tenant de bypass → 401 `"Tenant não determinado"`
- [x] `x-user-sub` ausente → 401 com o texto de hoje, inalterado
- [x] `mjv-member` não atribuído → 403 com o texto de hoje, inalterado
- [x] `OperationalError` → 503 com `MSG_SERVICO_INDISPONIVEL`, inalterada
- [x] O docstring do módulo é reescrito: a nota "**Não** honra o `x-tenant-id` do gateway"
      passou a ser MENTIRA e é exatamente o tipo de comentário que induz o próximo leitor ao erro
- [x] Testes novos em `tests/test_tenant_resolucao.py`: não-MJV pelo claim com
      `chamadas == 0` · MJV sem customer e sem atribuição cai no claim · claim vazio → 401 ·
      claim = `0000…` → 401 · varredura dos 6 ramos afirmando que nenhum devolve `0000…`

**Gate**: `pnpm --filter api-ai-squad test` — baseline de T0 **+5**, zero falhas novas.

---

### T2: `src/user_directory.py` — casar por `public.users.id`

**What**: `mjv_user_id = CAST(:sub AS uuid)` nas duas consultas MJV; remover
`tenant_do_usuario` do adapter **e** do Protocol em `tenant.py`.
**Where**: `apps/api-ai-squad/src/user_directory.py`, `src/tenant.py` (Protocol)
**Reuses**: `api-personas.../adapters/persistence/user_directory.py:40-90`
**Depends on**: T1
**Requisitos**: SQTR-03

**Done when**:
- [x] `mjv_atribuido`: `SELECT 1 FROM public.mjv_customer_assignments WHERE mjv_user_id =
      CAST(:sub AS uuid) AND customer_id = CAST(:customer AS uuid) LIMIT 1` — sem JOIN
- [x] `customer_default_mjv`: mesmo predicado + `ORDER BY assigned_at DESC LIMIT 1`
- [x] `tenant_do_usuario` some do adapter e do `Protocol UserDirectory`
- [x] O `except Exception` largo e o retorno `None`/`False` FICAM (é o que preserva o 503 opaco
      em vez de 500 com stack) — e o docstring diz por quê
- [x] O aviso de topo sobre `keycloak_id == sub` é corrigido: ele afirma hoje o oposto do fato
- [x] `grep -rn keycloak_id apps/api-ai-squad/src` sem saída
- [x] Testes `-m pg` em `tests/test_pg_user_directory.py` reescritos: atribuição existe → `True` ·
      não existe → `False` · `sub` malformado → `False` (não exceção) · default pega o
      `assigned_at` mais recente. Os testes de `tenant_do_usuario` são REMOVIDOS junto do método

**Gate**: `-m pg` com a mesma lista de `FAILED` de T0 (a contagem de `passed` muda: sai o que
testava `tenant_do_usuario`).

---

### T3: `models.py` + migration `f6a7b8c9d0e1` — sem `server_default`

**What**: remover o `server_default` de `crew.sessions.tenant_id`.
**Where**: `apps/api-ai-squad/src/models.py`,
`apps/api-ai-squad/alembic/versions/f6a7b8c9d0e1_sessions_tenant_id_sem_default.py`
**Depends on**: T1
**Requisitos**: SQTR-06

**Done when**:
- [x] `DEFAULT_DEV_TENANT_ID` sai de `models.py`; a coluna fica `Text, nullable=False, index=True`
- [x] Migration com `down_revision = "8b1e4c9a2d70"` e o mesmo fail-loud de `CREW_DB_SCHEMA` das
      5 anteriores; `upgrade` = `ALTER COLUMN tenant_id DROP DEFAULT`; `downgrade` recoloca o
      default histórico (a migration **não** toca dado — ver T6)
      ⚠ CORRIGIDO NA EXECUÇÃO: a task dizia `e5f6a7b8c9d0` (a revisão que criou a coluna), mas
      o head real é `8b1e4c9a2d70` — depois da 5ª entraram `707c3224e148` e `8b1e4c9a2d70`, do
      schema `ai_crew`. Encadear na revisão temática criou uma SEGUNDA CABEÇA e derrubou as
      277 preparações de banco do gate `-m pg` com "Multiple head revisions are present"
- [x] Teste de metadata (gate default): coluna existe, `NOT NULL`, indexada, `server_default is
      None`
- [x] Teste `-m pg`: depois do `upgrade`, `INSERT` sem `tenant_id` **falha** (`NotNullViolation`);
      `downgrade` devolve o default
- [x] `tests/test_pg_tenant_migration.py` atualizado — ele afirma hoje o backfill pelo default

**Gate**: default (metadata) + `-m pg` (migration) sem regressão contra T0.

---

### T4: Alinhar a suíte existente e os comentários que viraram mentira

**What**: varrer o que afirmava o comportamento antigo.
**Where**: `tests/test_tenant_resolucao.py`, `tests/test_routes_sessions_tenant.py`,
`tests/test_pg_store_tenant.py`, `tests/v2/test_v2_tenant.py`, `apps/api-ai-squad/README.md`
**Depends on**: T1, T2, T3
**Requisitos**: SQTR-08, SQTR-09

**Done when**:
- [x] Todo teste que hoje monta request só com `x-user-sub` e espera 200 passa a mandar
      `x-tenant-id` (o header virou obrigatório para o ramo não-MJV)
- [x] Os 2 testes que **fixavam** o tenant de dev (`…cai_no_tenant_de_dev`) são removidos, e no
      lugar entra o teste de SQTR-04
- [x] Nenhum `grep -rn "DEFAULT_DEV_TENANT_ID" apps/api-ai-squad/src` sobra
- [x] `git diff --stat` NÃO lista `apps/web/` (SQTR-09)

**Gate**: os dois gates, comparados com T0.

---

### T5: Fechar os dois gates

**What**: rodar de novo e comparar linha a linha com as baselines de T0.
**Depends on**: T4

**Done when**:
- [x] Gate default: zero falhas novas; delta de `passed` explicado teste a teste
- [x] Gate `-m pg`: a lista de `FAILED` é **igual** à de T0 (nem uma a mais)
- [x] `ruff check src` limpo (ele roda antes da suíte e reprova o gate)

---

### T6: Runbook do backfill (SQTR-07) — documento, execução só após o deploy

**What**: escrever `runbook-backfill.md` com verificação antes/depois e rollback.
**Where**: `.specs/features/squad-sessoes-tenant-real-do-token/runbook-backfill.md`
**Depends on**: T5
**Requisitos**: SQTR-07

**Done when**:
- [x] Consulta de verificação ANTES (`SELECT tenant_id, count(*) FROM crew.sessions GROUP BY 1`)
      com o resultado esperado (`…0000: 36`)
- [x] O `UPDATE` exato, com `WHERE tenant_id = '00000000-0000-0000-0000-000000000000'`
- [x] Consulta DEPOIS e o rollback exato (`UPDATE` inverso, válido só enquanto nenhuma sessão
      nova tiver nascido no tenant destino)
- [x] A ordem no tempo escrita explicitamente: **deploy da imagem corrigida → `UPDATE`**, e o
      porquê (as duas ordens abrem a mesma janela de tela vazia; o que importa é o intervalo)
- [x] O UUID de destino aparece com o NOME do tenant ao lado, e uma linha dizendo que ele é
      específico do banco de dev

**Gate**: nenhum (documento). ⚠ **A execução do `UPDATE` é escrita no RDS e será confirmada com o
usuário no momento de rodar** — não roda dentro desta task.

---

### T7: MRs

**What**: `fix/squad-tenant-real-do-token` → `develop`, e `develop` → `homolog` (o merge desta
segunda **é** o deploy: os 6 pipelines disparam de `homolog`).
**Depends on**: T6

**Done when**:
- [ ] Commits atômicos, nenhum tocando `package.json` nem a spec de outra frente
- [ ] Descrição da MR com o diagnóstico medido (as 4 linhas de número) e o link da spec
- [ ] MR develop→homolog aberta em seguida, com o runbook citado como passo pós-merge
- [x] MR → `develop`: **!429** — https://gitlab.mjv.com.br/mjv-aira/aira-plataform/-/merge_requests/429
- [ ] MR `develop` → `homolog`: A ABRIR (o merge dela **é** o deploy)

---

### T8: Fechamento

**What**: `SUMMARY.md` da feature, decisões no `STATE.md`, e memória atualizada.
**Depends on**: T7

**Done when**:
- [ ] `SUMMARY.md` com o que entrou, os números dos gates e o que ficou pendente
- [ ] `.specs/project/STATE.md` recebe D-1..D-5
- [ ] Memória: nova nota de projeto para esta entrega e atualização de
      `project_personas_identidade_via_jwt` (o "mesmo defeito de classe no api-ai-squad" deixa de
      ser pendência solta)
- [ ] UAT (`uat.md` da feature anterior, cenários C1–C4) — executável só com duas contas em
      tenants distintos; se não houver, **registrar como não executada**, não improvisar

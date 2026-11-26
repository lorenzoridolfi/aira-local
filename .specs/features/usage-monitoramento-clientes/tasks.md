# Monitoramento de uso por cliente (tab=usage) — Tasks

**Design**: `.specs/features/usage-monitoramento-clientes/design.md`
**Spec**: `.specs/features/usage-monitoramento-clientes/spec.md`
**Status**: Done (código completo; gates verdes — falta só UAT manual de T11)

> **Resultado da execução (2026-06-03):** T1–T11 implementadas. api-app: 398/398 unit, 14/14 e2e (inclui `usage` 403/200/422). web: typecheck exit 0. Pendente: UAT manual da tab usage logado como mjv-admin (precisa gateway+auth+DB). Ajuste de contrato: validação de query inválida retorna **422** (ValidationError do domínio), não 400.

---

## Test matrix (inferido — não há `.specs/codebase/TESTING.md`)

| Camada | Tipo de teste | Padrão no repo |
| --- | --- | --- |
| Tipos/interfaces puras (domain entity, repo interface, DTO) | none | só typecheck |
| Funções puras (mock generator, `applyUsageQuery`) | unit (vitest) | co-locado `*.spec.ts` |
| Use-case (application) | unit (vitest) com fake repo | `application/**/__tests__/*.usecase.spec.ts` |
| Prisma repository | none (DB-bound) | repos não têm unit no repo; lógica testável extraída p/ funções puras |
| Rota/controller (auth) | e2e (vitest) | `test/e2e/admin-guards.e2e.spec.ts` |
| Frontend (hook/UI) | none | sem padrão de unit no `web`; validar via UAT manual |

**Gate Check Commands** (executar dentro de `apps/api-app`, exceto frontend):

- **quick**: `pnpm typecheck && pnpm test`
- **e2e**: `pnpm test:e2e`
- **build (frontend)**: em `apps/web`, `pnpm typecheck` (e UAT manual no Execute)

---

## Execution Plan

### Phase 1: Domain types (sequencial)
```
T1 → T2
```

### Phase 2: Lógica pura + use-case (paralelo)
```
T1 ─┬→ T3 [P]
    └→ T4 [P]
T2 ──→ T5 [P]
```

### Phase 3: Infra (sequencial)
```
T1,T2,T3,T4 → T6
```

### Phase 4: Presentation + wiring (sequencial; T7 paraleliza com Phase 2/3)
```
T7 [P] (independente)
T5,T6,T7 → T8
```

### Phase 5: Frontend (sequencial)
```
T9 [P] → T10 → T11   (T11 precisa de T8 deployado p/ UAT)
```

---

## Task Breakdown

### T1: Criar read model `TenantUsageRowProps`

**What**: Interface do read model de uso por cliente (campos reais + mock), espelhando `TenantUsageRow` do frontend.
**Where**: `apps/api-app/src/domain/tenant-usage/tenant-usage-row.entity.ts`
**Depends on**: None
**Reuses**: `CustomerStatus` de `domain/customer/customer-account.entity.ts` (referência de status); shape de `apps/web/src/mocks/tenants-usage-mock-data.ts:5-46`
**Requirement**: USAGE-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `TenantUsageRowProps` exportada com TODOS os campos do design (reais + mock), incluindo `TenantUsageTokenBreakdown` e o union de `payment_status`/`paused_reason`.
- [ ] Tipo `TenantStatus = 'ativo'|'trial'|'pausado'` definido/reusado.
- [ ] `pnpm typecheck` sem erros.

**Tests**: none · **Gate**: quick (typecheck)
**Verify**: `pnpm typecheck` passa.

---

### T2: Criar contrato do repositório paginado

**What**: Interface `TenantUsageRepository` + `TenantUsageQuery` + `PaginatedResult` + token `TENANT_USAGE_REPOSITORY`.
**Where**: `apps/api-app/src/domain/tenant-usage/tenant-usage.repository.ts`
**Depends on**: T1
**Reuses**: padrão `PaginatedResult<T>` e Symbol token de `domain/workspace/workspace.repository.ts`
**Requirement**: USAGE-01, USAGE-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `TenantUsageQuery { page; limit; status?; search?; sort?; dir; onlyIssues }` definido conforme design.
- [ ] `findUsage(query): Promise<PaginatedResult<TenantUsageRowProps>>` declarado.
- [ ] `export const TENANT_USAGE_REPOSITORY = Symbol('TenantUsageRepository')`.
- [ ] `pnpm typecheck` sem erros.

**Tests**: none · **Gate**: quick (typecheck)
**Verify**: `pnpm typecheck` passa.

---

### T3: Gerador de mock determinístico + teste [P]

**What**: Função pura `buildMockUsageFields(seed)` que preenche os campos sem origem no Prisma de forma determinística (seed = hash do `tenant_id`), com invariantes coerentes.
**Where**: `apps/api-app/src/infrastructure/persistence/tenant-usage.mock.ts` (+ `tenant-usage.mock.spec.ts`)
**Depends on**: T1
**Reuses**: `node:crypto` (hash); tipos de T1
**Requirement**: USAGE-05, USAGE-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Arquivo com cabeçalho `// @mock — remove when real usage data is persisted`.
- [ ] `buildMockUsageFields` não usa `Math.random` nem `Date.now` (determinístico).
- [ ] Invariantes garantidas: `margin_brl === mrr_brl - ai_cost_brl`; `ai_tokens_consumed <= ai_tokens_limit` quando `limit>0`; soma de `ai_tokens_breakdown === ai_tokens_consumed`; `storage_used_gb <= storage_limit_gb` quando `limit>0`; `payment_status`/`health_score` coerentes com `status` (pausado→overdue/health baixo, trial→trial).
- [ ] Teste unit cobre: determinismo (mesmo `tenantId` → mesmos valores em 2 chamadas) + cada invariante acima.
- [ ] Gate quick passa: `pnpm typecheck && pnpm test`.
- [ ] Test count: novos testes do mock passam (sem deletar testes existentes).

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm test` → suite `tenant-usage.mock` verde.

---

### T4: Helper puro `applyUsageQuery` + teste [P]

**What**: Função pura que, dado `TenantUsageRowProps[]` já montado (reais+mock), aplica `onlyIssues` (filtro), ordenação (`sort`/`dir`) e paginação (`skip/take`), retornando `{ data, total }`.
**Where**: `apps/api-app/src/infrastructure/persistence/tenant-usage.query.ts` (+ `tenant-usage.query.spec.ts`)
**Depends on**: T1
**Reuses**: tipos de T1/T2; regra `onlyIssues` de `UsoGlobalView.tsx:62-68`
**Requirement**: USAGE-07, USAGE-08

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `applyUsageQuery(rows, query): { data; total }` — `total` reflete o conjunto pós-`onlyIssues`, antes do slice.
- [ ] `onlyIssues`: inadimplência (pausado+paused_reason) || margem negativa fora de trial || payment overdue/card_declined.
- [ ] Ordenação por `health_score|ai_cost_brl|margin_brl` asc/desc estável; default `createdAt desc` quando sem `sort`.
- [ ] Paginação `skip=(page-1)*limit`, `take=limit`; `page` além do total → `data: []`, `total` correto.
- [ ] Teste unit cobre: onlyIssues, cada chave de sort+dir, paginação (página cheia, última parcial, página fora do range).
- [ ] Gate quick passa.
- [ ] Test count: novos testes passam (sem deleções).

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm test` → suite `tenant-usage.query` verde.

---

### T5: Use-case `ListTenantUsageUseCase` + teste [P]

**What**: Use-case que recebe a query, chama `repo.findUsage` e devolve `{ data, total, page, limit }`.
**Where**: `apps/api-app/src/application/tenant-usage/list-tenant-usage.usecase.ts` (+ `__tests__/list-tenant-usage.usecase.spec.ts`)
**Depends on**: T2
**Reuses**: padrão de `application/workspace/list-workspaces.usecase.ts`
**Requirement**: USAGE-01, USAGE-02

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `execute(input)` injeta `TENANT_USAGE_REPOSITORY` via `@Inject`, repassa a query e monta o envelope com `page`/`limit` ecoados.
- [ ] Teste unit com fake repo confirma passthrough da query + shape do envelope.
- [ ] Gate quick passa.
- [ ] Test count: novo teste passa (sem deleções).

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm test` → suite do use-case verde.

---

### T6: Repositório Prisma `PrismaTenantUsageRepository`

**What**: Implementação que busca tenants (status/search no `where`), agrega `_count.users/workspaces` + `plan`, mapeia campos reais, aplica `buildMockUsageFields` (T3) e `applyUsageQuery` (T4), e calcula `total`.
**Where**: `apps/api-app/src/infrastructure/persistence/prisma-tenant-usage.repository.ts`
**Depends on**: T1, T2, T3, T4
**Reuses**: include de `prisma-customer.repository.ts:13-19`; `PrismaService`
**Requirement**: USAGE-01, USAGE-02, USAGE-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `where`: status mapeado (`ativo→active|trial→trial|pausado→disabled`); `search` → `name: { contains, mode: 'insensitive' }`.
- [ ] `findMany` com `include: { _count: { select: { users: true, workspaces: true } }, plan: { select: { seats, storageGb, tokens } } }` (sem skip/take aqui).
- [ ] Mapeia reais + defaults seguros (`seats_limit ?? 10`, `ai_tokens_limit ?? 0`, `storage_limit_gb ?? 0`) e mescla com `buildMockUsageFields`.
- [ ] Resultado passa por `applyUsageQuery` p/ onlyIssues/sort/slice; retorna `{ data, total }`.
- [ ] `pnpm typecheck` sem erros (Prisma client conhece `_count.workspaces`).

**Tests**: none (DB-bound; lógica coberta por T3/T4; rota por T8) · **Gate**: quick (typecheck)
**Verify**: `pnpm typecheck` passa; revisão confirma uso de T3+T4.

---

### T7: DTO de query `ListTenantUsageSchema` [P]

**What**: Schema Zod de validação da query (`page/limit/status/search/sort/dir/onlyIssues`), `limit` default **10**.
**Where**: `apps/api-app/src/presentation/admin/customers/dto/list-tenant-usage.dto.ts`
**Depends on**: None
**Reuses**: estrutura de `presentation/workspaces/dto/list-workspaces.dto.ts`
**Requirement**: USAGE-08

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Schema conforme design (`limit.default(10).max(100)`, enums de status/sort/dir, `onlyIssues` coerce boolean).
- [ ] `ListTenantUsageDto = z.infer<...>` exportado.
- [ ] `pnpm typecheck` sem erros.

**Tests**: none · **Gate**: quick (typecheck)
**Verify**: `pnpm typecheck` passa.

---

### T8: Rota `GET /admin/customers/usage` + wiring + e2e

**What**: Adicionar `@Get('usage') @Roles('mjv-admin')` ao `CustomersController` (parse Zod do T7 → `ValidationError` em falha), registrar `ListTenantUsageUseCase` no `CustomersModule` e `TENANT_USAGE_REPOSITORY → PrismaTenantUsageRepository` no `PersistenceModule`; teste e2e de guard.
**Where**: `customers.controller.ts`, `customers.module.ts`, `infrastructure/persistence/persistence.module.ts` (modify) + `test/e2e/...` (estender `admin-guards.e2e.spec.ts` ou novo spec)
**Depends on**: T5, T6, T7
**Reuses**: `RolesGuard`/`@Roles`, `ValidationError`, padrão `@Query` de `workspaces.controller.ts`, padrão de `admin-guards.e2e.spec.ts`
**Requirement**: USAGE-01, USAGE-02, USAGE-04, USAGE-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `@Get('usage')` retorna `{ data, total, page, limit }`; query inválida → 400 (`ValidationError`).
- [ ] `@Roles('mjv-admin')` aplicado; sem `:id` conflitante.
- [ ] Providers registrados (use-case no módulo; repo no PersistenceModule providers+exports).
- [ ] e2e: `GET /admin/customers/usage` → 403 sem `mjv-admin`; 200 com `mjv-admin`.
- [ ] Gate e2e passa: `pnpm test:e2e`.
- [ ] Test count: novos e2e passam (sem deleções).

**Tests**: e2e · **Gate**: e2e
**Verify**: `pnpm test:e2e` verde; `curl` autenticado em `/app/admin/customers/usage?page=1` retorna 10 itens + `total`.
**Commit**: `feat(api-app): endpoint paginado de uso por cliente (admin/customers/usage)`

---

### T9: Extrair tipo `TenantUsageRow` do mock (frontend) [P]

**What**: Mover `TenantUsageRow`/`TokenBreakdownByTool`/`PaymentStatus` para um módulo de tipos; `MOCK_TENANTS_USAGE` importa o tipo (deixa de ser a fonte do tipo).
**Where**: `apps/web/src/features/admin/types/tenant-usage.ts` (novo) + ajustar imports em `tenants-usage-mock-data.ts`, `use-uso-global.ts`, `UsageTable.tsx`
**Depends on**: None
**Reuses**: definição atual em `mocks/tenants-usage-mock-data.ts:5-46`
**Requirement**: USAGE-09

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Tipo num módulo dedicado; consumidores importam de lá.
- [ ] `pnpm typecheck` (web) sem erros; sem import circular.

**Tests**: none · **Gate**: build (typecheck web)
**Verify**: `pnpm --dir apps/web typecheck` passa.

---

### T10: Reescrever `useTenantsUsage` para consumir o endpoint

**What**: Hook passa a receber `{ page, limit, status, search, sort, dir, onlyIssues }` e fazer `apiFetch<{ data; total; page; limit }>('/app/admin/customers/usage?...')` com token; mantém retorno `{ data, total, loading, error }`.
**Where**: `apps/web/src/features/admin/hooks/use-uso-global.ts` (modify `useTenantsUsage`)
**Depends on**: T9
**Reuses**: `apiFetch` (`lib/api.ts`), `useAuth`, padrão de erro/toast de `TenantsProvider.tsx`
**Requirement**: USAGE-09, USAGE-10

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `useTenantsUsage` não lê mais `useTenants`/`MOCK_TENANTS_USAGE`.
- [ ] Query string omite `status` quando `'all'` e `search` vazio; `onlyIssues=false` omitido.
- [ ] Estado de erro tratado (toast).
- [ ] **USAGE-11**: gate de role — só faz fetch quando `accessToken` E `useIsMjvAdmin()`; senão estado vazio (`data:[]`, `total:0`, `loading:false`) sem chamar o endpoint. (Página aberta = mount condicional da `UsoGlobalView` em `SettingsView`.)
- [ ] `pnpm --dir apps/web typecheck` sem erros.

**Tests**: none · **Gate**: build (typecheck web)
**Verify**: typecheck passa; (UAT no Execute confirma fetch real).

---

### T11: Mover filtros/sort/paginação p/ server-side na UI

**What**: `UsoGlobalView` deixa de filtrar/ordenar client-side; passa filtros como query ao hook, controla `page` e `sort/dir`, e a `UsageTable` notifica sort + exibe paginador (página atual de N).
**Where**: `UsoGlobalView.tsx`, `UsageTable.tsx` (modify)
**Depends on**: T10 (código); T8 (endpoint vivo, para UAT)
**Reuses**: `UsageFilters` atual; `UsageTable` (mudar sort local → callback)
**Requirement**: USAGE-10

**Tools**: MCP: NONE · Skill: `frontend-blueprint` (opcional, p/ paginador) · `aira-ux-writing` (microcopy PT-BR do paginador)

**Done when**:
- [ ] Remoção do `useMemo` de `filtered`/sort client-side; controles disparam refetch.
- [ ] Paginador renderiza e navega (page 1↔2) refazendo a requisição.
- [ ] `status='all'` e busca vazia funcionam; estado de loading/empty/erro ok.
- [ ] `pnpm --dir apps/web typecheck` sem erros.
- [ ] UAT: logado como `mjv-admin`, tab usage mostra 10 clientes da API e pagina (aba Network confirma).

**Tests**: none (UAT manual) · **Gate**: build (typecheck web) + UAT
**Verify**: UAT conforme spec P2 Independent Test.
**Commit**: `feat(web): tab usage consome endpoint paginado de uso (server-side filtros/sort)`

---

## Parallel Execution Map
```
Phase 1:  T1 → T2
Phase 2:  ├─ T3 [P] (dep T1)
          ├─ T4 [P] (dep T1)
          └─ T5 [P] (dep T2)
          (T7 [P] pode rodar aqui também — dep None)
Phase 3:  T6 (dep T1,T2,T3,T4)
Phase 4:  T8 (dep T5,T6,T7)
Phase 5:  T9 [P] → T10 → T11 (UAT após T8)
```

---

## Check 1 — Task Granularity

| Task | Escopo | Status |
| --- | --- | --- |
| T1 | 1 interface | ✅ |
| T2 | 1 interface + token | ✅ |
| T3 | 1 função pura + teste | ✅ |
| T4 | 1 função pura + teste | ✅ |
| T5 | 1 use-case + teste | ✅ |
| T6 | 1 repo | ✅ |
| T7 | 1 DTO | ✅ |
| T8 | 1 rota + wiring coeso + e2e (merge-forward) | ✅ |
| T9 | 1 extração de tipo | ✅ |
| T10 | 1 hook | ✅ |
| T11 | 1 view + tabela (coeso: server-side) | ⚠️ 2 arquivos coesos — OK |

---

## Check 2 — Diagram ↔ Definition Cross-Check

| Task | Depends on (corpo) | Diagrama | Status |
| --- | --- | --- | --- |
| T1 | None | raiz | ✅ |
| T2 | T1 | T1→T2 | ✅ |
| T3 | T1 | T1→T3 | ✅ |
| T4 | T1 | T1→T4 | ✅ |
| T5 | T2 | T2→T5 | ✅ |
| T6 | T1,T2,T3,T4 | →T6 | ✅ |
| T7 | None | [P] solto | ✅ |
| T8 | T5,T6,T7 | →T8 | ✅ |
| T9 | None | raiz Phase 5 | ✅ |
| T10 | T9 | T9→T10 | ✅ |
| T11 | T10 (+T8 p/ UAT) | T10→T11 | ✅ |

`[P]` em T3/T4/T5/T7 não dependem entre si. ✅

---

## Check 3 — Test Co-location Validation

| Task | Camada | Matriz exige | Task diz | Status |
| --- | --- | --- | --- | --- |
| T1 | tipo puro | none | none | ✅ |
| T2 | tipo puro | none | none | ✅ |
| T3 | função pura | unit | unit | ✅ |
| T4 | função pura | unit | unit | ✅ |
| T5 | use-case | unit | unit | ✅ |
| T6 | prisma repo | none (DB-bound) | none | ✅ |
| T7 | DTO | none | none | ✅ |
| T8 | rota/controller | e2e | e2e | ✅ |
| T9 | tipo (web) | none | none | ✅ |
| T10 | hook (web) | none | none | ✅ |
| T11 | UI (web) | none (UAT) | none | ✅ |

Nenhuma violação. A lógica não-trivial do repo (T6) foi extraída p/ T3+T4 (puras, unit) para não ficar código não verificado.

---

## Requirement Traceability (atualizado)

| ID | Story | Tasks | Status |
| --- | --- | --- | --- |
| USAGE-01 | P1 listar paginado | T2,T5,T6,T8 | In Tasks |
| USAGE-02 | P1 paginação offset | T5,T6,T8 | In Tasks |
| USAGE-03 | P1 shape completo | T1,T6 | In Tasks |
| USAGE-04 | P1 403 sem role | T8 | In Tasks |
| USAGE-05 | P1 mock determinístico | T3,T8 | In Tasks |
| USAGE-06 | P1 invariantes mock | T3 | In Tasks |
| USAGE-07 | P1 filtros server-side | T2,T4 | In Tasks |
| USAGE-08 | P1 busca/sort/validação | T4,T7 | In Tasks |
| USAGE-09 | P2 frontend consome | T9,T10 | In Tasks |
| USAGE-10 | P2 paginação UI | T10,T11 | In Tasks |

**Coverage:** 10/10 mapeados a tasks. ✅

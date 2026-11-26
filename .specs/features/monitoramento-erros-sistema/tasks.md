# Endpoint paginado de Erros de sistema — Tasks

**Design**: `.specs/features/monitoramento-erros-sistema/design.md`
**Spec**: `.specs/features/monitoramento-erros-sistema/spec.md`
**Status**: **Done ✅** (T1–T8, backend + frontend)

> **Resultado do Execute (2026-06-03, branch `feat/system-errors-paginated`):** T1–T8 implementadas. 8 commits atômicos (`8c8e1d3`…`d7ce117`). Gates backend: **unit 418** (baseline 398 + 20), **e2e 40** (+7 da rota), **build** limpo. Gate frontend: **typecheck** limpo, **test 175** (30 arquivos) verdes. 0 SPEC_DEVIATION (convenção `page`/`limit` já fixada no design). WIP de outras features no working tree não foi tocado.
> - **T1–T7 (backend):** clone fiel do audit-events.
> - **T8 (frontend):** novo hook `use-system-errors.ts` (`useFailingJobs` API-conectado, mapeia camelCase→snake_case na borda); `JobsFeed`/`FullListDrawer` repontados pra ele (mesmo padrão do `use-global-audit.ts`). O `useFailingJobs` mockado em `use-dashboard.ts` ficou intocado (precedent do audit P2). Sem teste de hook — segue a convenção do repo (`use-global-audit.ts` também não tem).

> **Convenção (de context.md §1):** `page`/`limit` → `{ data, total, page, limit }` — espelha o **código shippado** do audit-events (não o `pageSize`/`items`/`totalPages` do design antigo dele). `totalPages` derivado no front. Esta feature é um **clone 1:1** do audit-events, trocando `AuditEvent`→`SystemError`, `audit-events`→`system-errors` e os campos.
>
> **Escopo:** P1 = backend (T1–T7). P2 = frontend (T8), opcional/PR separado.

---

## Test Coverage Matrix (inline — não há `.specs/codebase/TESTING.md`)

| Code layer | Test type | Justificativa |
|---|---|---|
| Domain type (`system-error.ts`) | none | Apenas tipos — sem lógica executável |
| Domain port (`system-error.repository.ts`) | none | Interface + token DI — sem lógica |
| Infra repo (`mock-system-error.repository.ts`) | unit | Tem lógica (slice/ordenação/total) — testar `findErrors` |
| Application use case (`list-system-errors.usecase.ts`) | unit | Tem lógica (passagem de params, envelope) — testar `execute` |
| Presentation DTO (`list-system-errors.dto.ts`) | unit | Tem lógica (coerção, defaults, bounds) — testar o schema Zod |
| Presentation controller (`system-errors.controller.ts`) | unit | Autorização (RolesGuard) + validação (safeParse→ValidationError) + delegação |
| Module wiring + `app.module.ts` | e2e | Rota só roda após wiring — happy-path + 403 via harness e2e |

**Gate Check Commands** (workspace `api-app`):

| Gate | Comando |
|---|---|
| quick (unit) | `pnpm --filter api-app test` |
| full (unit + e2e) | `pnpm --filter api-app test && pnpm --filter api-app test:e2e` |
| build | `pnpm --filter api-app build` |

**Baseline (não regredir):** api-app unit + e2e verdes incluindo as suites de `audit-events` (clone). `typecheck`/`lint` vermelhos no baseline — **não** são gate (STATE.md D-ARP-02).

**Parallelism Assessment:** vitest, um `.spec.ts` por unidade, sem estado mutável compartilhado → **Parallel-Safe: Yes** para unit. E2e (T7) é sequencial (boota AppModule, único).

---

## Execution Plan

### Phase 1 — Foundation (Sequential)
```
T1 (tipo) ──→ T2 (porta)
```

### Phase 2 — Core (Parallel OK, após T2)
```
        ┌──→ T3 [P] (mock repo)
T2 ─────┼──→ T4 [P] (use case)
        └──→ T5 [P] (DTO query) — sem dep real (só zod)
```

### Phase 3 — Wiring & Endpoint (Sequential)
```
T4, T5 ──→ T6 (controller) ──→ T7 (módulo + app.module + e2e)
                                  ▲
T3 ───────────────────────────────┘ (binding do provider)
```

### Phase 4 — Frontend (P2, opcional, PR separado)
```
T7 ──→ T8 (hook consome o endpoint)
```

---

## Task Breakdown

### T1: Criar tipo de domínio `SystemError`

**What**: `interface SystemError { id; tenantId; tenantName; jobType; errorMessage; failedAt }` (todos `string`, `failedAt` ISO). Doc comment apontando para o `FailingJobGlobal` do front.
**Where**: `apps/api-app/src/domain/system-error/system-error.ts`
**Depends on**: None
**Reuses**: shape de `apps/web/src/mocks/dashboard-mock-data.ts:48-55` (camelCase); espelha `src/domain/audit-event/audit-event.ts`.
**Requirement**: MES-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `SystemError` exporta os 6 campos em camelCase
- [ ] `pnpm --filter api-app build` compila

**Tests**: none · **Gate**: build
**Commit**: `feat(api-app): adiciona tipo de domínio SystemError`

---

### T2: Criar porta `SystemErrorRepository` + token DI

**What**: `PaginatedResult<T> = { data: T[]; total: number }`, `SystemErrorQuery = { page; limit }`, `SystemErrorRepository.findErrors(query): Promise<PaginatedResult<SystemError>>` + `export const SYSTEM_ERROR_REPOSITORY = Symbol('SystemErrorRepository')`.
**Where**: `apps/api-app/src/domain/system-error/system-error.repository.ts`
**Depends on**: T1
**Reuses**: 1:1 de `src/domain/audit-event/audit-event.repository.ts`.
**Requirement**: MES-05, MES-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Interface, `PaginatedResult`, `SystemErrorQuery` e token exportados
- [ ] Importa `SystemError` de T1
- [ ] `pnpm --filter api-app build` compila

**Tests**: none · **Gate**: build
**Commit**: `feat(api-app): adiciona porta SystemErrorRepository`

---

### T3: Implementar `MockSystemErrorRepository` [P]

**What**: Impl. em memória — array `MOCK_SYSTEM_ERRORS` (porte dos **14 itens** de `MOCK_FAILING_JOBS`, camelCase), `SORTED` por `failedAt` desc (`localeCompare`), `findErrors({page,limit})` → `{ data: slice, total: SORTED.length }`. Cabeçalho `// @mock — substituir por PrismaSystemErrorRepository quando o model de jobs/erros existir`.
**Where**: `apps/api-app/src/infrastructure/persistence/system-error/mock-system-error.repository.ts` (+ `__tests__/mock-system-error.repository.spec.ts`)
**Depends on**: T2
**Reuses**: dados de `apps/web/src/mocks/dashboard-mock-data.ts:129-144`; espelha `mock-audit-event.repository.ts`.
**Requirement**: MES-02, MES-05, MES-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `@Injectable()` implementando `SystemErrorRepository`
- [ ] 14 itens portados (camelCase), ordenados por `failedAt` desc
- [ ] Unit: `findErrors({page:1,limit:10})` → 10 itens + `total:14`; `page:2` → 4 itens; `page:99` → `[]` + `total:14`; ordenação desc verificada
- [ ] Gate: `pnpm --filter api-app test` (baseline + ≥4 novos)

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-app): mock repository de erros de sistema com paginação em memória`

---

### T4: Implementar `ListSystemErrorsUseCase` [P]

**What**: Use case `@Injectable` injetando `SYSTEM_ERROR_REPOSITORY`; `execute({page,limit})` chama `findErrors` e devolve `{ data, total, page, limit }`.
**Where**: `apps/api-app/src/application/system-error/list-system-errors.usecase.ts` (+ `__tests__/list-system-errors.usecase.spec.ts`)
**Depends on**: T2
**Reuses**: 1:1 de `src/application/audit-event/list-audit-events.usecase.ts`.
**Requirement**: MES-01, MES-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `execute` devolve `{ data, total, page, limit }` repassando `page`/`limit` da entrada
- [ ] Unit com **stub** da porta: repassa params; envelope correto; caso vazio (`total:0`) → `data:[]`
- [ ] Gate: `pnpm --filter api-app test` (baseline + ≥2 novos)

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-app): use case de listagem paginada de erros de sistema`

---

### T5: Criar DTO `ListSystemErrorsSchema` [P]

**What**: `page = z.coerce.number().int().min(1).default(1)`, `limit = z.coerce.number().int().min(1).max(100).default(10)` + `type ListSystemErrorsDto`.
**Where**: `apps/api-app/src/presentation/admin/system-errors/dto/list-system-errors.dto.ts` (+ `__tests__/list-system-errors.dto.spec.ts`)
**Depends on**: None (só zod)
**Reuses**: cópia de `src/presentation/admin/audit-events/dto/list-audit-events.dto.ts`.
**Requirement**: MES-02, MES-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Exporta schema + `type`
- [ ] Unit: ausência → defaults (1/10); `"2"`/`"25"` coage; `page:0`/`limit:0` → falha; `limit:101` → falha; não-numérico → falha
- [ ] Gate: `pnpm --filter api-app test` (baseline + ≥5 novos)

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-app): DTO de paginação para listagem de erros de sistema`

---

### T6: Criar `SystemErrorsController`

**What**: `@Controller('admin/system-errors') @UseGuards(RolesGuard)`; `@Get() @Roles('mjv-admin') @HttpCode(200) list(@Query() query)` → `ListSystemErrorsSchema.safeParse`; falha → `throw new ValidationError(...)`; sucesso → `useCase.execute(parsed.data)`.
**Where**: `apps/api-app/src/presentation/admin/system-errors/system-errors.controller.ts` (+ `__tests__/system-errors.controller.spec.ts`)
**Depends on**: T4, T5
**Reuses**: 1:1 de `audit-events.controller.ts`; helper `ctx(roles, handler)`; `ValidationError` de `src/domain/errors`.
**Requirement**: MES-01, MES-04, MES-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Endpoint declarado com guard + role + HttpCode 200
- [ ] Query inválida → `ValidationError` (code `VALIDATION_ERROR`)
- [ ] Unit autorização (`ctx`): `mjv-admin` ✓; `mjv-member`/`customer-member` → `ForbiddenException`; sem `req.user` → `ForbiddenException`
- [ ] Unit validação: query inválida → `ValidationError`; válida → chama `useCase.execute` com params parseados (use case stubado)
- [ ] Gate: `pnpm --filter api-app test` (baseline + ≥5 novos)

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-app): controller GET /admin/system-errors`

---

### T7: Criar `SystemErrorsModule`, registrar em `app.module.ts` + e2e

**What**: Módulo `controllers: [SystemErrorsController]`, `providers: [ListSystemErrorsUseCase, { provide: SYSTEM_ERROR_REPOSITORY, useClass: MockSystemErrorRepository }]` (sem `PersistenceModule`); importar em `app.module.ts` (mesmo array de `AuditEventsModule`). E2e prova a rota ponta a ponta.
**Where**: `apps/api-app/src/presentation/admin/system-errors/system-errors.module.ts` · `apps/api-app/src/app.module.ts` (modificar) · `apps/api-app/test/e2e/system-errors.e2e.spec.ts` (ou equivalente no harness e2e existente)
**Depends on**: T6, T3
**Reuses**: `audit-events.module.ts`; harness e2e (`vitest.e2e.config.ts`, `test/e2e/`) que já mocka `jose`/AWS-SDK.
**Requirement**: MES-01, MES-04

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Módulo registrado e importado em `app.module.ts`
- [ ] E2e: `GET /admin/system-errors?page=1&limit=10` como `mjv-admin` → 200 com 10 itens + `{total:14,page:1,limit:10}`; `page=2` → 4 itens; sem role → 403; `limit=0` → 422
- [ ] Gate: `pnpm --filter api-app test && pnpm --filter api-app test:e2e` (baseline + ≥3 e2e novos; unit sem regressão)
- [ ] `pnpm --filter api-app build` compila

**Tests**: e2e · **Gate**: full
**Commit**: `feat(api-app): registra SystemErrorsModule e expõe a rota de erros de sistema`

---

### T8 (P2): Frontend consome o endpoint [opcional, PR separado]

**What**: `useFailingJobs` passa a buscar `GET /admin/system-errors` (paginação) em vez de `MOCK_FAILING_JOBS`, mapeando `camelCase → snake_case` na borda (`tenantId→tenant_id`, `tenantName→tenant_name`, `jobType→job_type`, `errorMessage→error_message`, `failedAt→failed_at`), mantendo o shape `{ data, loading, error }`. `JobsFeed` (preview 3) e `FullListDrawer > JobsList` (lista paginada) consomem o hook.
**Where**: `apps/web/src/features/admin/hooks/use-dashboard.ts` (+ consumidores `feeds/JobsFeed.tsx`, `FullListDrawer.tsx`; teste conforme convenção do `apps/web` — **confirmar gate antes**)
**Depends on**: T7
**Reuses**: padrão de mapeamento `customerDtoToTenant` (D-ADM-03); cliente HTTP já usado pelos hooks; padrão do P2 de audit-events.
**Requirement**: MES-08

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Feed "Erros de sistema" (preview + drawer) exibe dados da rede (não do mock estático)
- [ ] Mapeamento de casing aplicado; estados loading/error preservados; drawer pagina 10/página
- [ ] Gate do `apps/web` passa (comando a confirmar)

**Tests**: a confirmar (convenção apps/web) · **Gate**: a confirmar
**Commit**: `feat(web): feed de erros de sistema consome /admin/system-errors`

---

## Pre-Approval Checks

### Check 1 — Task Granularity
| Task | Escopo | Status |
|---|---|---|
| T1 | 1 arquivo (tipo) | ✅ |
| T2 | 1 arquivo (porta+token) | ✅ |
| T3 | 1 classe + teste | ✅ |
| T4 | 1 use case + teste | ✅ |
| T5 | 1 schema + teste | ✅ |
| T6 | 1 controller + teste | ✅ |
| T7 | 1 módulo + 1 edição wiring + e2e (coeso) | ✅ |
| T8 | 1 hook + consumidores (P2) | ✅ |

### Check 2 — Diagram ↔ Definition Cross-Check
| Task | Depends on (corpo) | Diagrama | Status |
|---|---|---|---|
| T1 | None | raiz | ✅ |
| T2 | T1 | T1→T2 | ✅ |
| T3 | T2 | T2→T3 | ✅ |
| T4 | T2 | T2→T4 | ✅ |
| T5 | None | fase 2 [P] (sem dep real) | ✅ |
| T6 | T4, T5 | T4→T6, T5→T6 | ✅ |
| T7 | T6, T3 | T6→T7, T3→T7 | ✅ |
| T8 | T7 | T7→T8 | ✅ |

### Check 3 — Test Co-location
| Task | Layer | Matrix exige | Task diz | Status |
|---|---|---|---|---|
| T1 | Domain type | none | none | ✅ |
| T2 | Domain port | none | none | ✅ |
| T3 | Infra repo | unit | unit | ✅ |
| T4 | Use case | unit | unit | ✅ |
| T5 | DTO | unit | unit | ✅ |
| T6 | Controller | unit | unit | ✅ |
| T7 | Module wiring | e2e | e2e | ✅ |
| T8 | Frontend hook | (apps/web a confirmar) | a confirmar | ⚠️ P2, fora do gate api-app |

Todos os checks ✅. Nenhuma reestruturação necessária.

---

## Tools / MCPs / Skills

Backend puro (NestJS + Zod + vitest) — **nenhum MCP ou Skill necessário**; clone direto do audit-events. Se surgir dúvida de API, seguir a Knowledge Verification Chain (tipos instalados → docs). T8 (web) idem.

---

## Requirement Coverage

| Requisito | Tasks |
|---|---|
| MES-01 | T4, T6, T7 |
| MES-02 | T3, T5 |
| MES-03 | T1 |
| MES-04 | T6, T7 |
| MES-05 | T2, T3 |
| MES-06 | T2, T3, T4 |
| MES-07 | T5, T6 |
| MES-08 | T8 (P2) |

Todos os 8 requisitos mapeados. 0 órfãos.

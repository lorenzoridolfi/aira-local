# Endpoint paginado de Atividades recentes — Tasks

**Design**: `.specs/features/monitoramento-atividades-recentes/design.md`
**Spec**: `.specs/features/monitoramento-atividades-recentes/spec.md`
**Status**: Done ✅ (P1 T1–T7 + P2 T8 implementados e verificados em 2026-06-03)

> **Resultado da execução (2026-06-03):** 9 commits atômicos na branch `feat/audit-events-paginated`. Backend (T1–T7): `a526d45`…`cb38526`. Docs: `f3d3a93`. Frontend P2 (T8): `9d38afa`. Gate backend: **build ✓**, **unit 398** (baseline 378 + 20), **e2e 33** (7 novos). Gate web: **test 175** (+2 do mapper), **typecheck ✓**. Sem regressão. Contrato alinhado à feature irmã `tenant-usage` (`page`+`limit`, `{ data, total, page, limit }`).
>
> **T8 (detalhe):** para não entrelaçar com a WIP não-commitada da irmã em `use-uso-global.ts`, o hook fetch-based virou um arquivo novo `apps/web/src/features/admin/hooks/use-global-audit.ts` (+ mapper puro testado), e os 2 consumidores limpos (`AuditFeed`, `FullListDrawer`) foram repontados. O `useGlobalAuditEvents` mockado antigo em `use-uso-global.ts` ficou **dead code** — **cleanup deferido** p/ quando a feature `tenant-usage` for mergeada. O drawer busca `limit=100` (mostra tudo); UI de "carregar mais" 10-em-10 fica como follow-up.

> **SPEC_DEVIATION (contrato) — alinhamento com a feature irmã `tenant-usage`:** durante o Execute, descobri no working tree a feature irmã (não-commitada) que pagina o **mesmo screen** (`UsageTable`) e já estabeleceu a convenção: params `page`+**`limit`** (default 10), repo retorna `PaginatedResult<T> = { data, total }`, use case retorna `{ data, total, page, limit }`. Adotei essa convenção em vez de `pageSize`/`items`/`totalPages` do design original — **consistência no mesmo screen**. `totalPages` é derivado no front (`Math.ceil(total/limit)`). Spec/design atualizados.

> **Nota de escopo:** o design estimou ~6 passos backend lineares (abaixo do gatilho de tasks formal). O usuário pediu o `tasks.md` mesmo assim — abaixo a quebra atômica com verificação. P1 = backend (T1–T7). P2 = frontend (T8), opcional/PR separado.

---

## Test Coverage Matrix (inline — não há `.specs/codebase/TESTING.md`)

| Code layer | Test type | Justificativa |
|---|---|---|
| Domain type (`audit-event.ts`) | none | Apenas tipos/`type` — sem lógica executável |
| Domain port (`audit-event.repository.ts`) | none | Interface + token DI — sem lógica |
| Infra repo (`mock-audit-event.repository.ts`) | unit | Tem lógica (slice/ordenação/total) — testar `findPaginated` |
| Application use case (`list-audit-events.usecase.ts`) | unit | Tem lógica (`totalPages`, passagem de params) — testar `execute` |
| Presentation DTO (`*.query.dto.ts`) | unit | Tem lógica (coerção, defaults, bounds) — testar o schema Zod |
| Presentation controller (`*.controller.ts`) | unit | Autorização (RolesGuard) + validação (safeParse→ValidationError) + delegação |
| Module wiring + `app.module.ts` | e2e | Rota só roda após wiring — happy-path + 403 via harness e2e |

**Gate Check Commands** (workspace `api-app`):

| Gate | Comando |
|---|---|
| quick (unit) | `pnpm --filter api-app test` |
| full (unit + e2e) | `pnpm --filter api-app test && pnpm --filter api-app test:e2e` |
| build | `pnpm --filter api-app build` |

**Baseline (não regredir):** api-app ~348 unit + 23 e2e verdes (STATE.md D-SHT-01/D-ARP-01). `typecheck`/`lint` vermelhos no baseline — **não** são gate (D-ARP-02).

**Parallelism Assessment:** testes são vitest, um arquivo `.spec.ts` por unidade, sem estado mutável compartilhado → **Parallel-Safe: Yes** para unit. E2e (T7) é sequencial (boota AppModule, único).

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
T1 ─────┴──→ T5 [P] (DTO query)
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

### T1: Criar tipo de domínio `AuditEvent`

**What**: Definir `AuditAction` (8 ações) e `interface AuditEvent` (id, actor, action, tenantId?, tenantName?, metadata?, createdAt).
**Where**: `apps/api-app/src/domain/audit-event/audit-event.ts`
**Depends on**: None
**Reuses**: shape de `apps/web/src/mocks/global-audit-mock-data.ts` (paridade de campos, em camelCase).
**Requirement**: MAR-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `AuditAction` exporta os 8 literais do design
- [ ] `AuditEvent` exporta todos os campos com opcionais corretos
- [ ] `pnpm --filter api-app build` compila (sem erro de tipo no arquivo)

**Tests**: none
**Gate**: build
**Commit**: `feat(api-app): adiciona tipo de domínio AuditEvent`

---

### T2: Criar porta `AuditEventRepository` + token DI

**What**: Interface `AuditEventRepository` com `findPaginated({page,pageSize}): Promise<{items: AuditEvent[]; total: number}>` + `export const AUDIT_EVENT_REPOSITORY = Symbol('AUDIT_EVENT_REPOSITORY')`.
**Where**: `apps/api-app/src/domain/audit-event/audit-event.repository.ts`
**Depends on**: T1
**Reuses**: padrão de `src/domain/customer/customer-account.repository.ts` (`CUSTOMER_ACCOUNT_REPOSITORY`).
**Requirement**: MAR-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Interface e token exportados
- [ ] Importa `AuditEvent` de T1
- [ ] `pnpm --filter api-app build` compila

**Tests**: none
**Gate**: build
**Commit**: `feat(api-app): adiciona porta AuditEventRepository`

---

### T3: Implementar `MockAuditEventRepository` [P]

**What**: Implementação em memória da porta — array `MOCK_AUDIT_EVENTS` (porte dos 15 itens de `MOCK_GLOBAL_AUDIT`, camelCase, ordenado por `createdAt` desc) + `findPaginated` via `slice` retornando `{items, total}`.
**Where**: `apps/api-app/src/infrastructure/persistence/audit-event/mock-audit-event.repository.ts` (+ `__tests__/mock-audit-event.repository.spec.ts`)
**Depends on**: T2
**Reuses**: dados de `apps/web/src/mocks/global-audit-mock-data.ts`. Marcar `// @mock — substituir por PrismaAuditEventRepository quando o model existir`.
**Requirement**: MAR-02, MAR-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `@Injectable()` implementando `AuditEventRepository`
- [ ] 15 itens portados, ordenados por `createdAt` desc
- [ ] Unit test: `findPaginated({page:1,pageSize:10})` → 10 itens + `total:15`; `page:2` → 5 itens; `page:99` → `[]` + `total:15`; ordenação desc verificada
- [ ] Gate passa: `pnpm --filter api-app test`
- [ ] Contagem de testes: baseline + ≥4 novos (sem deleções silenciosas)

**Tests**: unit
**Gate**: quick
**Commit**: `feat(api-app): mock repository de auditoria com paginação em memória`

---

### T4: Implementar `ListAuditEventsUseCase` [P]

**What**: Use case `@Injectable` que injeta `AUDIT_EVENT_REPOSITORY`, chama `findPaginated` e monta `PaginatedResult<AuditEvent>` (`items, page, pageSize, total, totalPages = Math.ceil(total/pageSize)`).
**Where**: `apps/api-app/src/application/audit-event/list-audit-events.usecase.ts` (+ `__tests__/list-audit-events.usecase.spec.ts`)
**Depends on**: T2
**Reuses**: formato de `src/application/customer/list-customers.usecase.ts`.
**Requirement**: MAR-01, MAR-02, MAR-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `execute({page,pageSize})` retorna o shape `PaginatedResult`
- [ ] `totalPages` correto (ex.: total 15, pageSize 10 → 2; total 0 → 0)
- [ ] Unit test com **stub** da porta: passa params adiante; calcula `totalPages`; caso vazio (`total:0`) → `items:[]`, `totalPages:0`
- [ ] Gate passa: `pnpm --filter api-app test`
- [ ] Contagem de testes: baseline + ≥3 novos

**Tests**: unit
**Gate**: quick
**Commit**: `feat(api-app): use case de listagem paginada de auditoria`

---

### T5: Criar DTO `ListAuditEventsQuerySchema` [P]

**What**: Schema Zod para a query: `page = z.coerce.number().int().min(1).default(1)`, `pageSize = z.coerce.number().int().min(1).max(100).default(10)`.
**Where**: `apps/api-app/src/presentation/admin/audit-events/dto/list-audit-events.query.dto.ts` (+ `__tests__/list-audit-events.query.dto.spec.ts`)
**Depends on**: None (apenas zod)
**Reuses**: padrão Zod de `src/presentation/admin/customers/dto/*.dto.ts`.
**Requirement**: MAR-02, MAR-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Exporta schema + `type`
- [ ] Unit test: ausência → defaults (1/10); `"2"`/`"25"` coage p/ número; `page:0` e `pageSize:0` → falha; `pageSize:101` → falha; não-numérico → falha
- [ ] Gate passa: `pnpm --filter api-app test`
- [ ] Contagem de testes: baseline + ≥5 novos

**Tests**: unit
**Gate**: quick
**Commit**: `feat(api-app): DTO de paginação para listagem de auditoria`

---

### T6: Criar `AuditEventsController`

**What**: Controller `@Controller('admin/audit-events')` + `@UseGuards(RolesGuard)`; `@Get() @Roles('mjv-admin') @HttpCode(200) list(@Query() query)` → `ListAuditEventsQuerySchema.safeParse`; falha → `throw new ValidationError(...)`; sucesso → `useCase.execute(parsed.data)`.
**Where**: `apps/api-app/src/presentation/admin/audit-events/audit-events.controller.ts` (+ `__tests__/audit-events.controller.spec.ts`)
**Depends on**: T4, T5
**Reuses**: estrutura de `src/presentation/admin/customers/customers.controller.ts`; helper `ctx(roles, handler)` de `src/presentation/admin/plans/__tests__/plans.controller.spec.ts`; `ValidationError` de `src/domain/errors`.
**Requirement**: MAR-01, MAR-04, MAR-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Endpoint declarado com guard + role + HttpCode 200
- [ ] Query inválida → `ValidationError` (code `VALIDATION_ERROR`)
- [ ] Unit test autorização (`ctx`): `mjv-admin` ✓; `mjv-member`/`customer-member` → `ForbiddenException`; sem `req.user` → `ForbiddenException`
- [ ] Unit test validação: query inválida → `ValidationError`; query válida → chama `useCase.execute` com os params parseados (use case stubado)
- [ ] Gate passa: `pnpm --filter api-app test`
- [ ] Contagem de testes: baseline + ≥5 novos

**Tests**: unit
**Gate**: quick
**Commit**: `feat(api-app): controller GET /admin/audit-events`

---

### T7: Criar `AuditEventsModule`, registrar em `app.module.ts` + e2e

**What**: Módulo com `controllers: [AuditEventsController]` e `providers: [ListAuditEventsUseCase, { provide: AUDIT_EVENT_REPOSITORY, useClass: MockAuditEventRepository }]` (sem `PersistenceModule`); importar em `app.module.ts`. E2e prova a rota ponta a ponta.
**Where**: `apps/api-app/src/presentation/admin/audit-events/audit-events.module.ts` · `apps/api-app/src/app.module.ts` (modificar) · `apps/api-app/test/e2e/audit-events.e2e.spec.ts` (ou arquivo equivalente no harness e2e existente)
**Depends on**: T6, T3
**Reuses**: `src/presentation/admin/customers/customers.module.ts`; harness e2e existente (`vitest.e2e.config.ts`, `test/e2e/`) que já mocka `jose`/AWS-SDK.
**Requirement**: MAR-01, MAR-04

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Módulo registrado e importado em `app.module.ts`
- [ ] E2e: `GET /admin/audit-events?page=1&pageSize=10` como `mjv-admin` → 200 com 10 itens + `{page:1,pageSize:10,total:15,totalPages:2}`; `page=2` → 5 itens; sem role → 403
- [ ] Gate passa: `pnpm --filter api-app test && pnpm --filter api-app test:e2e`
- [ ] Contagem: baseline e2e (23) + ≥3 novos; unit sem regressão
- [ ] `pnpm --filter api-app build` compila

**Tests**: e2e
**Gate**: full
**Commit**: `feat(api-app): registra AuditEventsModule e expõe a rota de auditoria`

---

### T8 (P2): Frontend consome o endpoint [opcional, PR separado]

**What**: `useGlobalAuditEvents` passa a buscar `GET /admin/audit-events` (com paginação) em vez de `MOCK_GLOBAL_AUDIT`, mapeando `camelCase → snake_case` na borda (`tenantId→tenant_id`, `createdAt→created_at`), mantendo o shape `{data,loading,error}`.
**Where**: `apps/web/src/features/admin/hooks/use-uso-global.ts` (+ teste conforme convenção do apps/web — **confirmar gate do apps/web antes**)
**Depends on**: T7
**Reuses**: padrão de mapeamento `customerDtoToTenant` (`use-tenants.ts`, D-ADM-03); cliente HTTP já usado pelos hooks que tocam a API.
**Requirement**: MAR-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Feed "Atividades recentes" e o `FullListDrawer` exibem dados da rede (não do mock estático)
- [ ] Mapeamento de casing aplicado; estados loading/error preservados
- [ ] Gate do apps/web passa (comando a confirmar)

**Tests**: a confirmar (convenção apps/web)
**Gate**: a confirmar
**Commit**: `feat(web): feed de atividades recentes consome /admin/audit-events`

---

## Pre-Approval Checks

### Check 1 — Task Granularity

| Task | Escopo | Status |
|---|---|---|
| T1 | 1 arquivo (tipo) | ✅ Granular |
| T2 | 1 arquivo (porta+token) | ✅ Granular |
| T3 | 1 classe + teste | ✅ Granular |
| T4 | 1 use case + teste | ✅ Granular |
| T5 | 1 schema + teste | ✅ Granular |
| T6 | 1 controller + teste | ✅ Granular |
| T7 | 1 módulo + 1 edição wiring + e2e (coeso: rota só roda após wiring) | ✅ Granular |
| T8 | 1 hook (P2) | ✅ Granular |

### Check 2 — Diagram ↔ Definition Cross-Check

| Task | Depends on (corpo) | Diagrama mostra | Status |
|---|---|---|---|
| T1 | None | raiz | ✅ Match |
| T2 | T1 | T1→T2 | ✅ Match |
| T3 | T2 | T2→T3 | ✅ Match |
| T4 | T2 | T2→T4 | ✅ Match |
| T5 | None | T1→T5 (T5 sem dep real; seta só visual de fase) | ⚠️ ver nota |
| T6 | T4, T5 | T4→T6, T5→T6 | ✅ Match |
| T7 | T6, T3 | T6→T7, T3→T7 | ✅ Match |
| T8 | T7 | T7→T8 | ✅ Match |

> **Nota T5:** o corpo diz `Depends on: None` (só usa zod). No diagrama a seta `T1→T5` é apenas agrupamento de fase, **não** dependência. Para evitar drift, T5 é tratado como **sem dependência** — pode rodar já na Fase 1/2. Mantido em Phase 2 [P] por conveniência; não bloqueia ninguém além de T6.

### Check 3 — Test Co-location Validation

| Task | Layer criado/modificado | Matrix exige | Task diz | Status |
|---|---|---|---|---|
| T1 | Domain type | none | none | ✅ OK |
| T2 | Domain port | none | none | ✅ OK |
| T3 | Infra repo (lógica) | unit | unit | ✅ OK |
| T4 | Application use case | unit | unit | ✅ OK |
| T5 | Presentation DTO | unit | unit | ✅ OK |
| T6 | Presentation controller | unit | unit | ✅ OK |
| T7 | Module wiring (rota runnable) | e2e | e2e | ✅ OK |
| T8 | Frontend hook | (apps/web — a confirmar) | a confirmar | ⚠️ P2, fora do gate api-app |

Todos os checks ✅ (com 2 notas explicadas, sem violações). Nenhuma reestruturação necessária.

---

## Tools / MCPs / Skills

Backend puro (NestJS + Zod + vitest) — **nenhum MCP ou Skill necessário**; apenas as ferramentas padrão de arquivo. Se durante o Execute surgir dúvida de API do NestJS/Zod, seguir a Knowledge Verification Chain (tipos instalados → docs). T8 (web) idem.

---

## Requirement Coverage

| Requisito | Tasks |
|---|---|
| MAR-01 | T4, T6, T7 |
| MAR-02 | T3, T4, T5 |
| MAR-03 | T1 |
| MAR-04 | T6, T7 |
| MAR-05 | T2, T3 |
| MAR-06 | T4, T5, T6 |
| MAR-07 | T8 (P2) |

Todos os 7 requisitos mapeados. 0 órfãos.

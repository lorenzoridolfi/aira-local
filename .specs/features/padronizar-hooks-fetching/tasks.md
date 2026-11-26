# Padronizar Hooks de Data-Fetching — Tasks

**Design**: `.specs/features/padronizar-hooks-fetching/design.md`
**Spec**: `.specs/features/padronizar-hooks-fetching/spec.md`
**Status**: ✅ DONE — 7/7 tarefas (T1–T7). Suíte web completa: 204 testes verdes (36 arquivos), sem regressão. `*Paginated` intactas.

> **Follow-up (2026-06-06, branch `refactor/padronizar-hooks-crud`) — Débito CRUD fechado parcialmente:**
> Os hooks CRUD e de detalhe listados como débito em T7 foram migrados:
>
> - **`useFetch` estendido (2 melhorias):** aceita `url: string | null` (retorna idle) e parâmetro opcional `invalidateKey?: number | string` para invalidação pós-mutação sem alterar a URL.
> - **`useCustomerOverview`** e **`useMjvAssignments`**: reescritos com `useFetch` + padrão `{ loadData() }` (espelho de `useAdminDashboard`).
> - **`useCustomerMembers`**: usa `useFetch` internamente para o GET; mutations chamam `invalidate()` (incrementa `version` → `invalidateKey`) para re-fetch. API externa preservada — 5/5 testes passam sem alteração.
> - **Isolamento por rota**: `useCustomerOverview` extraído para `TenantDrillInContent` — só montado em `/settings/tenant/:id`, nunca em `/settings/internals`.
>
> **Débito ainda pendente:** `useWorkspaces` (CRUD), `useEmailScenarios`, `useEmailTemplates`, `PlansProvider`, `*Paginated` inline.

> **Follow-up (2026-06-04) — SPEC_DEVIATION em T6:** o `useInternalMembers` foi **migrado** para
> o primitivo `useFilteredFetch` (família filtrada), indo além do escopo original de T6 ("só corrigir o
> erro, sem migrar"). Quando T6 foi escrita o primitivo filtrado ainda não existia; ele surgiu depois,
> ao extrair o `useTenantsUsage` (ver commits `893ac43`/`0e4f474`). Com o primitivo pronto, delegar é o
> caminho coerente: o `useState` dos filtros (page/search/role) fica no hook e o fetch/erro/race vão ao
> `useFilteredFetch`, com o `onError` disparando o toast. Mesmo resultado de T6 (error + toast, sem
> `catch {}` silencioso), porém sem duplicar a mecânica do effect. `design.md` e `CONVENTIONS.md`
> atualizados. Gate: `use-internal-members` 6/6, suíte web 204/204, typecheck limpo.

> **Achados da execução:**
> - `useFetch` foi tipado e ganhou `eslint-disable-next-line react-hooks/exhaustive-deps` na linha das deps (`mapperFn` fora das deps de propósito — função inline mudaria de referência a cada render).
> - **`use-system-errors` não tem arquivo de teste** — gate de T4 validado via `pnpm typecheck` (exit 0). Candidato a teste de hook futuro.
> - `useAdminDashboard` ganhou tipagem do mapper (`(res: DashboardOverviewApi): AdminDashboardData`) — contrato público inalterado.
> - Ambiente: `pnpm` exige node 24 via nvm (node default v16 quebra) — ver memória do projeto.

> **Setup de teste (web):** Vitest + jsdom (`apps/web/vitest.config.ts`). Gate quick = `cd apps/web && pnpm test`.
> Gate full = `cd apps/web && pnpm test && pnpm --filter web typecheck`. Coverage matrix (TESTING.md):
> camada **Frontend (hooks)** → tipo de teste **unit** (`@testing-library/react`, `renderHook/waitFor`,
> `vi.mock('@/lib/api')` + `vi.mock('@/providers/AuthProvider')`).

---

## Execution Plan

### Phase 1: Foundation (Parallel — sem dependência entre si)

```
┌→ T1 (reescrever useFetch + teste)
└→ T6 (corrigir erro em useInternalMembers — não usa useFetch)
```

### Phase 2: Migração read-only (Parallel — todos dependem de T1)

```
        ┌→ T2 (validar useAdminDashboard sobre o useFetch corrigido)
T1 ──────┼→ T3 (migrar useGlobalAuditEvents preview)  [P]
        ├→ T4 (migrar useSystemErrors preview)        [P]
        └→ T5 (migrar useOverdueInvoices preview)      [P]
```

### Phase 3: Documentação (Sequential)

```
T1,T2,T3,T4,T5,T6 ──→ T7 (doc da convenção de fetching read-only)
```

---

## Task Breakdown

### T1: Reescrever `useFetch` com effect/cleanup corretos e tipagem

**What**: Reescrever o `useFetch` para `useEffect([url, accessToken])` com guarda `alive` real, `mapperFn` tipado e `setError` na falha.
**Where**: `apps/web/src/features/admin/hooks/use-fetch.ts` (modificar) + `apps/web/src/features/admin/hooks/use-fetch.test.ts` (criar)
**Depends on**: None
**Reuses**: padrão de `use-global-audit.ts:63–84`; `apiFetch` (`lib/api.ts`); `useAuth`; tipo `MockResourceState`
**Requirement**: FETCH-01, FETCH-02, FETCH-03, FETCH-04, FETCH-05, FETCH-06

**Tools**:
- MCP: NONE
- Skill: `dev-guided`

**Done when**:
- [ ] Assinatura `useFetch<TDataState, TResponseData>(url, mapperFn: (res: TResponseData) => TDataState)` — sem `Function` solto.
- [ ] `useEffect` com deps `[url, accessToken]`; `if (!accessToken) return;` antes do fetch.
- [ ] `let alive = true` no corpo e `return () => { alive = false }` retornado **do `useEffect`** (não da `async`); removidos `hasFetched` ref e `useCallback`.
- [ ] `catch` faz `setError(err instanceof Error ? err.message : 'Erro desconhecido')`; `finally` faz `if (alive) setLoading(false)`; **sem toast**.
- [ ] Teste cobre: (a) não busca enquanto `accessToken` é `null` e busca uma vez quando o token passa a existir (rerender); (b) refetch quando `url` muda; (c) `error` setado em rejeição; (d) `data` mapeado com `mapperFn`.
- [ ] Gate check passes: `cd apps/web && pnpm test`
- [ ] Test count: novos testes do `use-fetch.test.ts` passam + suíte web sem regressão (no silent deletions)

**Verify**: `cd apps/web && pnpm test -- use-fetch` → testes verdes; revisar que não há `hasFetched`/deps `[]` no arquivo.

**Tests**: unit
**Gate**: quick
**Commit**: `fix(web): corrige useFetch (race de token, cleanup e tipagem)`

---

### T2: Validar `useAdminDashboard` sobre o `useFetch` corrigido

**What**: Garantir que o `useAdminDashboard` carrega numa carga direta (token tardio) com o `useFetch` corrigido, sem mudar seu shape público.
**Where**: `apps/web/src/features/admin/hooks/use-admin-dashboard.ts` (ajustar só se necessário) + `apps/web/src/features/admin/hooks/use-admin-dashboard.test.ts` (estender)
**Depends on**: T1
**Reuses**: `useFetch` (T1); `mapKpis` existente; teste existente de `mapKpis`
**Requirement**: FETCH-07

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `useAdminDashboard` continua devolvendo `{ data, loading, error }` com `mapKpis` na borda (sem regressão de contrato).
- [ ] Teste novo: com `accessToken` `null` no 1º render e preenchido no rerender, `data` chega preenchido e `loading` vira `false` (cobre o cenário do bug).
- [ ] Teste existente de `mapKpis` segue verde.
- [ ] Gate check passes: `cd apps/web && pnpm test`
- [ ] Test count: 1 (mapKpis) + novos testes do cenário token-tardio passam (no silent deletions)

**Verify**: `cd apps/web && pnpm test -- use-admin-dashboard` → verde.

**Tests**: unit
**Gate**: quick
**Commit**: `test(web): cobre carga do useAdminDashboard com token tardio`

---

### T3: Migrar preview `useGlobalAuditEvents` para `useFetch` [P]

**What**: Reescrever **apenas** a função `useGlobalAuditEvents` (preview) para delegar ao `useFetch`, preservando `{ data, total, loading, error }`.
**Where**: `apps/web/src/features/admin/hooks/use-global-audit.ts` (modificar preview; `useGlobalAuditEventsPaginated` intacta) + `use-global-audit.test.ts` (estender se necessário)
**Depends on**: T1
**Reuses**: `useFetch` (T1); `mapAuditEvent` existente
**Requirement**: FETCH-08, FETCH-09, FETCH-10, FETCH-11

**Tools**:
- MCP: NONE
- Skill: `dev-guided`

**Done when**:
- [ ] `useGlobalAuditEvents` usa `useFetch<{ items; total }, AuditEventsResponse>` com mapper `{ items: res.data.map(mapAuditEvent), total: res.total }`.
- [ ] Retorno público inalterado: `{ data: items ?? null, total: total ?? 0, loading, error }`.
- [ ] Re-busca ao mudar `limit` (URL muda → deps do `useFetch`).
- [ ] `useGlobalAuditEventsPaginated` **não** foi alterada.
- [ ] Gate check passes: `cd apps/web && pnpm test`
- [ ] Test count: testes existentes do módulo + mapper `mapAuditEvent` verdes (no silent deletions)

**Verify**: `cd apps/web && pnpm test -- use-global-audit` → verde; diff mostra `*Paginated` intacta.

**Tests**: unit
**Gate**: quick
**Commit**: `refactor(web): useGlobalAuditEvents (preview) sobre useFetch`

---

### T4: Migrar preview `useSystemErrors` para `useFetch` [P]

**What**: Reescrever a função `useSystemErrors` (preview) para delegar ao `useFetch`, preservando `{ data, total, loading, error }`.
**Where**: `apps/web/src/features/admin/hooks/use-system-errors.ts` (modificar preview; `useSystemErrorsPaginated` intacta)
**Depends on**: T1
**Reuses**: `useFetch` (T1); `mapSystemError` existente
**Requirement**: FETCH-08, FETCH-09, FETCH-10, FETCH-11

**Tools**:
- MCP: NONE
- Skill: `dev-guided`

**Done when**:
- [ ] `useSystemErrors` usa `useFetch` com mapper `{ items: res.data.map(mapSystemError), total: res.total }`.
- [ ] Retorno público inalterado: `{ data, total, loading, error }`.
- [ ] `useSystemErrorsPaginated` **não** foi alterada.
- [ ] Gate check passes: `cd apps/web && pnpm test`
- [ ] Test count: testes existentes do módulo verdes (no silent deletions)

**Verify**: `cd apps/web && pnpm test -- use-system-errors` → verde.

**Tests**: unit
**Gate**: quick
**Commit**: `refactor(web): useSystemErrors (preview) sobre useFetch`

---

### T5: Migrar preview `useOverdueInvoices` para `useFetch` [P]

**What**: Reescrever a função `useOverdueInvoices` (preview) para delegar ao `useFetch`, preservando `{ data, total, loading, error }`.
**Where**: `apps/web/src/features/admin/hooks/use-overdue-invoices.ts` (modificar preview; `useOverdueInvoicesPaginated` intacta) + `use-overdue-invoices.test.ts`
**Depends on**: T1
**Reuses**: `useFetch` (T1); `mapOverdueInvoice` existente
**Requirement**: FETCH-08, FETCH-09, FETCH-10, FETCH-11

**Tools**:
- MCP: NONE
- Skill: `dev-guided`

**Done when**:
- [ ] `useOverdueInvoices` usa `useFetch` com mapper `{ items: res.data.map(mapOverdueInvoice), total: res.total }`.
- [ ] Retorno público inalterado: `{ data, total, loading, error }`.
- [ ] `useOverdueInvoicesPaginated` **não** foi alterada.
- [ ] Gate check passes: `cd apps/web && pnpm test`
- [ ] Test count: testes existentes do módulo verdes (no silent deletions)

**Verify**: `cd apps/web && pnpm test -- use-overdue-invoices` → verde.

**Tests**: unit
**Gate**: quick
**Commit**: `refactor(web): useOverdueInvoices (preview) sobre useFetch`

---

### T6: Corrigir tratamento de erro em `useInternalMembers` (sem migrar)

> **⚠ SPEC_DEVIATION (2026-06-04):** entregue além do escopo — o hook foi **migrado para
> `useFilteredFetch`** (primitivo da família filtrada, extraído após esta task ser escrita), não apenas
> teve o erro corrigido. O resultado funcional é o mesmo de "Done when" (error exposto + toast, sem
> `catch {}`), mas via delegação ao primitivo em vez do effect inline. Ver nota de follow-up no topo.

**What**: Substituir o `catch(() => {})` silencioso por `setError` + `toast.error`, expondo `error` no retorno. **Não** migra para `useFetch` (tem filtros).
**Where**: `apps/web/src/features/admin/hooks/use-internal-members.ts` (modificar) + `use-internal-members.test.ts` (estender)
**Depends on**: None
**Reuses**: `toast` de `sonner` (padrão `use-customer-members.ts:53`); padrão de erro dos hooks irmãos
**Requirement**: FETCH-12, FETCH-13, FETCH-14

**Tools**:
- MCP: NONE
- Skill: `aira-ux-writing` (mensagem do toast em PT-BR, sentence case)

**Done when**:
- [ ] Estado `error: string | null` adicionado e incluído no objeto de retorno.
- [ ] `catch` seta `error` (`err instanceof Error ? err.message : 'Erro desconhecido'`) **e** chama `toast.error('Não foi possível carregar os internos')` (copy validada pela skill).
- [ ] Nenhum `catch` silencioso permanece no arquivo.
- [ ] Demais comportamentos (page/search/role/limit) inalterados.
- [ ] Teste novo: rejeição do `apiFetch` seta `error` (e dispara toast — mock de `sonner`); testes existentes (5) seguem verdes.
- [ ] Gate check passes: `cd apps/web && pnpm test`
- [ ] Test count: 5 existentes + novo teste de erro passam (no silent deletions)

**Verify**: `cd apps/web && pnpm test -- use-internal-members` → verde; grep `catch(() => {})` no arquivo retorna vazio.

**Tests**: unit
**Gate**: quick
**Commit**: `fix(web): useInternalMembers seta error e toast em falha (sem silêncio)`

---

### T7: Documentar a convenção de fetching read-only

**What**: Escrever doc curta da convenção (assinatura/contrato do `useFetch`, regra de erro, quando usar vs service) + catálogo do débito fora de escopo.
**Where**: `.specs/codebase/CONVENTIONS.md` (seção nova "Data-fetching no web") ou `apps/web/src/features/admin/hooks/README.md` (decidir no início da task; default: `CONVENTIONS.md`)
**Depends on**: T1, T2, T3, T4, T5, T6
**Reuses**: estado final dos hooks; tabela de débito da spec (Out of Scope)
**Requirement**: FETCH-15

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Doc descreve assinatura/contrato do `useFetch` (`{ data, loading, error }`) e o padrão do mapper para metadados (`total`).
- [ ] Doc fixa a regra de erro: `setError` sempre; `toast` só em ação direta; proibido `catch {}` vazio.
- [ ] Doc lista o débito mapeado: paginação incremental (`*Paginated`), família filtrada (`useInternalMembers`/`useUsoGlobal`), CRUD, holdouts em `fetch` nativo (`use-email-*`, `PlansProvider`).
- [ ] Gate check passes: doc revisada (sem código → sem teste).

**Verify**: revisão da doc; links para os arquivos citados resolvem.

**Tests**: none
**Gate**: none (doc-only)
**Commit**: `docs(specs): convenção de data-fetching read-only no web`

---

## Parallel Execution Map

```
Phase 1 (Parallel):
  ├── T1 [foundation — useFetch]
  └── T6 [P] (independente de T1)

Phase 2 (Parallel — após T1):
  ├── T2
  ├── T3 [P]
  ├── T4 [P]
  └── T5 [P]

Phase 3 (Sequential — após T1..T6):
  T7
```

**Parallelism constraint:** T3/T4/T5 tocam arquivos distintos, sem estado mutável compartilhado, testes unit em Vitest (parallel-safe) → `[P]` válido. T2 depende de T1 e edita arquivo próprio; roda junto com T3–T5 mas sem `[P]` formal por ser o caminho de validação do dashboard (pode rodar em paralelo na prática). T6 não depende de T1 → paralelo a T1 na Phase 1.

---

## Pre-Approval Validation

### Check 1 — Task Granularity

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1: reescrever useFetch | 1 hook + 1 teste | ✅ Granular |
| T2: validar useAdminDashboard | 1 hook + 1 teste | ✅ Granular |
| T3: migrar useGlobalAuditEvents (preview) | 1 função em 1 arquivo | ✅ Granular |
| T4: migrar useSystemErrors (preview) | 1 função em 1 arquivo | ✅ Granular |
| T5: migrar useOverdueInvoices (preview) | 1 função em 1 arquivo | ✅ Granular |
| T6: corrigir erro useInternalMembers | 1 hook + 1 teste | ✅ Granular |
| T7: doc da convenção | 1 doc | ✅ Granular |

### Check 2 — Diagram ↔ Definition Cross-Check

| Task | Depends On (body) | Diagram mostra | Status |
| ---- | ----------------- | -------------- | ------ |
| T1 | None | raiz Phase 1 | ✅ Match |
| T6 | None | raiz Phase 1 (paralelo a T1) | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T1 | T1 → T3 | ✅ Match |
| T4 | T1 | T1 → T4 | ✅ Match |
| T5 | T1 | T1 → T5 | ✅ Match |
| T7 | T1,T2,T3,T4,T5,T6 | T1..T6 → T7 | ✅ Match |

Tasks `[P]` (T3,T4,T5) não dependem entre si. ✅

### Check 3 — Test Co-location Validation

| Task | Camada criada/modificada | Matrix exige | Task diz | Status |
| ---- | ------------------------ | ------------ | -------- | ------ |
| T1 | Frontend (hook) | unit | unit | ✅ OK |
| T2 | Frontend (hook) | unit | unit | ✅ OK |
| T3 | Frontend (hook) | unit | unit | ✅ OK |
| T4 | Frontend (hook) | unit | unit | ✅ OK |
| T5 | Frontend (hook) | unit | unit | ✅ OK |
| T6 | Frontend (hook) | unit | unit | ✅ OK |
| T7 | Doc (sem código) | none | none | ✅ OK |

Nenhum teste deferido para outra task; todas as mudanças de hook carregam seus próprios testes unit. ✅

---

## Traceability (spec → tasks)

| Requirement | Task(s) |
| ----------- | ------- |
| FETCH-01..06 | T1 |
| FETCH-07 | T2 |
| FETCH-08..11 | T3, T4, T5 |
| FETCH-12..14 | T6 |
| FETCH-15 | T7 |

**Cobertura:** 15/15 requisitos mapeados a tasks. 0 órfãos.

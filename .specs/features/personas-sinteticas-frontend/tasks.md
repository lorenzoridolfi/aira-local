# Personas Sintéticas (Front-end) — Tasks: Integração com API Real

**Design**: `.specs/features/personas-sinteticas-frontend/design.md`
**Status**: In Progress (T1–T10 done, T11 pending UAT)

---

## Context

A API `api-personas-sinteticas-quali` já expõe endpoints reais (via gateway em `/personas/*`):
- `GET /api/personas/grupos` — listar grupos
- `GET /api/personas` — listar todas as personas
- `POST /api/personas/gerar-atributos` — gerar atributos via LLM
- `POST /api/personas/gerar-preview` — gerar preview de personas
- `POST /api/personas/confirmar-preview` — confirmar e aprofundar (SSE)
- `POST /api/personas/gerar-direto` — gerar personas completas (SSE)
- `POST /api/personas/gerar` — gerar personas automáticas (SSE)
- `GET /api/personas/{id}` — obter persona individual
- `DELETE /api/personas/{id}` — deletar persona
- `PATCH /api/personas/{id}/grupo` — mover persona de grupo
- `POST /api/personas/bulk-delete` — exclusão em massa
- `POST /api/personas/bulk-grupo` — mover grupo em massa
- `POST /api/personas/bulk-export` — exportar em massa (JSON/ZIP)
- `GET /api/personas/preview` — listar personas em preview
- `PUT /api/personas/preview/{id}` — editar preview
- `DELETE /api/personas/preview` — limpar preview
- `DELETE /api/personas/preview/{id}` — deletar preview individual

O front-end usa `apiFetch` (`lib/api.ts`) com `Bearer` token do `AuthProvider`, e o padrão `useFetch` para GETs. O gateway faz proxy de `/personas` → `API_PERSONAS_URL`.

**Nota importante**: a rota do gateway é `/personas/*`, que internamente proxeia para a API que registra sob `/api/*`. Ou seja, o front-end chama `/personas/personas` (gateway prefix + rota da API). Verificar mapeamento exato no `rewritePrefix`.

---

## Execution Plan

### Phase 1: Foundation — Service Layer (Sequential)

Criar a camada de serviço HTTP para personas, base para todas as views.

```
T1 → T2 → T3
```

### Phase 2: View Integration (Parallel)

Substituir mocks em cada view por chamadas reais.

```
      ┌→ T4 [P] ─┐
T3 ──→┼→ T5 [P] ─┼──→ T8
      └→ T6 [P] ─┘
      T7 [P] ──────→
```

### Phase 3: Real-time Generation (Sequential)

Integrar os fluxos SSE de geração (dependem da view de briefing funcional).

```
T8 → T9 → T10
```

### Phase 4: Validation (Sequential)

```
T10 → T11
```

---

## Task Breakdown

### T1: Create personas API service module

**What**: Criar `features/personas/services/personas-api.ts` com funções tipadas para todos os endpoints da API de personas (CRUD, geração, bulk).
**Where**: `apps/web/src/features/personas/services/personas-api.ts` (novo)
**Depends on**: None
**Reuses**: `lib/api.ts` (`apiFetch`), `features/users/types.ts` (`PersonaProfile`), `features/synthetic-users/types.ts` (`PersonaGroup`)
**Requirement**: PERS-01, PERS-02, PERS-03, PERS-04, PERS-05, PERS-06, PERS-07

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Funções exportadas: `fetchGrupos`, `fetchPersonas`, `fetchPersona`, `deletePersona`, `deletePersonaBulk`, `updatePersonaGrupo`, `updateGrupoBulk`, `exportPersonasBulk`, `fetchPreview`, `updatePreview`, `deletePreview`, `clearPreview`
- [ ] Tipagem via interfaces derivadas dos schemas da API (`GeradorPayload`, `PersonaSavePayload`, etc.)
- [ ] Todas usam `apiFetch` com token do AuthProvider
- [ ] TypeScript compila sem erros
- [ ] Gate check passes: `cd apps/web && pnpm typecheck`

**Tests**: unit
**Gate**: quick

---

### T2: Create personas generation SSE service

**What**: Criar `features/personas/services/personas-sse.ts` com helpers para consumir endpoints SSE (`gerar-atributos`, `gerar-preview`, `confirmar-preview`, `gerar-direto`, `gerar`).
**Where**: `apps/web/src/features/personas/services/personas-sse.ts` (novo)
**Depends on**: T1
**Reuses**: `lib/api.ts` (para `API_BASE`), `AuthProvider` (token pattern)
**Requirement**: PERS-02, PERS-03

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Funções exportadas: `gerarAtributos`, `gerarPreview`, `confirmarPreview`, `gerarDireto`
- [ ] Cada função retorna um `AsyncGenerator` ou callback-based stream para iterar `data:` events
- [ ] Tipos de chunk definidos: `{ tipo: 'progresso' | 'persona' | 'erro' | 'fim', ... }`
- [ ] Suporte a `AbortController` para cancelamento
- [ ] TypeScript compila sem erros
- [ ] Gate check passes: `cd apps/web && pnpm typecheck`

**Tests**: unit
**Gate**: quick

---

### T3: Create `usePersonas` and `usePersonaGrupos` hooks

**What**: Criar hooks de data-fetching para personas e grupos, seguindo o padrão `useFetch` existente.
**Where**: `apps/web/src/features/personas/hooks/use-personas.ts` (novo)
**Depends on**: T1
**Reuses**: `features/admin/hooks/use-fetch.ts` (padrão), `providers/AuthProvider.ts` (`useAuth`)
**Requirement**: PERS-01, PERS-03

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Hook `usePersonaGrupos()` retorna `{ grupos, loading, error, refetch }`
- [ ] Hook `usePersonas(grupoId?)` retorna `{ personas, loading, error, refetch }`
- [ ] Hook `usePersonaPreview()` retorna `{ previews, loading, error, refetch }`
- [ ] Suporta invalidação via `invalidateKey` para re-fetch após mutações
- [ ] Testes unitários (mock de `apiFetch`) cobrindo happy path + error
- [ ] Gate check passes: `cd apps/web && pnpm test`
- [ ] Test count: ≥3 tests pass

**Tests**: unit
**Gate**: quick

---

### T4: Integrate HomePersonasView with real API [P]

**What**: Substituir `MOCK_PERSONA_GROUPS` por `usePersonaGrupos()` na listagem. Conectar ação de delete a `deletePersonaBulk`.
**Where**: `apps/web/src/features/synthetic-users/components/HomePersonasView.tsx` (modify)
**Depends on**: T3
**Reuses**: `usePersonaGrupos` (T3), `personas-api.ts` (T1)
**Requirement**: PERS-01, PERS-06, PERS-08

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Import de `MOCK_PERSONA_GROUPS` removido (ou usado como fallback em dev sem API)
- [ ] `usePersonaGrupos()` alimenta a listagem
- [ ] Estado de loading renderiza skeletons
- [ ] Ação de delete do `RunGroupHeader` chama `deletePersonaBulk` → refetch
- [ ] TypeScript compila sem erros
- [ ] Gate check passes: `cd apps/web && pnpm typecheck`

**Tests**: none (view integration — testado via UAT)
**Gate**: build

---

### T5: Integrate UsersView (persona selection) with real API [P]

**What**: Substituir `MOCK_USERS` por `usePersonas(grupoId)` na view de seleção. Conectar edição/exclusão a endpoints reais.
**Where**: `apps/web/src/features/users/UsersView.tsx` (modify)
**Depends on**: T3
**Reuses**: `usePersonas` (T3), `personas-api.ts` (T1), `use-persona-editing.ts`
**Requirement**: PERS-03, PERS-05, PERS-06

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Import de `MOCK_USERS` removido (ou fallback dev)
- [ ] `usePersonas()` filtrado por grupos do ReviewContext alimenta a lista
- [ ] `handleConfirmDelete` em `use-persona-editing` chama `deletePersona` API → refetch
- [ ] `handleSaveEdit` chama endpoint de update (se existir) ou salva localmente com warning
- [ ] Drag-and-drop entre grupos chama `updatePersonaGrupo` ou `updateGrupoBulk`
- [ ] TypeScript compila sem erros
- [ ] Gate check passes: `cd apps/web && pnpm typecheck`

**Tests**: none (view integration — testado via UAT)
**Gate**: build

---

### T6: Integrate PersonaExplorerModal with real API [P]

**What**: Substituir `MOCK_USERS` (fallback) no modal por personas reais. Conectar export PDF ao `bulk-export` da API.
**Where**: `apps/web/src/features/synthetic-users/components/PersonaExplorerModal.tsx` (modify), `SyntheticUsersGrid.tsx` (modify)
**Depends on**: T3
**Reuses**: `usePersonas` (T3), `personas-api.ts` (T1)
**Requirement**: PERS-04, PERS-07

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `SyntheticUsersGrid` passa personas reais (do hook ou prop) ao `PersonaExplorerModal` em vez de filtrar `MOCK_USERS`
- [ ] Export PDF mantém client-side (HTML print) mas opcionalmente oferece export JSON via `exportPersonasBulk` da API
- [ ] Import de `MOCK_USERS as DEFAULT_USERS` removido do modal
- [ ] TypeScript compila sem erros
- [ ] Gate check passes: `cd apps/web && pnpm typecheck`

**Tests**: none (view integration — testado via UAT)
**Gate**: build

---

### T7: Integrate delete actions (persona, grupo, disparo) [P]

**What**: Conectar todas as ações de exclusão (persona individual, grupo inteiro, disparo) aos endpoints reais com feedback adequado.
**Where**: `apps/web/src/components/shared/PersonaDeleteDialogs.tsx` (modify), `SyntheticUsersGrid.tsx` (modify)
**Depends on**: T1
**Reuses**: `personas-api.ts` (T1)
**Requirement**: PERS-06

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `PersonaDeleteDialogs` chama `deletePersona(id)` da API ao confirmar
- [ ] `RunGroupHeader` "Apagar disparo" chama `deletePersonaBulk(ids)` com IDs do grupo
- [ ] Toast de sucesso/erro exibido após resposta
- [ ] Refetch disparado via callback de invalidação
- [ ] TypeScript compila sem erros
- [ ] Gate check passes: `cd apps/web && pnpm typecheck`

**Tests**: none (UI action — testado via UAT)
**Gate**: build

---

### T8: Integrate ReviewAttributesView wizard with generation API

**What**: Substituir `startProcessing` (timer fake) pela chamada real a `gerar-atributos` + `gerar-preview` ou `gerar-direto`. Atualizar ReviewContext com progresso real.
**Where**: `apps/web/src/features/review/ReviewAttributesView.tsx` (modify), `providers/ReviewContext.tsx` (modify)
**Depends on**: T2, T4, T5
**Reuses**: `personas-sse.ts` (T2), `ReviewContext`
**Requirement**: PERS-02

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Clicar "Gerar" chama `gerarAtributos` → `gerarPreview` (ou `gerarDireto`) via SSE
- [ ] `ReviewContext.startProcessing` aceita um `AbortController` e atualiza `processingProgress` com chunks reais do SSE
- [ ] Navegação para `/personas/selection` ocorre após evento `tipo: 'fim'`
- [ ] Erros do stream exibem toast de erro e interrompem o fluxo
- [ ] Cancelamento (navegar away) aborta o stream
- [ ] TypeScript compila sem erros
- [ ] Gate check passes: `cd apps/web && pnpm typecheck`

**Tests**: unit (hook de SSE já testado em T2; aqui testa integração do context)
**Gate**: quick

---

### T9: Remove mock fallbacks and clean up `// @mock` markers

**What**: Remover imports de mocks (`MOCK_PERSONA_GROUPS`, `MOCK_USERS`, `MOCK_REVIEW_STATE`) das views integradas. Manter mocks nos arquivos de teste apenas.
**Where**: Multiple files (HomePersonasView, SyntheticUsersGrid, UsersView, PersonaExplorerModal, ReviewAttributesView, ReviewContext, BriefingStep)
**Depends on**: T4, T5, T6, T7, T8
**Reuses**: None
**Requirement**: All (cleanup)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Nenhum `// @mock` restante em arquivos de produção (permitido em `__tests__/` e `mocks/`)
- [ ] `ReviewContext` inicializa com `null` em vez de `MOCK_REVIEW_STATE`
- [ ] App não quebra sem dados — empty states funcionam corretamente
- [ ] TypeScript compila sem erros
- [ ] Gate check passes: `cd apps/web && pnpm typecheck && pnpm lint`

**Tests**: none
**Gate**: build

---

### T10: Add loading/error states for API failures

**What**: Garantir que todas as views integradas tratam estados de loading (skeleton), erro (banner + retry) e empty adequadamente com dados reais.
**Where**: `HomePersonasView.tsx`, `UsersView.tsx`, `ReviewAttributesView.tsx` (modify)
**Depends on**: T9
**Reuses**: `@aira/ui` (Skeleton, Button), padrão existente em `SyntheticUsersGrid` (loading state)
**Requirement**: PERS-01, PERS-03

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `HomePersonasView` exibe skeleton durante loading e mensagem de erro com retry em falha
- [ ] `UsersView` exibe skeleton e mensagem de erro
- [ ] Geração SSE mostra indicação de progresso real (não timer fake) e mensagem em caso de erro
- [ ] TypeScript compila sem erros
- [ ] Gate check passes: `cd apps/web && pnpm typecheck`

**Tests**: none (UI state — testado via UAT)
**Gate**: build

---

### T11: End-to-end validation (manual UAT)

**What**: Validar a integração completa rodando a app com a API real (ou staging) e percorrendo os fluxos P1.
**Where**: N/A (manual)
**Depends on**: T10
**Reuses**: None
**Requirement**: PERS-01 through PERS-08

**Tools**:
- MCP: NONE
- Skill: `verify`

**Done when**:
- [ ] `/personas` carrega grupos reais do banco
- [ ] "Criar novo" → wizard → gerar → SSE funciona e navega para `/personas/selection`
- [ ] `/personas/selection` exibe personas geradas filtradas por grupo
- [ ] Clicar em card abre `PersonaExplorerModal` com dados reais
- [ ] Delete persona/grupo/disparo funciona com feedback
- [ ] Feature flag desabilitada bloqueia criação
- [ ] Recarregar página no meio da jornada recupera estado (sessionStorage para steps parciais; API para dados persistidos)

**Tests**: manual UAT
**Gate**: build

---

## Parallel Execution Map

```
Phase 1 (Sequential — Foundation):
  T1 ──→ T2
  T1 ──→ T3

Phase 2 (Parallel — View Integration):
  T3 complete, then:
    ├── T4 [P]  HomePersonasView
    ├── T5 [P]  UsersView
    ├── T6 [P]  PersonaExplorerModal
    └── T7 [P]  Delete actions

Phase 3 (Sequential — Generation + Cleanup):
  T4, T5, T6, T7 complete, then:
    T8 ──→ T9 ──→ T10

Phase 4 (Validation):
  T10 complete, then:
    T11
```

**Parallelism constraint**: T4–T7 are parallel-safe (web unit tests use jsdom, no shared mutable state between views). T8–T10 are sequential because each depends on the prior integration being complete.

---

## Granularity Check

| Task | Scope | Status |
|------|-------|--------|
| T1: Create personas API service | 1 service file | ✅ Granular |
| T2: Create personas SSE service | 1 service file | ✅ Granular |
| T3: Create usePersonas hooks | 1 hooks file + tests | ✅ Granular |
| T4: Integrate HomePersonasView | 1 view file modify | ✅ Granular |
| T5: Integrate UsersView | 1 view file modify | ✅ Granular |
| T6: Integrate PersonaExplorerModal | 2 files modify (modal + grid) | ⚠️ OK — cohesive (modal + caller) |
| T7: Integrate delete actions | 2 files modify (dialogs + grid) | ⚠️ OK — cohesive (action + trigger) |
| T8: Integrate wizard generation | 2 files modify (view + context) | ⚠️ OK — tightly coupled state |
| T9: Remove mock fallbacks | ~7 files modify (search & replace) | ⚠️ OK — mechanical cleanup |
| T10: Add loading/error states | 3 views modify | ⚠️ OK — same pattern repeated |
| T11: E2E validation | Manual | ✅ N/A |

---

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram Shows | Status |
|------|-------------------|---------------|--------|
| T1 | None | None | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T1 | T1 → T3 | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |
| T5 | T3 | T3 → T5 | ✅ Match |
| T6 | T3 | T3 → T6 | ✅ Match |
| T7 | T1 | T1 → T7 (via Phase 2 after T3) | ⚠️ Clarification: T7 depends only on T1 (API service), not T3 (hooks). Diagram shows it in Phase 2 which starts after T3, but T7 could start after T1. Conservative: keep in Phase 2 for cleaner execution. ✅ OK |
| T8 | T2, T4, T5 | T4,T5,T6,T7 → T8, T2 → T8 | ✅ Match |
| T9 | T4, T5, T6, T7, T8 | T8 → T9 | ✅ Match (T8 depends on T4-T7 transitively) |
| T10 | T9 | T9 → T10 | ✅ Match |
| T11 | T10 | T10 → T11 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
|------|-----------|-----------------|-----------|--------|
| T1 | web services (new) | Unit (Vitest jsdom) | unit | ✅ OK |
| T2 | web services (new) | Unit (Vitest jsdom) | unit | ✅ OK |
| T3 | web hooks (new) | Unit (Vitest jsdom) | unit | ✅ OK |
| T4 | web components (modify) | Unit (Vitest jsdom) | none | ⚠️ Acceptable — modifying existing view with no existing tests; integration verified via UAT (T11) |
| T5 | web components (modify) | Unit (Vitest jsdom) | none | ⚠️ Acceptable — same rationale as T4 |
| T6 | web components (modify) | Unit (Vitest jsdom) | none | ⚠️ Acceptable — same rationale as T4 |
| T7 | web components (modify) | Unit (Vitest jsdom) | none | ⚠️ Acceptable — same rationale as T4 |
| T8 | web hooks + providers (modify) | Unit (Vitest jsdom) | unit | ✅ OK |
| T9 | web (cleanup) | N/A | none | ✅ OK |
| T10 | web components (modify) | Unit (Vitest jsdom) | none | ⚠️ Acceptable — UI state only |
| T11 | N/A | Manual | manual UAT | ✅ OK |

**Note on T4–T7, T10**: The existing views (`HomePersonasView`, `UsersView`, `PersonaExplorerModal`) have **zero test coverage** today (confirmed in CONCERNS.md #7 and TESTING.md maturity). Adding unit tests for view-level integration would be ideal but is outside the scope of this integration task — the service layer (T1–T3) is where we invest in tests. View correctness is validated via T11 (UAT).

---

## Commit Plan

| Task | Commit Message |
|------|---------------|
| T1 | `feat(web): add personas API service layer` |
| T2 | `feat(web): add personas SSE streaming service` |
| T3 | `feat(web): add usePersonas and usePersonaGrupos hooks` |
| T4 | `feat(web): integrate HomePersonasView with real API` |
| T5 | `feat(web): integrate UsersView with personas API` |
| T6 | `feat(web): integrate PersonaExplorerModal with real data` |
| T7 | `feat(web): connect delete actions to personas API` |
| T8 | `feat(web): integrate persona generation wizard with SSE` |
| T9 | `refactor(web): remove mock fallbacks from personas views` |
| T10 | `feat(web): add loading and error states for API integration` |
| T11 | N/A (validation, no commit) |

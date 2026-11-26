# Retry Automático Após Refresh em 401 Tasks

**Design**: `.specs/features/auth-401-refresh-retry/design.md`
**Status**: Done

**Commits**:
- T1: `0f252a1f` — fix(auth): adiciona módulo auth-session com lock single-flight de refresh
- T2: `5c66dd8e` — fix(auth): expõe refreshAccessToken no AuthProvider e registra na ponte auth-session
- T3: `634dd536` — fix(auth): apiFetch refaz requisição automaticamente após refresh bem-sucedido em 401
- T4: `d36c4642` — test(auth): cobre fluxo ponta-a-ponta de retry único após refresh em 401

**Nota de ambiente (histórico)**: no momento da implementação (T1-T4), o gate check oficial (`pnpm test`) estava bloqueado pelo problema pré-existente de lockfile (`jsdom`→`undici@8.5.0` incompatível). Verificação feita via `--environment=node` ou revisão manual linha a linha.

**Atualização 2026-07-03 (commit `9485c8b5`)**: o lockfile foi corrigido (override `jsdom>undici: ^7.25.0` escopado, sem reabrir o CVE das dependências reais). `pnpm test` roda de verdade agora. Rodando o gate oficial contra os 4 arquivos de teste desta feature: **25/25 passaram** — mas 2 testes de T4 (`AuthProvider.401-retry.test.tsx`, cenários de single-flight concorrente e anti-loop) tinham um bug real na contagem de chamadas de refresh (contavam também o refresh do boot do `AuthProvider`, não só o reativo sob teste) — corrigido em `0d38bcf9`. Nenhuma mudança foi necessária no código de produção (`auth-session.ts`, `api.ts`, `AuthProvider.tsx`) — só nos testes.

---

## Execution Plan

### Phase 1: Foundation (Sequential)

```
T1
```

### Phase 2: Core Implementation (Parallel OK)

```
     ┌→ T2 ─┐
T1 ──┤      ├──→ T4
     └→ T3 ─┘
```

### Phase 3: Integration Verification (Sequential)

```
T2, T3 → T4
```

---

## Task Breakdown

### T1: Criar módulo-ponte `auth-session.ts` (single-flight refresh)

**What**: Novo módulo fora do React com `setAuthRefreshHandler` (registro) e `requestSingleFlightRefresh` (lock compartilhado) — a ponte que `apiFetch` e `AuthProvider` vão usar para se comunicar sem import circular.
**Where**: `apps/web/src/lib/auth-session.ts`
**Depends on**: None
**Reuses**: Nenhum código existente — módulo novo e mínimo por design (ver design.md)
**Requirement**: REFRESH-06, REFRESH-07, REFRESH-08

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [ ] `setAuthRefreshHandler(fn: (() => Promise<string | null>) | null): void` implementado
- [ ] `requestSingleFlightRefresh(): Promise<string | null>` implementado: sem handler registrado → resolve `null`; com handler → 1ª chamada dispara `fn()`, chamadas concorrentes enquanto a promise está pendente reusam a MESMA promise (não chamam `fn()` de novo); após resolver (sucesso ou falha), a próxima chamada dispara uma NOVA execução de `fn()`
- [ ] Zero import de React ou de `api.ts`/`AuthProvider.tsx` (evita ciclo)
- [ ] Gate check passa: `cd apps/web && pnpm test -- auth-session`
- [ ] Contagem de testes: pelo menos 4 casos (sem handler, sucesso, falha, coalescência de N chamadas concorrentes)

**Tests**: unit
**Gate**: quick

**Verify**:
```bash
cd apps/web && pnpm vitest run src/lib/auth-session.test.ts
```
Esperado: todos os testes passam, incluindo um teste que dispara 3 chamadas concorrentes de `requestSingleFlightRefresh()` com um `fn` mockado (`vi.fn()`) e verifica `fn` foi chamado exatamente 1 vez.

**Commit**: `fix(auth): adiciona módulo auth-session com lock single-flight de refresh`

---

### T2: Expor `refreshAccessToken` no `AuthProvider` e registrar na ponte [P]

**What**: Extrair o refresh de rede de `refreshForTenant` para uma função compartilhada; adicionar `refreshAccessToken()` que devolve o novo token (ou `null`), participa do `refreshSeq` existente e é registrada em `auth-session.ts` via `useEffect`.
**Where**: `apps/web/src/providers/AuthProvider.tsx` (modifica), `apps/web/src/providers/AuthProvider.refresh.test.tsx` (estende)
**Depends on**: T1
**Reuses**: `setTokensInternal`, `refreshSeq`, `csrfHeader`, `customerIdHeader`, `storedSelectedCustomer` (todos já existentes no arquivo, ver design.md)
**Requirement**: REFRESH-03, REFRESH-09

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [ ] `refreshAccessToken(): Promise<string | null>` implementado, usando o mesmo `refreshSeq` de `refreshForTenant` (latest-wins) para não colidir com trocas de tenant concorrentes
- [ ] Em sucesso: chama `setTokensInternal` (mesmo efeito colateral de `refreshForTenant`) e retorna o novo `access_token`
- [ ] Em falha (rede ou não-ok): zera `accessToken`/`user` (mesmo efeito hoje feito no catch de `refreshForTenant`) e retorna `null`
- [ ] `refreshForTenant` continua funcionando exatamente como hoje (nenhuma regressão nos testes existentes de troca de tenant/boot)
- [ ] Novo `useEffect` registra `refreshAccessToken` via `setAuthRefreshHandler` no mount e desregistra (`null`) no unmount
- [ ] Gate check passa: `cd apps/web && pnpm test -- AuthProvider`
- [ ] Contagem de testes: testes existentes de `AuthProvider.refresh.test.tsx` continuam passando + no mínimo 3 novos (sucesso atualiza estado e retorna token; falha zera estado e retorna null; handler é registrado/desregistrado)

**Tests**: unit
**Gate**: quick

**Verify**:
```bash
cd apps/web && pnpm vitest run src/providers/AuthProvider.refresh.test.tsx
```
Esperado: todos os testes passam (existentes + novos), nenhum teste de `refreshForTenant`/boot quebrado.

**Commit**: `fix(auth): expõe refreshAccessToken no AuthProvider e registra na ponte auth-session`

---

### T3: Adicionar retry único em `apiFetch` após 401 [P]

**What**: `apiFetch` passa a chamar `requestSingleFlightRefresh()` quando recebe 401 numa chamada autenticada (`token` presente, não é rota `/auth/*`), e refaz a chamada original exatamente 1 vez com o novo token se o refresh tiver sucesso.
**Where**: `apps/web/src/lib/api.ts` (modifica), `apps/web/src/lib/api.test.ts` (novo ou estendido, conforme existir)
**Depends on**: T1
**Reuses**: `ApiError`, `getCookie`, montagem de headers existente (ver design.md — só adiciona o branch de 401 dentro do `if (!res.ok)`)
**Requirement**: REFRESH-01, REFRESH-02, REFRESH-04, REFRESH-05

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [ ] `apiFetch` mantém assinatura pública inalterada; implementação interna vira `doFetch(path, init, attempt)` com `apiFetch` chamando `doFetch(path, init, 0)`
- [ ] 401 com `token` presente, `attempt === 0` e `!isAuthPath` → chama `requestSingleFlightRefresh()` (mockável via `vi.mock('./auth-session')` nos testes desta task)
- [ ] Refresh retorna token novo → refaz a chamada original com `doFetch(path, { ...init, token: newToken }, 1)`, incluindo releitura do cookie CSRF (não usa valor em cache)
- [ ] Refresh retorna `null` → propaga `ApiError(401, ...)` original (comportamento de hoje)
- [ ] 401 na chamada já retried (`attempt === 1`) → propaga `ApiError(401, ...)` direto, SEM chamar `requestSingleFlightRefresh()` de novo
- [ ] 401 sem `token` (chamada não autenticada) → propaga `ApiError(401, ...)` direto, sem tentar refresh
- [ ] Testado para `GET` e para um verbo com body (`POST`) — confirma que o retry funciona para ambos
- [ ] Gate check passa: `cd apps/web && pnpm test -- api`
- [ ] Contagem de testes: pelo menos 6 novos casos cobrindo os itens acima, além dos testes existentes de `apiFetch` continuando a passar

**Tests**: unit
**Gate**: quick

**Verify**:
```bash
cd apps/web && pnpm vitest run src/lib/api.test.ts
```
Esperado: todos os testes passam; teste específico confirma que `fetch` (mockado) é chamado 2x (original + retry) quando o refresh mockado tem sucesso, e 1x quando falha.

**Commit**: `fix(auth): apiFetch refaz requisição automaticamente após refresh bem-sucedido em 401`

---

### T4: Teste de integração ponta-a-ponta (401 → refresh único → retry / logout)

**What**: Suite de teste exercitando `AuthProvider` real + `apiFetch` real juntos (sem mockar `auth-session.ts`), confirmando que a fiação entre T2 e T3 funciona: retry transparente em sucesso, refresh único para N chamadas 401 concorrentes, e limpeza de sessão (equivalente a logout) quando o refresh falha.
**Where**: `apps/web/src/providers/AuthProvider.401-retry.test.tsx` (novo)
**Depends on**: T2, T3
**Reuses**: Padrões de mock de `fetch`/cookie já usados em `AuthProvider.refresh.test.tsx` (`fakeJwt`, `jsonResponse`, `setCookie`)
**Requirement**: REFRESH-01, REFRESH-02, REFRESH-06, REFRESH-07, REFRESH-08, REFRESH-09, REFRESH-10, REFRESH-11

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [ ] Cenário: 1 chamada `apiFetch` com token expirado → `fetch` mockado devolve 401 na chamada de negócio, depois 200 no `/auth/refresh`, depois 200 no retry → resultado final é o dado esperado, sem erro visível ao chamador
- [ ] Cenário: 3 chamadas `apiFetch` concorrentes (todas 401) → apenas 1 `POST /auth/refresh` disparado no mock de `fetch` → todas as 3 completam com sucesso após o mesmo refresh
- [ ] Cenário: `/auth/refresh` retorna 401 → `apiFetch` original propaga `ApiError(401)` E o estado do `AuthProvider` (`user`/`accessToken` via `useAuth()`) fica `null` (equivalente a logout local)
- [ ] Cenário: retry (2ª tentativa) também retorna 401 → não dispara um segundo `/auth/refresh` (assert de contagem de chamadas ao mock)
- [ ] Gate check passa: `cd apps/web && pnpm test -- AuthProvider.401-retry`
- [ ] Contagem de testes: 4 cenários acima, todos passando

**Tests**: unit
**Gate**: quick

**Verify**:
```bash
cd apps/web && pnpm vitest run src/providers/AuthProvider.401-retry.test.tsx
```
Esperado: 4/4 testes passam. Se o ambiente de teste do `apps/web` estiver bloqueado pela incompatibilidade de lockfile conhecida (jsdom→undici, ver memória do projeto), reportar explicitamente essa causa pré-existente em vez de tentar corrigi-la nesta feature.

**Commit**: `test(auth): cobre fluxo ponta-a-ponta de retry único após refresh em 401`

---

## Parallel Execution Map

```
Phase 1 (Sequential):
  T1

Phase 2 (Parallel):
  T1 complete, then:
    ├── T2 [P]  (AuthProvider.tsx)
    └── T3 [P]  (api.ts)
  } Arquivos distintos, cada um testado com auth-session.ts mockado — sem estado mutável compartilhado entre os dois testes

Phase 3 (Sequential):
  T2, T3 complete, then:
    T4  (integração real, sem mocks de auth-session.ts)
```

---

## Task Granularity Check

| Task                          | Scope                          | Status      |
| ------------------------------ | -------------------------------- | ------------ |
| T1: Criar auth-session.ts      | 1 módulo novo                   | ✅ Granular |
| T2: refreshAccessToken + registro | 1 arquivo (extração + 1 função nova + 1 efeito) | ✅ Granular |
| T3: Retry em apiFetch           | 1 arquivo (1 função modificada) | ✅ Granular |
| T4: Teste de integração         | 1 arquivo de teste novo          | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows       | Status    |
| ---- | ----------------------- | -------------------- | --------- |
| T1   | None                     | (nenhuma seta de entrada) | ✅ Match |
| T2   | T1                       | T1 → T2               | ✅ Match |
| T3   | T1                       | T1 → T3               | ✅ Match |
| T4   | T2, T3                   | T2 → T4, T3 → T4       | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer Created/Modified                | Matrix Requires                    | Task Says | Status |
| ---- | --------------------------------------------- | ------------------------------------- | --------- | ------ |
| T1: auth-session.ts | web hooks/services (`src/lib/*.ts`)      | Unit (Vitest) — `pnpm test`           | unit      | ✅ OK  |
| T2: AuthProvider.tsx | web hooks/services (`src/providers/*.tsx`) | Unit (Vitest jsdom) — `pnpm test`  | unit      | ✅ OK  |
| T3: api.ts           | web hooks/services (`src/lib/*.ts`)      | Unit (Vitest) — `pnpm test`           | unit      | ✅ OK  |
| T4: integração AuthProvider+apiFetch | web hooks/services (categoria mais próxima; projeto não tem tier "integration" separado para `web`) | Unit (Vitest jsdom) — `pnpm test` | unit | ✅ OK |

---

## Notes

- Nenhuma task tem `Tests: none` — o projeto não define camada "none" para `apps/web`.
- Todas as tasks são `Parallel-Safe: Sim` por padrão (web/jsdom isolado por arquivo, per `TESTING.md`); T2 e T3 rodam em paralelo na Phase 2 porque não compartilham arquivo nem estado mutável em runtime de teste.
- Gate check de todas as tasks: `cd apps/web && pnpm test -- <filtro>`. Gate de fase completa (após T4): `cd apps/web && pnpm test && pnpm typecheck && pnpm lint` — lembrando da ressalva de ambiente já registrada em memória (lockfile jsdom/undici quebra `pnpm test`; `apps/web` também não tem eslint como devDependency, quebrando `pnpm lint`). Se algum desses comandos falhar por essa causa pré-existente, reportar e não tentar corrigir dentro desta feature.

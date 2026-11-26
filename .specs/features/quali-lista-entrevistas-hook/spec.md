# Spec — Ajustar o carregamento da lista de entrevistas (hook `useEntrevistas`, padrão `useAdminDashboard`)

**Feature slug:** `quali-lista-entrevistas-hook`
**Sizing:** Medium → frontend `apps/web` apenas (React 19 + Vite). 3 arquivos.
**App(s):** `apps/web`
**Status:** Aguardando aprovação da spec (não iniciar Execute antes — ver
[[feedback_tlc_spec_confirm_before_implement]])

> No domínio do produto, **"pesquisa quali" (frontend) ≡ "entrevista" (backend)**. A spec usa
> "pesquisa" na UX e "entrevista" no backend/hook.

---

## Problem Statement

Na página **Pesquisas Quali** (`/quali` → `HomeQualiView`), o carregamento da lista de entrevistas é
feito **inline**, fora do padrão canônico de data-fetching do app:

- `loadResearches` (`HomeQualiView.tsx:72-79`) é um `useCallback` com `.then/.catch/.finally` e três
  `useState` manuais (`allResearches`/`isLoading`/`error`).
- **Não há dedup nem guarda de race**: em `StrictMode` (dev) o effect dispara duas vezes, e ao trocar
  de tenant/token uma resposta obsoleta em voo pode sobrescrever a atual (sem `fetchedKeyRef`).
- O recarregamento é ad-hoc: `loadResearches()` é chamado à mão no `useEffect` inicial
  (`:81-83`), após o delete (`handleDeleteResearch`, `:89-95`) e no botão "Tentar novamente"
  (`:239`).

Enquanto isso, o app já tem um **padrão canônico**: `useAdminDashboard` (`features/admin/hooks/
use-admin-dashboard.ts`) envolve o `useFetch` (`features/admin/hooks/use-fetch.ts`), que resolve
dedup + guarda de race via `fetchedKeyRef`, `loading` honesto, refetch por mudança de chave e
`mapperFn` tipado. O vizinho `useEntrevistaResultados` (`features/research/hooks/
use-entrevista-resultados.ts`) **já aplica esse mesmo padrão estendido** com tenant + `refetch()`.

Queremos **extrair o carregamento da lista para um hook dedicado `useEntrevistas`**, espelhando o
`useAdminDashboard`/`useEntrevistaResultados`, eliminando o boilerplate inline e fechando os buracos
de race/dedup — sem mudar a UX visível.

## Goals

- [ ] Criar `useEntrevistas()` em `features/research/hooks/`, seguindo o padrão `useFetch`
      (`fetchedKeyRef` para dedup + guarda de race), retornando `{ data, loading, error, refetch }`.
- [ ] O hook escopa por tenant: dobra `accessToken` **e** `currentTenantId` na chave e passa o tenant
      a `fetchEntrevistas(token, customerId)` (header `x-customer-id`), igual a `useEntrevistaResultados`.
- [ ] O `mapperFn` do hook faz o `rows.map(entrevistaToQualiCard)` na borda; `data` é
      `QualiCardData[] | null`.
- [ ] `HomeQualiView` consome o hook e **remove** `loadResearches` inline e os três `useState`
      manuais de lista; delete e "Tentar novamente" passam a chamar `refetch()`.
- [ ] Zero mudança de UX: loading (skeletons), empty-state, erro com retry e filtro de busca
      continuam idênticos.
- [ ] Teste do hook cobrindo: token nulo→preenchido, dedup (StrictMode), guarda de race ao trocar
      tenant, e `refetch()`.

## Decisões (confirmadas com o usuário)

| Tema | Decisão |
| ---- | ------- |
| Abordagem | **Hook dedicado `useEntrevistas`** espelhando `useEntrevistaResultados` (mesma feature). **Não** generalizar o `useFetch` compartilhado — está em rework em [[padronizar-hooks-fetching]] e tem maior blast-radius. |
| Refetch | **Expor `refetch()`** no hook; `HomeQualiView` o usa após delete e no botão de erro, substituindo o `loadResearches()` inline. |
| Mapeamento | `entrevistaToQualiCard` roda **dentro** do hook (mapperFn), como o `mapKpis` do `useAdminDashboard`. |

## Out of Scope

| Item | Motivo |
| --- | --- |
| Generalizar/alterar o `useFetch` canônico (`features/admin/hooks/use-fetch.ts`) | Decisão de contexto; tocado em [[padronizar-hooks-fetching]]. |
| Migrar outros hooks/telas para o padrão | Esta spec cobre só a lista de entrevistas. |
| Mudanças no backend / em `fetchEntrevistas` ou `entrevistaToQualiCard` | Reaproveitados como estão; sem alteração de contrato. |
| `toast` de erro no carregamento da lista | Mantém o padrão atual (erro inline + "Tentar novamente"); lista não é ação direta do usuário. |
| Paginação/scroll infinito | A tela não pagina (decisão herdada). |

---

## User Stories

### P1: Carregamento da lista pelo hook `useEntrevistas` (padrão canônico) ⭐ MVP

**User Story:** Como mantenedor do frontend, quero que a lista de pesquisas em `/quali` carregue por um
hook dedicado seguindo o padrão `useAdminDashboard`/`useFetch`, para eliminar o boilerplate inline e
os buracos de dedup/race.

**Why P1:** É o core do pedido — padronizar o carregamento e fechar as brechas de race/StrictMode.

**Acceptance Criteria:**

1. WHEN o `HomeQualiView` monta com `accessToken` ainda `null` e o token chega depois (via
   `/auth/refresh`) THEN o `useEntrevistas` SHALL disparar o fetch assim que o `accessToken` ficar
   disponível, mantendo `loading=true` até a resposta.
2. WHEN o effect roda duas vezes em `StrictMode` para a mesma chave (`token::tenant::reloadKey`)
   THEN o hook SHALL disparar **uma única** request (dedup via `fetchedKeyRef`).
3. WHEN `accessToken` ou `currentTenantId` mudam antes de a resposta anterior chegar THEN a resposta
   obsoleta SHALL ser descartada (guarda de race por igualdade de chave) e o hook SHALL re-buscar com
   o novo valor.
4. WHEN a request conclui com sucesso THEN `data` SHALL ser `rows.map(entrevistaToQualiCard)`
   (`QualiCardData[]`) e `loading` SHALL virar `false`.
5. WHEN a request falha THEN `error` SHALL receber "Não foi possível carregar as pesquisas." e
   `loading` SHALL virar `false` (mesma mensagem atual).
6. WHEN o hook é montado THEN ele SHALL enviar o header `x-customer-id` com `currentTenantId` quando
   houver (via `fetchEntrevistas(token, customerId)`), preservando o isolamento multi-tenant.

**Independent Test:** teste de hook (vitest + RTL `renderHook`) simulando `accessToken` nulo→preenchido
(fetch ocorre 1×), StrictMode double-invoke (1 request), troca de tenant (descarta resposta antiga,
re-busca), e falha (seta `error`, `loading=false`).

---

### P2: `HomeQualiView` consome o hook e expõe `refetch()`

**User Story:** Como usuário da `/quali`, quero que a tela continue idêntica (loading, lista, vazio,
erro com retry, busca), agora alimentada pelo hook — e que apagar uma pesquisa recarregue a lista.

**Why P2:** Sem a troca no componente o hook não tem efeito; e o delete/retry precisam do `refetch`.

**Acceptance Criteria:**

1. WHEN `HomeQualiView` renderiza THEN ele SHALL obter `{ data, loading, error, refetch }` de
   `useEntrevistas()` e **não** declarar mais `allResearches`/`isLoading`/`error` locais nem
   `loadResearches`.
2. WHEN a lista carrega THEN o filtro de busca (`researches` via `useMemo`) SHALL operar sobre
   `data ?? []`, preservando o comportamento atual.
3. WHEN o usuário apaga uma pesquisa (`handleDeleteResearch`) THEN após o `deleteEntrevista` resolver o
   componente SHALL chamar `refetch()` (substituindo `loadResearches()`).
4. WHEN o carregamento falha e o usuário clica "Tentar novamente" (`HomeQualiView.tsx:239`) THEN o
   handler SHALL chamar `refetch()`.
5. WHEN a lista está carregando THEN `SyntheticUsersGrid` SHALL receber `isLoading={loading}` e os
   estados de empty/erro SHALL renderizar com a mesma lógica de hoje (`error` → bloco de erro;
   `!loading && researches.length === 0` → `SyntheticUsersEmptyState`).

**Independent Test:** abrir `/quali` → skeletons → lista real; apagar uma pesquisa → lista recarrega;
forçar erro → bloco de erro + "Tentar novamente" refaz a chamada; buscar por título filtra.

---

## Edge Cases

- WHEN `accessToken` cai para `null` (logout) com um fetch em voo THEN o hook SHALL descartar a
  resposta pendente (chave não bate) e não setar state após o token cair.
- WHEN o usuário troca de tenant duas vezes em sequência rápida THEN apenas o resultado da **última**
  request SHALL ser aplicado (sem flicker da lista do tenant anterior).
- WHEN a resposta é vazia (`[]`) THEN `data` SHALL ser `[]` e a tela SHALL mostrar o empty-state
  (`researches.length === 0`), não erro.
- WHEN `refetch()` é chamado durante um load em andamento THEN a chave (`reloadKey++`) muda, a request
  anterior é descartada e uma nova dispara (sem corromper `loading`).

---

## Requirement Traceability

| Requirement ID | Story | Fase | Status |
| --- | --- | --- | --- |
| QLEH-01 | P1: `useEntrevistas` dispara ao token ficar disponível; `loading` honesto | - | Pending |
| QLEH-02 | P1: dedup via `fetchedKeyRef` (StrictMode) | - | Pending |
| QLEH-03 | P1: guarda de race + refetch ao mudar token/tenant | - | Pending |
| QLEH-04 | P1: `mapperFn` = `entrevistaToQualiCard`; `data: QualiCardData[]` | - | Pending |
| QLEH-05 | P1: erro setado + `loading=false` na falha (mensagem atual) | - | Pending |
| QLEH-06 | P1: tenant scoping (`x-customer-id`) preservado | - | Pending |
| QLEH-07 | P2: `HomeQualiView` consome o hook; remove estado/loader inline | - | Pending |
| QLEH-08 | P2: filtro de busca sobre `data ?? []` | - | Pending |
| QLEH-09 | P2: delete → `refetch()` | - | Pending |
| QLEH-10 | P2: "Tentar novamente" → `refetch()` | - | Pending |
| QLEH-11 | P2: estados loading/empty/erro idênticos | - | Pending |

**ID format:** `QLEH-NN` · **Status:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 11 total, 0 mapeados a tasks (Tasks implícita — Medium).

---

## Arquivos prováveis (referência para o Execute)

- **Novo:** `apps/web/src/features/research/hooks/use-entrevistas.ts` — `useEntrevistas()`, espelhando
  `use-entrevista-resultados.ts`: `useAuth`/`useTenant`, `fetchedKeyRef`, `reloadKey`+`refetch`,
  `mapperFn = (rows) => rows.map(entrevistaToQualiCard)`, retorno
  `{ data: QualiCardData[] | null, loading, error, refetch }`.
- **Novo:** `apps/web/src/features/research/hooks/use-entrevistas.test.tsx` — vitest + `renderHook`
  (mock de `fetchEntrevistas`), cobrindo QLEH-01..06.
- **Editar:** `apps/web/src/features/synthetic-users/components/HomeQualiView.tsx` — trocar o bloco
  `:50-95` (estados + `loadResearches` + `useEffect`) pelo `useEntrevistas()`; `researches` sobre
  `data ?? []`; delete e "Tentar novamente" → `refetch`.

---

## Success Criteria

- [ ] Lista de `/quali` carrega via `useEntrevistas` numa carga direta/reload — sem spinner infinito,
      sem double-fetch em StrictMode.
- [ ] Trocar de tenant re-busca e descarta resposta obsoleta (sem flicker da lista anterior).
- [ ] Apagar pesquisa e "Tentar novamente" usam `refetch()`; UX (loading/empty/erro/busca) idêntica.
- [ ] `HomeQualiView` sem `allResearches`/`isLoading`/`error` locais nem `loadResearches`.
- [ ] Build verde + teste novo do hook passando.

# Padronizar Hooks de Data-Fetching (corrigir `useFetch` + read-only) — Specification

## Problem Statement

Foi extraído um hook genérico `useFetch` (`apps/web/src/features/admin/hooks/use-fetch.ts`) para
abstrair `fetch + loading + error`, e o `useAdminDashboard` passou a consumi-lo. Porém a refatoração
**introduziu uma regressão de severidade alta**: o `useAdminDashboard` pode ficar preso em
`loading=true` / `data=null` para sempre numa carga direta da página. Além disso, os ~18 hooks de
fetching do app seguem **padrões divergentes** (guarda de race, tratamento de erro, cliente HTTP,
shape de retorno), o que dificulta manutenção e esconde bugs.

Esta spec tem dois objetivos: **(1) corrigir o `useFetch`** para que seja uma base confiável, e
**(2) estabelecer o padrão único de fetching read-only** (sobre o `useFetch` corrigido), migrando os
hooks read-only simples e fixando uma convenção de tratamento de erro. Famílias mais complexas
(paginação incremental, filtros, CRUD, holdouts em `fetch` nativo) ficam **fora de escopo** e serão
tratadas em specs futuras.

### Diagnóstico técnico (achados da análise)

**Bug crítico no `useFetch` (`use-fetch.ts`)** — confirmado contra o `AuthProvider`:

- `accessToken` inicia `null` (`AuthProvider.tsx:161`) e só é preenchido **assincronamente** após o
  `/auth/refresh` no mount (`AuthProvider.tsx:180+`).
- O `useEffect` do `useFetch` tem deps `[]` (roda **uma vez**); `loadData` faz `if (!accessToken) return`
  **antes** de qualquer `setLoading`.
- Sequência numa carga direta/reload: mount → token `null` → `loadData` retorna cedo (sem fetch, sem
  tocar `loading`) → token chega depois → o effect `[]` **não re-executa** → `loading` fica preso em
  `true` e `data` em `null`. Só "funciona" em navegação client-side com token já em memória.

**Defeitos secundários no mesmo arquivo:**

- `return () => { alive = false }` é retornado de dentro da função `async` (vira valor da Promise),
  **não** do `useEffect` → a guarda de race `alive` é **código morto**.
- `mapperFn: Function` ignora os generics `<TDataState, TResponseData>` → sem type-safety na borda
  de mapeamento (camelCase API → shape da UI).
- Não há refetch quando `url` ou `accessToken` mudam.

**Divergência entre os demais hooks** (contexto que motiva a padronização):

| Eixo | Padrões coexistindo hoje |
| --- | --- |
| Guarda de race | `alive` flag + `reqIdRef` (audit/system-errors/overdue) · nada (mocks) · `useFetch` com guarda morta |
| Tratamento de erro | string no state · string + `toast.error` · **catch silencioso** (`use-internal-members`, `use-email-scenarios`) |
| Cliente HTTP | `apiFetch` (maioria) · `fetch` nativo (`use-email-*`, `PlansProvider`) · service layer (workspaces) |
| Shape de retorno | `{data,loading,error}` · `{data,total,loading,error}` · `{items,total,hasMore,loadMore}` · `{members,page,setPage,...}` · context delegate |

> Nota: os previews `useGlobalAuditEvents` / `useSystemErrors` / `useOverdueInvoices` **não estão
> quebrados** — já colocam `[accessToken, limit]` nas deps e usam flag `alive`. Migrá-los é ganho de
> consistência/DRY, não correção de bug. O único hook efetivamente quebrado é o `useAdminDashboard`,
> por consumir o `useFetch`.

## Goals

- [ ] Corrigir o `useFetch` para buscar de forma confiável: refetch quando `accessToken`/`url` mudam,
      sem ficar preso em `loading`, com guarda de race **efetiva** e `mapperFn` tipado.
- [ ] Restaurar o funcionamento do `useAdminDashboard` numa carga direta da página (regressão).
- [ ] Tornar o `useFetch` corrigido a **fonte única** para GETs read-only simples no app web.
- [ ] Migrar os hooks read-only de preview (`useGlobalAuditEvents`, `useSystemErrors`,
      `useOverdueInvoices`) para o `useFetch`, preservando o campo `total`.
- [ ] Fixar e aplicar a **convenção de tratamento de erro**: `setError` sempre + `toast` em ação do
      usuário; **proibido** `catch {}` silencioso nos hooks em escopo.
- [ ] Documentar a convenção de fetching read-only para futuras migrações.

## Decisões de contexto (capturadas com o usuário)

| Tema | Decisão |
| ---- | ------- |
| Abordagem técnica | **Hand-rolled** — manter e evoluir a família `useFetch` própria (sobre `apiFetch`). **Não** adotar TanStack Query / SWR. |
| Amplitude | **Foco: corrigir + read-only**. Migrar apenas os hooks read-only simples. Paginação incremental, filtros, CRUD e holdouts em `fetch` nativo ficam fora desta spec. |
| Erro/UX | **Padronizar nesta spec**: `setError` sempre no state; `toast.error` quando o fetch é disparado por ação direta do usuário; proibir `catch {}` vazio nos hooks em escopo. |

## Out of Scope

Explicitamente excluído. Documentado para evitar scope creep.

| Item | Motivo |
| ---- | ------ |
| Variantes paginada e filtrada | _Era_ fora de escopo. **Realizadas depois e unificadas** num único `useFilteredFetch` (opção `accumulate` cobre incremental + page-replace); ver design. Resta migrar `use-internal-members` e os `*Paginated` inline de audit/overdue. |
| Hooks com mutações / CRUD (`use-customer-members`, `use-mjv-assignments`, `use-workspaces`) | `invite/update/remove/refresh` fora do escopo read-only. |
| Migrar holdouts em `fetch` nativo p/ `apiFetch` (`use-email-scenarios`, `use-email-templates`, `PlansProvider`) | Tocam settings/providers com cache próprio; risco de regressão. Catalogados como débito. |
| Hooks mock (`use-dashboard`, `use-tenant-billing`, `use-tenant-overview`) e storage (`use-invite-template`) | Não fazem fetch real. |
| Adoção de biblioteca de data-fetching (TanStack Query, SWR) | Decisão de contexto: manter hand-rolled. |
| Corrigir o catch silencioso de `use-email-scenarios` | É holdout em `fetch` nativo → fora de escopo (vira débito). |

---

## User Stories

### P1: Corrigir o `useFetch` e destravar o `useAdminDashboard` ⭐ MVP

**User Story**: Como **mjv-admin**, quero que o dashboard global carregue os dados de forma confiável
ao abrir/recarregar a página, para não ficar travado num spinner infinito.

**Why P1**: É uma regressão ativa introduzida pela refatoração. Sem isso, a tela de dashboard fica
inutilizável numa carga direta — é o slice vertical demonstrável.

**Acceptance Criteria**:

1. WHEN o componente monta com `accessToken` ainda `null` e o token chega depois (via `/auth/refresh`)
   THEN o `useFetch` SHALL disparar o fetch assim que o `accessToken` ficar disponível.
2. WHEN o fetch ainda não foi disparado por ausência de token THEN `loading` SHALL permanecer `true`
   (estado de carregamento honesto), e WHEN o fetch conclui THEN `loading` SHALL virar `false`.
3. WHEN o componente desmonta ou `accessToken`/`url` muda antes da resposta chegar THEN o resultado
   obsoleto SHALL ser descartado (guarda de race **efetiva**, não código morto).
4. WHEN `url` ou `accessToken` mudam THEN o `useFetch` SHALL re-buscar com o novo valor.
5. WHEN `mapperFn` é passado THEN ele SHALL ser tipado como `(res: TResponseData) => TDataState`
   (sem `Function` solto), preservando os generics.
6. WHEN a request falha THEN `error` SHALL receber a mensagem (string) e `loading` SHALL virar `false`.
7. WHEN o `useAdminDashboard` é aberto numa carga direta da página THEN ele SHALL exibir os KPIs/séries
   reais (sem spinner infinito), mantendo o shape `{ data, loading, error }` e o `mapKpis` atual.

**Independent Test**: Abrir o dashboard via reload direto (token vindo do refresh) e ver os dados
carregarem; teste de hook simulando `accessToken` nulo→preenchido e verificando que o fetch ocorre uma
única vez após o token chegar.

---

### P2: Migrar os previews read-only para o `useFetch` (DRY) preservando `total`

**User Story**: Como **mantenedor do frontend**, quero que os feeds de preview do dashboard usem a
mesma base de fetching, para eliminar a duplicação de boilerplate (`alive`/`useEffect`/`setError`) e
reduzir a superfície de bugs.

**Why P2**: Os três previews hoje funcionam, mas replicam o mesmo boilerplate. Consolidá-los sobre o
`useFetch` corrigido é o objetivo de padronização — só vem depois do P1 (a base precisa estar correta).

**Acceptance Criteria**:

1. WHEN `useGlobalAuditEvents`, `useSystemErrors` e `useOverdueInvoices` (variantes de **preview**, não
   as `*Paginated`) são migrados THEN eles SHALL usar o `useFetch` por baixo.
2. WHEN cada preview retorna THEN o shape público SHALL continuar expondo `data`, `total`, `loading`,
   `error` (o `total` real do envelope, não `data.length`) — sem quebrar os consumidores.
3. WHEN o parâmetro `limit` muda THEN o preview SHALL re-buscar (deps corretas).
4. WHEN o mapeamento DTO→UI ocorre THEN as funções `mapAuditEvent` / `mapSystemError` /
   `mapOverdueInvoice` SHALL ser reutilizadas (sem reescrever mapeamento).
5. WHEN a migração termina THEN as variantes `*Paginated` SHALL permanecer **intactas** (fora de escopo).

**Independent Test**: Os testes existentes dos mappers continuam passando; render do preview mostra os
N itens + badge de `total` real.

---

### P2: Convenção de tratamento de erro (state + toast, sem catch silencioso)

**User Story**: Como **usuário admin**, quero feedback claro quando um carregamento falha, para não
encarar uma lista vazia sem saber se houve erro ou se simplesmente não há dados.

**Why P2**: A inconsistência de erro (string vs toast vs silencioso) gera UX imprevisível. `setError`
sempre dá ao componente a chance de renderizar estado de erro; o toast cobre ações diretas do usuário.

**Acceptance Criteria**:

1. WHEN qualquer hook **em escopo** captura uma falha de fetch THEN ele SHALL setar `error` no state
   (nunca engolir com `catch {}` vazio).
2. WHEN o fetch é disparado por uma **ação direta do usuário** (ex: refetch manual) e falha THEN o hook
   SHALL exibir `toast.error` com mensagem amigável (em PT-BR, sentence case).
3. WHEN o `use-internal-members` (que hoje tem `catch(() => {})` silencioso) é tocado THEN ele SHALL
   passar a setar `error` no state conforme a convenção.
4. WHEN a convenção é definida THEN ela SHALL ser registrada na doc de fetching (story P3) como regra
   para futuras migrações.

**Independent Test**: Forçar 500 no endpoint do dashboard e do internal-members e verificar que `error`
é setado (e toast aparece nos fluxos de ação do usuário).

---

### P3: Documentar a convenção de fetching read-only

**User Story**: Como **dev do time**, quero uma referência curta do padrão de fetching read-only, para
que novos hooks nasçam consistentes e as famílias futuras (paginada/filtrada/CRUD) saibam onde encaixar.

**Why P3**: Nice-to-have que trava o padrão e cataloga o débito (holdouts em `fetch` nativo, paginação,
CRUD) para specs futuras.

**Acceptance Criteria**:

1. WHEN a doc é escrita THEN ela SHALL descrever a assinatura e o contrato do `useFetch`
   (`{ data, loading, error }`), a regra de erro, e quando usá-lo vs. service layer.
2. WHEN a doc é escrita THEN ela SHALL listar os hooks fora de escopo como débito mapeado
   (paginação incremental, filtros, CRUD, `fetch` nativo).

---

## Edge Cases

- WHEN o usuário faz logout (`accessToken` → `null`) com um fetch em voo THEN o `useFetch` SHALL
  descartar a resposta pendente e não setar state após o token cair.
- WHEN a resposta é `204`/sem corpo (`apiFetch` devolve `undefined`) THEN o `mapperFn` SHALL receber
  esse valor sem quebrar (ou o hook trata `undefined` antes de mapear).
- WHEN duas mudanças de `url`/`limit` acontecem em sequência rápida THEN apenas o resultado da **última**
  request SHALL ser aplicado (sem flicker de dado antigo).
- WHEN o preview pede `limit=3` mas o backend reporta `total=14` THEN o badge SHALL refletir `14`
  (`total` do envelope), não `data.length`.
- WHEN o React roda em StrictMode (double-invoke do effect em dev) THEN o `useFetch` SHALL evitar duplo
  fetch desnecessário ou, no mínimo, não corromper o state.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| FETCH-01 | P1: refetch ao `accessToken` ficar disponível | - | Pending |
| FETCH-02 | P1: `loading` honesto (sem travar) | - | Pending |
| FETCH-03 | P1: guarda de race efetiva (não código morto) | - | Pending |
| FETCH-04 | P1: refetch ao mudar `url`/`accessToken` | - | Pending |
| FETCH-05 | P1: `mapperFn` tipado (generics preservados) | - | Pending |
| FETCH-06 | P1: erro setado + `loading=false` na falha | - | Pending |
| FETCH-07 | P1: `useAdminDashboard` carrega em carga direta | - | Pending |
| FETCH-08 | P2: previews migrados para `useFetch` | - | Pending |
| FETCH-09 | P2: previews preservam `total` no shape público | - | Pending |
| FETCH-10 | P2: previews re-buscam ao mudar `limit` | - | Pending |
| FETCH-11 | P2: reaproveitar mappers existentes; `*Paginated` intactos | - | Pending |
| FETCH-12 | P2: `setError` sempre (sem `catch {}` vazio) em hooks em escopo | - | Pending |
| FETCH-13 | P2: `toast.error` em falha de ação do usuário | - | Pending |
| FETCH-14 | P2: `use-internal-members` passa a setar `error` | - | Pending |
| FETCH-15 | P3: doc da convenção de fetching read-only + débito mapeado | - | Pending |

**ID format:** `FETCH-[NUMBER]`

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

**Coverage:** 15 total, 0 mapeados a tasks (Tasks ainda não gerada).

---

## Success Criteria

- [ ] `useAdminDashboard` carrega dados numa carga direta/reload da página — zero spinner infinito.
- [ ] `useFetch` re-busca corretamente ao mudar `accessToken`/`url` e descarta respostas obsoletas.
- [ ] Os três previews read-only consomem o `useFetch` e mantêm `data`/`total`/`loading`/`error`.
- [ ] Nenhum hook em escopo possui `catch {}` silencioso; falhas setam `error` (e toast em ação direta).
- [ ] Testes de mapper (`mapKpis`, `mapAuditEvent`, `mapSystemError`, `mapOverdueInvoice`) seguem verdes;
      novo teste cobre o cenário token-nulo→preenchido do `useFetch`.

---

## Notas de design a resolver na próxima fase

> Decisão a tomar no Design (não bloqueia a aprovação da spec):

1. **Como o `useFetch` acomoda `total`** (FETCH-09). Duas opções:
   (a) o `mapperFn` empacota `{ items, total }` dentro de `data` e o preview re-expõe `total` a partir
   daí; ou (b) o `useFetch` ganha um retorno opcional de metadados. A opção (a) mantém o `useFetch`
   minimalista; a (b) é mais ergonômica. Avaliar no design.
2. **Estratégia anti-duplo-fetch** (StrictMode + token tardio) sem reintroduzir o bug do `[]` deps —
   provável caminho: `useEffect` com deps `[url, accessToken]` + cleanup real, dispensando o
   `hasFetched` ref atual.

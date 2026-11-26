# workspaces-fetch-on-demand — Specification

## Problem Statement

`useWorkspaces()` é invocado em dois lugares: `AppSidebarMVP` (sempre montado via `AppLayout`) e `WorkspacesView` (página de espaços). Como o sidebar está presente em toda rota, o endpoint `GET /app/workspaces?page=1&limit=20` é chamado em qualquer página do app — não apenas quando o usuário está na seção de Espaços. Adicionalmente, quando o usuário navega até `/workspaces`, dois hooks independentes disparam o mesmo request simultaneamente.

## Goals

- [ ] O endpoint `/app/workspaces` só é chamado quando o usuário está em uma rota do prefixo `/workspaces`
- [ ] Quando sidebar e view estão ambos ativos na mesma rota, apenas um request é realizado
- [ ] O hook segue o padrão `useInternalMembers` — usa `useFilteredFetch` com gate `enabled`

## Out of Scope

| Feature | Reason |
|---|---|
| Cache global / React Query | Adiciona dependência; o `enabled` gate já resolve o problema sem cache |
| CRUD de workspaces (create/update/remove) | Não muda — estas ações sempre partem de interação do usuário, não de mount |

---

## User Stories

### P1: Não requisitar workspaces fora da seção de Espaços ⭐ MVP

**User Story**: Como desenvolvedor, quero que o hook `useWorkspaces` suporte um parâmetro `enabled`, para que o sidebar não dispare requests desnecessários em outras páginas.

**Why P1**: É o bug principal — gera tráfego desnecessário e pode causar erros visíveis (toast "Não foi possível carregar os espaços") em páginas sem relação com Espaços.

**Acceptance Criteria**:

1. WHEN o usuário está em qualquer rota que **não** começa com `/workspaces` THEN `GET /app/workspaces` NÃO SHALL ser chamado
2. WHEN o usuário navega para `/workspaces` ou `/workspaces/:id` THEN `GET /app/workspaces` SHALL ser chamado exatamente **uma vez** por montagem/refresh explícito
3. WHEN `enabled=false` é passado para `useWorkspaces` THEN o hook SHALL retornar `workspaces: []`, `loading: false`, sem disparar request

**Independent Test**: Abre DevTools → Network, navega pela home, `/personas`, `/quali` — nenhum request para `/app/workspaces`; depois navega para `/workspaces` — um único request aparece.

---

### P1: Eliminar request duplicado na página de Espaços ⭐ MVP

**User Story**: Como desenvolvedor, quero que sidebar e `WorkspacesView` compartilhem a mesma fonte de dados sem duplicar o request ao backend.

**Why P1**: Com dois `useWorkspaces()` ativos ao mesmo tempo (sidebar + view), há dois requests simultâneos para o mesmo endpoint — desperdício de rede e possível inconsistência de estado.

**Acceptance Criteria**:

1. WHEN o usuário está em `/workspaces` THEN `GET /app/workspaces` SHALL aparecer **uma única vez** no Network tab
2. WHEN `WorkspacesView` está montado THEN o sidebar SHALL obter os dados do mesmo hook em vez de fazer fetch próprio

**Independent Test**: Abre DevTools → Network, filtra por `workspaces`, navega para `/workspaces` — exatamente 1 request aparece.

---

## Approach

Seguir o padrão de `useInternalMembers`:

1. **`useWorkspaces`** — Reescrever para usar `useFilteredFetch` com `enabled`. Manter o `loadData` como factory que encapsula o estado reativo. O hook retorna `{ loadData }`.

2. **`WorkspacesView`** — Consumidor primário: chama `loadData()` e recebe `workspaces`, `loading`, `create`, `update`, `remove`.

3. **`AppSidebarMVP`** — Consumidor secundário: passa `enabled={location.pathname.startsWith('/workspaces') && canSeeWorkspaces}`. Quando `enabled=false`, o hook retorna lista vazia sem request; o sidebar não precisa exibir workspace selecionado fora de rotas `/workspaces/*` (pois `selectedWorkspaceId` já vem do pathname e só é definido nessas rotas).

### Por que `enabled` resolve o request duplicado

Quando `enabled=false` no sidebar (fora de `/workspaces`), apenas a view faz o fetch. Quando ambos têm `enabled=true` (na página `/workspaces/*`), os dois fetches continuam — mas a solução primária (P1-story-1) já garante que a situação normal (fora de `/workspaces`) não gera requests desnecessários. O dedup completo em `/workspaces` é resolvido removendo `useWorkspaces` do `WorkspacesView` e compartilhando dados via prop ou elevando o hook para o nível do router da feature (ver Tasks).

---

## Edge Cases

- WHEN `accessToken` muda enquanto em rota não-workspace THEN hook SHALL ignorar a mudança (enabled=false)
- WHEN usuário navega de `/workspaces` para outra rota THEN hook no sidebar SHALL parar de fazer novos fetches (enabled=false)
- WHEN `canSeeWorkspaces` é false THEN enabled SHALL ser false independente da rota

---

## Requirement Traceability

| Requirement ID | Story | Status |
|---|---|---|
| WFD-01 | P1: Não requisitar fora de /workspaces | Verified |
| WFD-02 | P1: enabled=false → sem request | Verified |
| WFD-03 | P1: Eliminar request duplicado | Partial — sidebar não duplica em não-workspace pages; dedup total em /workspaces exige context provider (deferred) |
| WFD-04 | P1: Manter CRUD operacional | Verified |

---

## Success Criteria

- [ ] Network tab mostra 0 requests para `/app/workspaces` ao navegar em `/`, `/personas`, `/quali`
- [ ] Network tab mostra exatamente 1 request ao navegar para `/workspaces`
- [ ] Criar, editar e excluir espaços continua funcionando
- [ ] Sidebar mostra o workspace selecionado corretamente em `/workspaces/:id`

# mjv-admin-tenant-fetch-gate — Tasks

**Design**: [`design.md`](./design.md) · **Spec**: [`spec.md`](./spec.md) · **Decisões**: [`context.md`](./context.md)
**Status**: Em execução — Fase 1

| Tarefa | Estado | Commit |
| --- | --- | --- |
| T1 `resolveTenantScope` | ✅ 8 testes novos, `src/common` 19→27 | `ca93747a` |
| T2 guard + decorator | ✅ 10 novos, `src/common` 27→37 | `cf266408` |
| T3 controllers | ✅ unit 1367→1375, e2e 56 verde (banco real) | `97d18949` |
| T4 `useTenantScope` | ✅ 10 testes novos (arquivo novo) | `550c2d92` |
| T5 `headers` no `useFilteredFetch` | ✅ 3 novos, 7→10 | `b2ec689f` |
| T6 `SelectCustomerState` | ✅ 4 testes novos (arquivo novo) | `31cd66db` |
| T7 lista de espaços | ✅ 18→23 | `22fb0f73` |
| T8 detalhe do espaço | ✅ acoes 22→26, service 4→7 | `ee0ecdfd` |
| T9 sessões de chat | ✅ 16→23 | `e327de02` |
| T19 resto das chamadas de Espaços | ⏳ em execução (descoberta em T8) | — |
| T10 grupos de personas | ✅ provider 5→10, ticket 3→5 | `94e549ff` |
| T11 `usePersonas` | ✅ 5→14 | `7582b835` |
| T12 pesquisa | ✅ 6→8 e 5→7 | `268915dd` |
| T13 sessões do squad | ✅ crud 24→27; 5 arquivos irmãos, 45 verdes | `e32b3814` |
| T14 detalhe de sessão | ✅ 15→17; corpus global inalterado (18) | `ad588e47` |
| T15 vazio em Espaços | ⬜ segura até T19 sair de `features/workspaces` | — |
| T16a vazio em Personas | ⏳ em execução | — |
| T16b vazio em Pesquisa | ⏳ em execução (T16 dividida) | — |
| T17 vazio nas sessões | ⏳ em execução | — |
| T18 fechamento | ⬜ | — |

**Execução**: sub-agentes em paralelo por fase · **Skill por tarefa**: `coding-guidelines`
**Baselines medidos em 03/09/2026** contra `d53f6012`, arquivo a arquivo (ver
contagens em cada tarefa). Toda tarefa **soma** testes; nenhuma pode reduzir a
contagem do arquivo que toca.

---

## Execution Plan

### Fase 1 — Fundações (duas trilhas independentes, em paralelo)

Trilha backend (sequencial, TD-5: destrava Espaços):

```
T1 → T2 → T3
```

Trilha frontend (as três em paralelo, sem dependência entre si):

```
T4 [P]   T5 [P]   T6 [P]
```

### Fase 2 — Sítios de chamada (paralelo)

```
T4 ──┬─→ T8  [P]   T9  [P]   T10 [P]   T11 [P]   T12 [P]   T13 [P]   T14 [P]
     │
T5 ──┤
T3 ──┴─→ T7  [P]        (T7, T8 e T9 são Espaços: exigem o backend de T3)
```

### Fase 3 — Estados vazios (paralelo)

```
T6 + T7,T8,T9   → T15 [P]
T6 + T10,T11,T12 → T16 [P]
T6 + T13,T14     → T17 [P]
```

### Fase 4 — Fechamento

```
T15,T16,T17 → T18
```

---

## Task Breakdown

### T1: Função pura `resolveTenantScope`

**What**: A regra de resolução de tenant do `api-app` como função pura, sem Nest e sem I/O.
**Where**: `apps/api-app/src/common/tenant-scope.ts` (novo) + `apps/api-app/src/common/__tests__/tenant-scope.spec.ts` (novo)
**Depends on**: None
**Reuses**: `parseRolesHeader` de `src/common/guards/gateway-context.guard.ts`
**Requirement**: MTFG-04

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] `resolveTenantScope({ roles, tenantId, customerId })` devolve `customerId` **somente** quando `roles` contém `mjv-admin` e `customerId` é não-vazio após `trim`
- [ ] Devolve `tenantId` em todos os outros casos, incluindo `mjv-member` com customer
- [ ] `customerId` vazio ou só espaços é tratado como ausente
- [ ] 6 casos cobertos: admin com customer · admin com customer vazio · admin sem customer · member com customer (ignora) · customer-admin com customer (ignora) · sem roles
- [ ] Gate: `cd apps/api-app && pnpm test src/common`
- [ ] Test count: 12 (baseline de `gateway-context.guard.spec.ts`) + ≥6 novos

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-app): resolve o tenant efetivo a partir do cliente selecionado`

---

### T2: `CustomerScopeGuard` + decorator `@TenantId()`

**What**: O guard que grava o tenant efetivo em `req.tenantScope` e o param decorator que o lê.
**Where**: `apps/api-app/src/common/guards/customer-scope.guard.ts`, `apps/api-app/src/common/decorators/tenant-id.decorator.ts`, testes em `src/common/guards/__tests__/customer-scope.guard.spec.ts`
**Depends on**: T1
**Reuses**: `GatewayContextGuard` (`req.user.roles` já populado), padrão do `roles.guard.spec.ts`
**Requirement**: MTFG-04

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] O guard lê `req.user.roles`, `x-tenant-id` e `x-customer-id`, chama `resolveTenantScope` e grava o resultado em `req.tenantScope`
- [ ] Retorna sempre `true` — ele resolve contexto, não autoriza
- [ ] `@TenantId()` devolve `req.tenantScope` e, na ausência dele, `x-tenant-id`
- [ ] Teste prova que sem `req.user` (rota `@Public`) o guard não quebra
- [ ] Gate: `cd apps/api-app && pnpm test src/common`
- [ ] Test count: T1 + ≥5 novos

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-app): guard de escopo de cliente e decorator @TenantId`

---

### T3: Aplicar o guard nos controllers de workspaces e chat

**What**: Trocar `@Headers('x-tenant-id')` por `@TenantId()` nos três controllers do inventário e registrar o guard neles.
**Where**: `apps/api-app/src/presentation/workspaces/workspaces.controller.ts`, `.../workspace-documents.controller.ts`, `apps/api-app/src/presentation/chat/chat.controller.ts` + os specs correspondentes
**Depends on**: T2
**Reuses**: cadeia de guards já existente (`RolesGuard` + `GatewayContextGuard` global)
**Requirement**: MTFG-04

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] Os três controllers usam `@TenantId()`; `workspace-members`, `documents`, `uploads` e `leads` ficam **intactos** (TD-1)
- [ ] `CustomerScopeGuard` roda depois do `GatewayContextGuard` — teste explícito da ordem
- [ ] Teste de `workspaces.controller`: com `x-app-roles: mjv-admin` e `x-customer-id`, o use case recebe o customer; com `mjv-member`, recebe o `x-tenant-id`
- [ ] `workspace-documents-guards.e2e.spec.ts` e `uploads-guards.e2e.spec.ts` seguem verdes
- [ ] Gate: `cd apps/api-app && pnpm test && pnpm test:e2e`
- [ ] Test count: `workspaces.controller` 11+, `workspace-documents.controller` 20+, `chat.controller` 16+, e2e sem regressão

**Tests**: unit (presentation) + e2e (a cadeia de guards muda) · **Gate**: full
**Commit**: `feat(api-app): escopar workspaces e chat pelo cliente selecionado`

---

### T4: Hook `useTenantScope` [P]

**What**: A fonte única de verdade do front: `deferred`, `customerHeaders` e `scopeKey`.
**Where**: `apps/web/src/providers/TenantProvider.tsx` + `apps/web/src/providers/TenantProvider.test.tsx` (**novo** — o provider não tem teste hoje)
**Depends on**: None
**Reuses**: `useIsMjvAdmin` (`AuthProvider.tsx:412`), `useTenant`
**Requirement**: MTFG-01..03, MTFG-05..07, MTFG-09

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] `deferred` é `true` só para `mjv-admin` com `currentTenantId === null` (D1)
- [ ] `customerHeaders` é `undefined` sem cliente e `{ 'x-customer-id': id }` com cliente — **nunca** string vazia (`squad-engine.ts:617`)
- [ ] `scopeKey` é `currentTenantId ?? ''`
- [ ] Testes cobrem `mjv-admin` sem/com cliente, `mjv-member`, `customer-admin` e usuário ausente
- [ ] Gate: `cd apps/web && pnpm test src/providers/TenantProvider.test.tsx`
- [ ] Test count: ≥8 novos (arquivo novo)

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): useTenantScope como fonte única do cliente selecionado`

---

### T5: `headers` no `useFilteredFetch` [P]

**What**: Dar ao hook de lista o mesmo suporte a headers que o `useFetch` já tem, com a chave estável.
**Where**: `apps/web/src/hooks/use-filtered-fetch.ts` + `use-filtered-fetch.test.ts`
**Depends on**: None
**Reuses**: cópia literal do padrão de `use-fetch.ts:34-36,75` (`headersKey` ordenado)
**Requirement**: MTFG-05, MTFG-07

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] `FilteredFetchOptions.headers?: Record<string,string>` repassado ao `apiFetch`
- [ ] `headersKey` (string ordenada) nas deps do efeito, não o objeto
- [ ] Teste prova que trocar o header refaz a busca e que re-renderizar com header equivalente **não** refaz
- [ ] Gate: `cd apps/web && pnpm test src/hooks/use-filtered-fetch.test.ts`
- [ ] Test count: 7 baseline + ≥3 novos

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): headers opcionais no useFilteredFetch`

---

### T6: Componente `SelectCustomerState` [P]

**What**: O estado vazio que pede a seleção de um cliente.
**Where**: `apps/web/src/components/shared/SelectCustomerState.tsx` + `.test.tsx`
**Depends on**: None
**Reuses**: forma visual de `SyntheticUsersEmptyState.tsx`; `Button` de `@aira/ui`; ícones lucide são shims locais
**Requirement**: MTFG-08

**Tools**: MCP: NONE · **Skill**: `coding-guidelines`

**Done when**:
- [ ] Recebe o nome da área e o exibe no texto
- [ ] Visualmente distinto do vazio de "sem registros" e sem spinner
- [ ] Sem botão que tente abrir o seletor — o `ClientesCard` é dropdown do sidebar e está fora de escopo; o texto aponta para ele
- [ ] Texto em sentence case, sem capslock (convenção de UI do produto)
- [ ] Gate: `cd apps/web && pnpm test src/components/shared/SelectCustomerState.test.tsx`
- [ ] Test count: ≥3 novos (arquivo novo)

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): estado de seleção de cliente pendente`

---

### T7: Gate e contexto em `useWorkspaces` [P]

**What**: Lista de espaços: não busca sem cliente; com cliente, busca daquele cliente.
**Where**: `apps/web/src/features/workspaces/hooks/use-workspaces.ts` + `.test.tsx`
**Depends on**: T3, T4, T5
**Reuses**: `useTenantScope`, `headers` do T5
**Requirement**: MTFG-01, MTFG-05, MTFG-07

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] `enabled: enabled && !deferred`; `headers: customerHeaders`
- [ ] **Teste de transição** com `rerender`: `null → A` dispara a busca; `A → B` dispara outra
- [ ] Gate: `cd apps/web && pnpm test src/features/workspaces/hooks/use-workspaces.test.tsx`
- [ ] Test count: 18 baseline + ≥4 novos

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): espaços aguardam o cliente selecionado`

---

### T8: Gate e contexto em `useWorkspace` [P]

**What**: Detalhe do espaço (documentos, SSE, WebSocket e polling) sob o mesmo escopo.
**Where**: `apps/web/src/features/workspaces/hooks/use-workspace.ts`, `apps/web/src/features/workspaces/services/workspace-api-service.ts` + os dois testes
**Depends on**: T3, T4
**Reuses**: `useTenantScope`
**Requirement**: MTFG-01, MTFG-05, MTFG-07

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] Enquanto `deferred`, não busca, limpa o estado e passa `undefined` como `workspaceId` para SSE, WebSocket e polling
- [ ] O `workspaceApiService` repassa `customerHeaders`
- [ ] `scopeKey` nas deps do `refresh` — **teste de transição** `A → B` refaz a carga
- [ ] Gate: `cd apps/web && pnpm test src/features/workspaces`
- [ ] Test count: `use-workspace.acoes` 22 + ≥3; `workspace-api-service` 4 + ≥2

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): detalhe do espaço no contexto do cliente selecionado`

---

### T9: Gate e contexto em `useChatSessions` [P]

**What**: Sessões de chat do espaço sob o mesmo escopo.
**Where**: `apps/web/src/features/workspaces/hooks/use-chat-sessions.ts` + `.test.tsx`
**Depends on**: T3, T4
**Reuses**: `useTenantScope`
**Requirement**: MTFG-01, MTFG-05, MTFG-07

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] O early-return existente por `workspaceId` passa a considerar `deferred`
- [ ] As quatro chamadas (listar, criar, renomear, apagar) enviam `customerHeaders`
- [ ] `scopeKey` nas deps de `fetchSessions` — teste de transição
- [ ] Gate: `cd apps/web && pnpm test src/features/workspaces/hooks/use-chat-sessions.test.tsx`
- [ ] Test count: 16 baseline + ≥3 novos

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): sessões de chat no contexto do cliente selecionado`

---

### T10: Gate, header e chave no `PersonaGruposProvider` [P]

**What**: O stream de grupos de personas: não abre sem cliente, abre no cliente certo e **reabre** ao trocar.
**Where**: `apps/web/src/providers/PersonaGruposProvider.tsx`, `apps/web/src/features/synthetic-users/services/persona-grupos-ticket.ts` + os dois testes
**Depends on**: T4
**Reuses**: formato de chave de `use-entrevistas.ts:36`
**Requirement**: MTFG-02, MTFG-06, MTFG-07

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] Enquanto `deferred`: sem ticket, sem `EventSource`, estado vazio e `loading: false`
- [ ] `fetchGrupoStreamTicket` passa a aceitar e enviar `x-customer-id`
- [ ] O guard `startedForRef.current === accessToken` vira chave `${accessToken}::${scopeKey}` — **teste de transição `A → B` prova que o stream reabre** (é o defeito que a revisão encontrou)
- [ ] Gate: `cd apps/web && pnpm test src/providers/PersonaGruposProvider.test.tsx src/features/synthetic-users/services/persona-grupos-ticket.test.ts`
- [ ] Test count: provider 5 + ≥4; ticket 3 + ≥2

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): grupos de personas no contexto do cliente selecionado`

---

### T11: Gate e contexto em `usePersonas` [P]

**What**: As três leituras de personas (lista, por grupo, detalhe e preview) sob o mesmo escopo.
**Where**: `apps/web/src/features/synthetic-users/hooks/use-personas.ts` + `.test.ts`
**Depends on**: T4
**Reuses**: `useFetch(url: string | null)` — o gate é a URL `null`; `headers` do `useFetch`
**Requirement**: MTFG-02, MTFG-07

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] `url = null` enquanto `deferred`, preservando o `enabled` que já existe
- [ ] `customerHeaders` passados ao `useFetch` (entram na chave de dedup de graça)
- [ ] Teste prova que `usePersonas()` sem grupo **não** dispara `GET /personas` para `mjv-admin` sem cliente
- [ ] Gate: `cd apps/web && pnpm test src/features/synthetic-users/hooks/use-personas.test.ts`
- [ ] Test count: 5 baseline + ≥4 novos

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): personas no contexto do cliente selecionado`

---

### T12: Gate em `useEntrevistas` e `useEntrevistaResultados` [P]

**What**: Pesquisa: os dois hooks param antes de buscar quando não há cliente.
**Where**: `apps/web/src/features/research/hooks/use-entrevistas.ts`, `.../use-entrevista-resultados.ts` + os dois testes
**Depends on**: T4
**Reuses**: os hooks **já** enviam o customer e já têm o tenant na chave — só falta o gate
**Requirement**: MTFG-02

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] Enquanto `deferred`: nenhuma busca, estado limpo, `loading: false`
- [ ] A chave composta existente segue intacta (não reescrever o que já funciona)
- [ ] Gate: `cd apps/web && pnpm test src/features/research/hooks`
- [ ] Test count: `use-entrevistas` 6 + ≥2; `use-entrevista-resultados` 5 + ≥2

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): pesquisa aguarda o cliente selecionado`

---

### T13: Gate em `SquadSessionsActivity` [P]

**What**: A lista de sessões do AI squad não busca sem cliente.
**Where**: `apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx` + `.crud.test.tsx`
**Depends on**: T4
**Reuses**: `listSquadSessions` já recebe o customer; `currentTenantId` já está nas deps do `load`
**Requirement**: MTFG-03

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] Enquanto `deferred`: `load` retorna cedo, lista vazia, sem erro e `loading: false`
- [ ] Gate: `cd apps/web && pnpm test src/features/aira-squad/library/SquadSessionsActivity.crud.test.tsx`
- [ ] Test count: 24 baseline + ≥2 novos

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): sessões do squad aguardam o cliente selecionado`

---

### T14: Gate no `sessionDetail` do `CanvasView` [P]

**What**: O deep link `/canvas/:sessionId` não busca o detalhe sem cliente.
**Where**: `apps/web/src/features/aira-squad/CanvasView.tsx` + `CanvasView.session.test.tsx`
**Depends on**: T4
**Reuses**: o `useFetch` do `sessionDetail` já recebe `x-customer-id` (`CanvasView.tsx:905-914`) — só falta a URL `null`
**Requirement**: MTFG-03

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] `url = null` enquanto `deferred`
- [ ] `useSquadCatalog`, `useLibrarySquads` e `useLibraryProfiles` seguem **sem alteração** (D3) — teste prova que continuam buscando
- [ ] Gate: `cd apps/web && pnpm test src/features/aira-squad`
- [ ] Test count: `CanvasView.session` 15 + ≥2; os testes de catálogo/biblioteca sem alteração de contagem

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): detalhe de sessão do squad aguarda o cliente selecionado`

---

### T19: Fechar o resto das chamadas de Espaços (descoberta em T8)

**What**: Os 7 sítios de Espaços que ainda chamam a API sem `x-customer-id`.
**Where**:
- `apps/web/src/features/workspaces/hooks/use-workspaces.ts` (as 4 mutações: criar, atualizar, audiência, apagar)
- `apps/web/src/features/workspaces/hooks/use-indexing-polling.ts` (`getDocuments`)
- `apps/web/src/features/workspaces/components/KnowledgePanel.tsx` (`deleteDocument`, `retryIndexing`)
- os testes correspondentes
**Depends on**: T7, T8 (ambas commitadas)
**Reuses**: `useTenantScope`, e as assinaturas com `headers?` que T8 abriu no `workspaceApiService`
**Requirement**: MTFG-05

**Por que existe**: T7 cobriu a LEITURA da lista e T8 o detalhe, mas as
mutações de espaço seguiram sem o header. Com um cliente selecionado, um
`mjv-admin` que cria um espaço o cria no tenant de ORIGEM do token — escrita no
cliente errado, não só leitura. É o mesmo defeito que já apareceu em personas
("persona nascia no tenant 0000"). O T9 já carimbou as escritas de sessão de
chat; deixar Espaços sem isso seria incoerente dentro da própria feature.

**Done when**:
- [ ] Os 7 sítios enviam `customerHeaders`
- [ ] Nenhum envia `x-customer-id` vazio quando não há cliente
- [ ] Teste por sítio provando o header
- [ ] Gate: `cd apps/web && npx vitest run src/features/workspaces`
- [ ] Contagem baseline a não reduzir: **661** em 42 arquivos

**Tests**: unit · **Gate**: quick
**Commit**: `fix(web): carimbar o cliente nas mutações e nos documentos do espaço`

---

### T15: Estado vazio em Espaços [P]

**What**: Ligar o `SelectCustomerState` nas telas de espaços.
**Where**: `apps/web/src/features/workspaces/` (view da lista e do detalhe) + testes das views
**Depends on**: T6, T7, T8, T9
**Reuses**: `SelectCustomerState` (T6), `useTenantScope`
**Requirement**: MTFG-08

**Tools**: MCP: NONE · **Skill**: `coding-guidelines`

**Done when**:
- [ ] Com `mjv-admin` sem cliente, a tela mostra o estado de seleção — não o vazio de "sem espaços" nem skeleton
- [ ] Com cliente, a tela volta ao comportamento atual
- [ ] Gate: `cd apps/web && pnpm test src/features/workspaces`
- [ ] Test count: ≥2 novos por view tocada, sem reduzir as existentes

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): espaços explicam a seleção de cliente pendente`

---

### T16: Estado vazio em Personas e Pesquisa [P]

**What**: Ligar o `SelectCustomerState` em `HomePersonasView`, `HomeQualiView` e `QualiResearchView`.
**Where**: `apps/web/src/features/synthetic-users/components/HomePersonasView.tsx`, `.../HomeQualiView.tsx`, `apps/web/src/features/quali-research/QualiResearchView.tsx` + testes
**Depends on**: T6, T10, T11, T12
**Reuses**: `SelectCustomerState` (T6)
**Requirement**: MTFG-08

**Tools**: MCP: NONE · **Skill**: `coding-guidelines`

**Done when**:
- [ ] As três telas mostram o estado de seleção com `mjv-admin` sem cliente
- [ ] `HomeQualiView.test.tsx` (já existente) segue verde
- [ ] Gate: `cd apps/web && pnpm test src/features/synthetic-users src/features/quali-research`
- [ ] Test count: ≥2 novos por view, sem reduzir as existentes

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): personas e pesquisa explicam a seleção pendente`

---

### T17: Estado vazio nas sessões do AI squad [P]

**What**: Ligar o `SelectCustomerState` na aba de sessões da biblioteca.
**Where**: `apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx` + `.crud.test.tsx`
**Depends on**: T6, T13, T14
**Reuses**: `SelectCustomerState` (T6)
**Requirement**: MTFG-08

**Tools**: MCP: NONE · **Skill**: `coding-guidelines`

**Done when**:
- [ ] A aba de sessões mostra o estado de seleção; as abas de squads e perfis **não** mudam (D3)
- [ ] Gate: `cd apps/web && pnpm test src/features/aira-squad`
- [ ] Test count: ≥2 novos, sem reduzir os 24 existentes

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): sessões do squad explicam a seleção pendente`

---

### T18: Fechamento — regressão e rastreabilidade

**What**: Provar MTFG-09 e fechar a traceability da spec.
**Where**: `.specs/features/mjv-admin-tenant-fetch-gate/spec.md` (status dos requisitos)
**Depends on**: T15, T16, T17
**Reuses**: —
**Requirement**: MTFG-09

**Tools**: MCP: NONE · Skill: NONE (tarefa de verificação, não escreve código)

**Done when**:
- [ ] `cd apps/web && pnpm test && pnpm typecheck && pnpm build` (o `pnpm lint` do web está quebrado por `eslint` não resolvido — usar `build`, não `lint`)
- [ ] `cd apps/api-app && pnpm test && pnpm test:e2e`
- [ ] Nenhum teste de papel não-MJV alterado; nenhum header novo para `customer-*`
- [ ] Contagem total do web ≥ baseline + soma dos novos; o `vitest.config.ts` do web fixa `testTimeout: 15000` desde `0b2b9cc6`; falha de timeout aqui é sinal real, não ruído de máquina
- [ ] Traceability da spec atualizada requisito a requisito, com o teste que prova cada um

**Tests**: none (tarefa de verificação; nenhuma camada nova) · **Gate**: build
**Commit**: `docs(spec): fecha a rastreabilidade do gate de cliente do mjv-admin`

---

## Parallel Execution Map

```
Fase 1:
  backend:  T1 ──→ T2 ──→ T3
  frontend: T4 [P]   T5 [P]   T6 [P]

Fase 2 (após T3 para Espaços, após T4/T5 para o resto):
  ├── T7  [P]  (dep T3,T4,T5)
  ├── T8  [P]  (dep T3,T4)
  ├── T9  [P]  (dep T3,T4)
  ├── T10 [P]  (dep T4)
  ├── T11 [P]  (dep T4)
  ├── T12 [P]  (dep T4)
  ├── T13 [P]  (dep T4)
  └── T14 [P]  (dep T4)

Fase 3:
  ├── T15 [P]  (dep T6,T7,T8,T9)
  ├── T16 [P]  (dep T6,T10,T11,T12)
  └── T17 [P]  (dep T6,T13,T14)

Fase 4:
  T18  (dep T15,T16,T17)
```

`T3` não é `[P]`: seu gate inclui E2E, marcado **Parallel-Safe: Não** na
TESTING.md (`globalSetup` de banco). T13, T14 e T17 tocam arquivos do mesmo
diretório mas nunca o mesmo arquivo — T17 entra só na fase seguinte, depois que
T13 fechou o `SquadSessionsActivity.tsx`.

---

## Task Granularity Check

| Task | Escopo | Status |
| --- | --- | --- |
| T1 | 1 função pura | ✅ |
| T2 | 1 guard + 1 decorator (coesos, mesmo contrato) | ✅ |
| T3 | 3 controllers, 1 mudança idêntica em cada | ✅ |
| T4 | 1 hook | ✅ |
| T5 | 1 opção em 1 hook | ✅ |
| T6 | 1 componente | ✅ |
| T7 | 1 hook | ✅ |
| T8 | 1 hook + o serviço que ele chama | ✅ |
| T9 | 1 hook | ✅ |
| T10 | 1 provider + o serviço do ticket | ✅ |
| T11 | 1 hook | ✅ |
| T12 | 2 hooks irmãos, mesma mudança | ✅ |
| T13 | 1 componente | ✅ |
| T14 | 1 chamada em 1 componente | ✅ |
| T15 | 2 views de uma área | ✅ |
| T16 | 3 views de duas áreas | ⚠️ no limite — dividir se o diff passar de ~120 linhas |
| T17 | 1 componente | ✅ |
| T18 | verificação | ✅ |

---

## Diagram-Definition Cross-Check

| Task | Depends on (corpo) | Diagrama | Status |
| --- | --- | --- | --- |
| T1 | — | raiz da trilha backend | ✅ |
| T2 | T1 | `T1 → T2` | ✅ |
| T3 | T2 | `T2 → T3` | ✅ |
| T4 | — | raiz, `[P]` | ✅ |
| T5 | — | raiz, `[P]` | ✅ |
| T6 | — | raiz, `[P]` | ✅ |
| T7 | T3, T4, T5 | `T3,T4,T5 → T7` | ✅ |
| T8 | T3, T4 | `T3,T4 → T8` | ✅ |
| T9 | T3, T4 | `T3,T4 → T9` | ✅ |
| T10–T14 | T4 | `T4 → T10..T14` | ✅ |
| T15 | T6, T7, T8, T9 | idem | ✅ |
| T16 | T6, T10, T11, T12 | idem | ✅ |
| T17 | T6, T13, T14 | idem | ✅ |
| T18 | T15, T16, T17 | idem | ✅ |

Nenhuma tarefa `[P]` da mesma fase depende de outra da mesma fase.

---

## Test Co-location Validation

| Task | Camada tocada | Matriz exige | Tarefa diz | Status |
| --- | --- | --- | --- | --- |
| T1 | api-app common (função pura) | unit | unit | ✅ |
| T2 | api-app common (guard) | unit | unit | ✅ |
| T3 | api-app presentation + cadeia de guards | unit (+ e2e existe para guard chain) | unit + e2e | ✅ |
| T4 | web hooks | unit | unit | ✅ |
| T5 | web hooks | unit | unit | ✅ |
| T6 | web components | unit | unit | ✅ |
| T7–T14 | web hooks/services/components | unit | unit | ✅ |
| T15–T17 | web components | unit | unit | ✅ |
| T18 | nenhuma camada nova | none | none | ✅ |

⚠️ A coluna "Comando" da matriz da TESTING.md cita `pnpm test:vitest` para o
`api-app`; esse script **não existe mais** (a própria TESTING.md registra isso na
linha 34). Os gates acima usam `pnpm test`.

---

## Rastreabilidade tarefa → requisito

| Requisito | Tarefas |
| --- | --- |
| MTFG-01 | T7, T8, T9 |
| MTFG-02 | T10, T11, T12 |
| MTFG-03 | T13, T14 |
| MTFG-04 | T1, T2, T3 |
| MTFG-05 | T7, T8, T9 |
| MTFG-06 | T10 |
| MTFG-07 | T4, T5, T7, T8, T9, T10, T11 |
| MTFG-08 | T6, T15, T16, T17 |
| MTFG-09 | T4, T18 |

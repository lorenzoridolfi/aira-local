# mjv-admin-tenant-fetch-gate — Design

**Spec**: [`spec.md`](./spec.md) · **Decisões**: [`context.md`](./context.md)
**Status**: Draft
**Levantado contra**: `d53f6012` (03/09/2026)

---

## Architecture Overview

Duas metades que se destravam na mesma chave — o cliente selecionado
(`currentTenantId`, hoje só em `sessionStorage`):

- **Frontend**: uma única fonte de verdade (`useTenantScope`) responde três
  perguntas para todo sítio de chamada — *posso buscar?*, *que header mando?* e
  *qual é a chave desta carga?*. Hoje cada sítio responde à sua maneira: dois
  helpers `tenantHeaders` duplicados, um guard por `accessToken` e um `useFetch`
  que já sabe fazer isso direito.
- **Backend**: o `api-app` passa a resolver o customer selecionado, como os
  serviços Python já fazem. Sem isso o header do front é decorativo.

```mermaid
graph TD
    CC[ClientesCard no sidebar] -->|setCurrentTenant| TP[TenantProvider]
    TP --> UTS[useTenantScope]
    AP[AuthProvider: appRole] --> UTS
    UTS -->|deferred| GATE{buscar?}
    UTS -->|customerHeaders + scopeKey| REQ[sítio de chamada]
    GATE -->|não| EMPTY[SelectCustomerState]
    GATE -->|sim| REQ
    REQ -->|x-customer-id| GW[api-gateway]
    GW -->|x-tenant-id derivado do JWT<br/>+ x-app-roles + x-customer-id| APP[api-app]
    GW --> PY[api-personas / api-ai-squad]
    APP --> CSG[CustomerScopeGuard<br/>NOVO]
    CSG -->|tenant efetivo| CTRL[controllers de workspaces/chat]
    PY -->|resolução já existente| OK[dados do cliente]
```

> `mermaid-studio` não está instalado neste ambiente — o diagrama vai inline.
> Vale instalar se quiser render/validação dos diagramas das próximas specs.

---

## Code Reuse Analysis

### Componentes existentes a aproveitar

| Componente | Local | Como usar |
| --- | --- | --- |
| `useFetch` com `headers` + `headersKey` | `apps/web/src/hooks/use-fetch.ts:16,34` | **Já resolve MTFG-05/07 para quem o usa**: o header entra na chave de dedup. É o padrão a replicar, não a reinventar. |
| `useFetch(url: string \| null)` | `apps/web/src/hooks/use-fetch.ts:9,40` | URL `null` já limpa estado e não dispara. É o mecanismo de gate para todo sítio baseado em `useFetch`. |
| Chave composta com o tenant | `apps/web/src/features/research/hooks/use-entrevistas.ts:36` | `${accessToken}::${currentTenantId ?? ""}::${reloadKey}` — o formato de chave que MTFG-07 exige; copiar para o `PersonaGruposProvider`. |
| `tenantHeaders` / `customerHeaders` | `entrevistas-api.ts:73`, `squad-engine.ts:606-623` | Duas cópias do mesmo helper. Consolidar em `useTenantScope`; os serviços continuam recebendo o header por parâmetro. |
| `useIsMjvAdmin()` | `apps/web/src/providers/AuthProvider.tsx:412` | O predicado de papel já existe — `useTenantScope` o consome em vez de recriar `appRole === 'mjv-admin'`. |
| `GatewayContextGuard` | `apps/api-app/src/common/guards/gateway-context.guard.ts` | Já valida a origem (`x-gateway-token`), faz parse de `x-app-roles` e popula `req.user`. O novo guard roda **depois** e só decide o tenant efetivo. |
| `parseRolesHeader` | mesmo arquivo | Reutilizado; não duplicar parse de CSV. |
| `MjvAssignmentRepository.existsAssignment` | `apps/api-app/src/domain/mjv-assignment/mjv-assignment.repository.ts:15` | Disponível caso o escopo passe a incluir `mjv-member` (ver TD-2). |
| Padrão de empty state | `apps/web/src/features/synthetic-users/components/SyntheticUsersEmptyState.tsx` | Ícone em círculo + título + subtítulo. Forma visual do MTFG-08; o texto sai da skill `aira-ux-writing`. |
| Resolução de tenant dos serviços Python | `apps/api-personas-sinteticas-quali/.../adapters/http/auth.py:78-135` | Especificação executável do comportamento a espelhar no `api-app`, incluindo o porquê de cada degrau. |

### Pontos de integração

| Sistema | Integração |
| --- | --- |
| `api-gateway` | Continua apagando e reinjetando `x-tenant-id`/`x-app-roles` a partir do JWT. `x-customer-id` **não** é derivado — vem do cliente. É por isso que a decisão de honrá-lo depende das roles, que são confiáveis. |
| `public.mjv_customer_assignments` | Só é lida se `mjv-member` entrar no escopo (TD-2). No caminho `mjv-admin` não há consulta. |
| `sessionStorage` | `currentTenantId` já vive lá (`TenantProvider.tsx:4,28`). Nada novo. |

### CONCERNS.md

Consultado. Nada listado sobre `TenantProvider`, `GatewayContextGuard` ou os
hooks deste inventário. O risco desta feature é o registrado na própria spec e
em TD-2 abaixo.

---

## Components

### `useTenantScope` (novo)

- **Purpose**: única resposta para "posso buscar, com que header e sob qual chave" — o contrato que todo sítio do inventário passa a consumir.
- **Location**: `apps/web/src/providers/TenantProvider.tsx` (junto de `useTenant`, para não criar um segundo lugar onde se lê o cliente).
- **Interfaces**:
  - `useTenantScope(): TenantScope`
  - `interface TenantScope { deferred: boolean; customerHeaders: Record<string,string> | undefined; scopeKey: string }`
  - `deferred` — `true` só quando `mjv-admin` sem cliente (D1).
  - `customerHeaders` — `{ 'x-customer-id': id }` ou `undefined`; **nunca** string vazia (`squad-engine.ts:617` documenta o porquê: `x-customer-id: ""` faz o serviço resolver o default).
  - `scopeKey` — `currentTenantId ?? ''`, para compor chaves de dedup e deps de efeito.
- **Dependencies**: `useAuth` (`appRole`), `useTenant` (`currentTenantId`).
- **Reuses**: `useIsMjvAdmin` (`AuthProvider.tsx:412`).

### `useFilteredFetch` — suporte a `headers` (alteração)

- **Purpose**: dar ao hook de lista a mesma capacidade que o `useFetch` já tem.
- **Location**: `apps/web/src/hooks/use-filtered-fetch.ts`
- **Interfaces**: `FilteredFetchOptions` ganha `headers?: Record<string, string>`; o efeito passa a depender de `headersKey` (string ordenada e estável), não do objeto.
- **Reuses**: cópia literal do padrão de `use-fetch.ts:34-36,75`, comentário incluído.

### Sítios de chamada (alteração, um a um)

Cada sítio recebe o mesmo tratamento em três eixos. A tabela é o contrato; os
detalhes viram tarefas.

| Sítio | Gate (MTFG-01..03) | Header (MTFG-05/06) | Chave (MTFG-07) |
| --- | --- | --- | --- |
| `useWorkspaces` | `enabled: !deferred` | `headers: customerHeaders` | `headersKey` do `useFilteredFetch` |
| `useWorkspace` | não busca e limpa estado; `workspaceId` vira `undefined` para SSE/WS/polling | header repassado ao `workspaceApiService` | `scopeKey` nas deps do `refresh` |
| `useChatSessions` | early-return já existe por `workspaceId`; somar `deferred` | `headers` no `apiFetch` | `scopeKey` nas deps de `fetchSessions` |
| `PersonaGruposProvider` | early-return + estado vazio | header na emissão do ticket | **trocar** o guard `startedForRef === accessToken` por chave `${accessToken}::${scopeKey}` |
| `usePersonas` | `url = null` | `headers` no `useFetch` | já vem de graça pelo `headersKey` |
| `useEntrevistas` / `useEntrevistaResultados` | early-return + estado vazio | já enviam | já têm o tenant na chave |
| `SquadSessionsActivity` | early-return + estado vazio | já envia | `currentTenantId` já está nas deps |
| `CanvasView` → `sessionDetail` | `url = null` quando `deferred` | já envia | já vem do `headersKey` |
| `useSquadCatalog`, `useLibrary*` | **sem alteração** (D3) | — | — |

### `SelectCustomerState` (novo)

- **Purpose**: dizer que falta escolher um cliente, em vez de deixar a área parecer vazia (MTFG-08).
- **Location**: `apps/web/src/components/shared/`
- **Interfaces**: `({ area }: { area: string })` — o texto nomeia a área ("espaços", "grupos de personas"…).
- **Dependencies**: `@aira/ui` (Button), ícone lucide (shims locais).
- **Reuses**: forma de `SyntheticUsersEmptyState.tsx`. Texto pela skill `aira-ux-writing` (sentence case, sem capslock).
- **Nota**: sem botão que "abra o seletor" — o `ClientesCard` é um dropdown do sidebar e alterá-lo está fora de escopo. O componente aponta para o sidebar em texto.

### `CustomerScopeGuard` + `@TenantId()` (novo, `api-app`)

- **Purpose**: resolver o tenant efetivo da requisição (MTFG-04).
- **Location**: `apps/api-app/src/common/guards/customer-scope.guard.ts` e `apps/api-app/src/common/decorators/tenant-id.decorator.ts`
- **Interfaces**:
  - `resolveTenantScope({ roles, tenantId, customerId }): string` — função pura, testável sem Nest: `mjv-admin` + `customerId` não-vazio → `customerId`; caso contrário → `tenantId`.
  - `CustomerScopeGuard.canActivate(ctx): boolean` — chama a função pura e grava `req.tenantScope`.
  - `@TenantId()` — param decorator síncrono que lê `req.tenantScope`, com fallback para `x-tenant-id`.
- **Dependencies**: roda **depois** do `GatewayContextGuard` (que já provou a origem e populou `req.user.roles`). Sem I/O, sem banco.
- **Reuses**: `parseRolesHeader`, `req.user` do guard existente.
- **Blast radius**: aplicado **só** aos controllers que servem o inventário — `workspaces.controller.ts`, `workspace-documents.controller.ts`, `chat.controller.ts`. `workspace-members`, `documents`, `uploads` e `leads` seguem com `@Headers('x-tenant-id')` intactos. É a mitigação do primeiro risco da spec: a troca de contexto não vaza para rotas administrativas.

---

## Data Models

Nenhum modelo novo. A feature só lê o que já existe (`mjv_customer_assignments`
apenas se TD-2 mudar) e não escreve nada.

---

## Error Handling Strategy

| Cenário | Tratamento | O que o usuário vê |
| --- | --- | --- |
| `mjv-admin` sem cliente numa área escopada | Nenhuma requisição; estado vazio dedicado | "Escolha um cliente…" (MTFG-08), sem spinner e sem erro |
| Seleção removida com requisição em voo | A resposta cai fora da chave corrente e é descartada; estado volta ao adiado | Volta ao estado de MTFG-08 |
| Troca de cliente com requisição em voo | Mesma guarda de chave; a resposta anterior é descartada | Dados do cliente novo, sem piscar os do anterior |
| `x-customer-id` vazio chegando ao `api-app` | Tratado como ausente pela função pura | Comportamento de hoje (tenant do token) |
| `x-customer-id` enviado por papel não-MJV | Ignorado (a decisão depende de `x-app-roles`, que é derivado do JWT) | Nada muda — e não há como escapar do próprio tenant |
| Falha de rede numa área já habilitada | Caminho de erro atual de cada hook | Toast/erro como hoje |

---

## Tech Decisions

| Decisão | Escolha | Racional |
| --- | --- | --- |
| **TD-1** — Onde resolver o tenant no `api-app` | Guard dedicado nos controllers do inventário, não no `GatewayContextGuard` global | O guard global é síncrono e roda em toda rota. Resolver ali mudaria o contexto de rotas administrativas de uma vez — o risco nº 1 da spec. Um guard aplicado por controller mantém o raio explícito e revisável. |
| **TD-2** — `mjv-member` no `api-app` | **Não honrar** `x-customer-id`: o member continua no `x-tenant-id`, como hoje | Três razões. (a) D1 já deixou o member fora da feature. (b) Honrar com validação exige resolver `x-user-sub` → `public.users.id`, e o `api-app` não tem esse lookup pronto — o `keycloak_id` tem histórico de casar **zero** linhas nesta plataforma (dois incidentes: personas e sessões da biblioteca). (c) Sem validação seria escalonamento de privilégio, já que `x-customer-id` vem do cliente. Fail-closed não regride nada: o member vê hoje o que veria depois. **Isto altera o MTFG-04 escrito na spec** — a spec deve ser corrigida antes das tarefas. |
| **TD-3** — O gate mora no sítio de chamada, não numa rota-guarda | Cada hook decide | Uma guarda de rota bloquearia a página inteira, inclusive o corpus global (D3) e a navegação. O inventário da spec é justamente a lista de sítios; gate por sítio é o que o torna verificável. |
| **TD-4** — `scopeKey` na chave de dedup em vez de `useEffect` novo | Chave composta | Padrão já vivo em `use-entrevistas.ts:36` e em `useFetch`. Resolve MTFG-07 e o descarte de resposta obsoleta com o mesmo mecanismo, sem flag `alive`. |
| **TD-5** — Ordem de entrega | `api-app` (MTFG-04) antes do front de Espaços (MTFG-05) | Header sem leitor foi exatamente o defeito da tentativa revertida. |

---

## Gate de verificação

| Alvo | Comando |
| --- | --- |
| `apps/web` | `cd apps/web && pnpm test` |
| `apps/api-app` | `cd apps/api-app && pnpm test` |
| Tipos (o pipeline roda `tsc -b`, não `--noEmit`) | `cd apps/web && pnpm typecheck` |

Testes de transição (MTFG-07) usam `rerender` do mesmo hook com o cliente mudando
`null → A` e `A → B`. Montar já com o cliente definido não prova o requisito.

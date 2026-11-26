# mjv-admin-tenant-fetch-gate — Specification

> Escopo: **Large** (frontend `apps/web` + backend `apps/api-app`).
> Decisões de área cinzenta em [`context.md`](./context.md).
> Estado: requisitos **todos pendentes** — a implementação anterior foi revertida
> em 03/09/2026 por não sustentar a metade "buscar do cliente selecionado".

## Problem Statement

Um `mjv-admin` entra no produto sem cliente escolhido. As rotas operacionais
carregam dados escopados por tenant mesmo nesse estado, e o backend **não deixa a
requisição sem resposta**: os serviços Python resolvem o customer default do
usuário (`customer_default_mjv`) ou, na falta dele, o tenant de origem do token
(`apps/api-personas-sinteticas-quali/.../adapters/http/auth.py:78-135`). O
resultado não é tráfego inútil — é a tela mostrando dados de **um cliente que
ninguém escolheu**, sem nada na UI dizendo de quem são.

O outro lado do mesmo problema é a troca de contexto: escolher o cliente hoje não
garante que a rota aberta passe a ler daquele cliente. Em Espaços isso é
impossível por construção — o `api-app` só sabe escopar pelo `x-tenant-id` que o
gateway deriva do JWT.

## Goals

1. Nenhuma leitura escopada por tenant para `mjv-admin` enquanto não houver
   cliente selecionado.
2. Com cliente selecionado, a rota aberta lê **daquele** cliente — inclusive em
   Espaços, o que exige o `api-app` passar a resolver o customer.
3. Trocar de cliente com a rota aberta refaz a carga.
4. Enquanto adiado, a tela diz que falta escolher um cliente — não finge que não
   há dados.
5. Nenhuma mudança de comportamento para os demais papéis.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Estender o gate ao `mjv-member` | D1: fica com o comportamento atual. |
| Gatear catálogo, perfis e squads da biblioteca | D3: corpus global, não escopado por tenant. |
| Alterar a lista/seleção de clientes (`ClientesCard`) | O componente já grava `currentTenantId`; ver a nota de navegação em Edge Cases. |
| Backfill ou correção de `mjv_customer_assignments` | Dado operacional, fora da feature. |

## Contexto técnico verificado

Levantado em 03/09/2026 contra `d53f6012`. Os requisitos abaixo dependem destes
fatos; se algum mudar, o requisito correspondente muda junto.

| Fato | Evidência |
| --- | --- |
| O `api-app` escopa workspaces por `x-tenant-id`, injetado do claim `tenant_id`; **nenhum** serviço NestJS lê `x-customer-id`. | `apps/api-app/src/presentation/workspaces/workspaces.controller.ts:62`; `apps/api-gateway/src/plugins/auth.helpers.ts:163` |
| Os serviços Python resolvem: customer selecionado → (admin honra sem validar atribuição; member precisa estar atribuído) → customer default → tenant do token. | `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/adapters/http/auth.py:78-135` |
| O ticket do stream de grupos de personas **não** envia `x-customer-id`. | `apps/web/src/features/synthetic-users/services/persona-grupos-ticket.ts:8` |
| A lista de sessões do AI squad **já** envia o customer selecionado. | `apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx:418`; `squad-engine.ts` (`tenantHeaders`) |
| Entrevistas já enviam o customer e já têm o tenant na chave de deduplicação. | `apps/web/src/features/research/services/entrevistas-api.ts:69`; `hooks/use-entrevistas.ts:36` |
| O `PersonaGruposProvider` guarda o efeito por `accessToken`: trocar de cliente sem trocar de token **não** reabre o stream. | `apps/web/src/providers/PersonaGruposProvider.tsx:79` |
| Já existe regra de produto negando a feature `workspaces` para `mjv-*` sem cliente. | `apps/web/src/providers/AuthProvider.tsx:445` |

## Inventário de chamadas

O gate é por **sítio de chamada**, não por página: uma rota que passe no teste
mas tenha um sítio de fora continua vazando. Esta tabela é a definição de
"completo" para MTFG-01..03.

| Área | Sítio | No escopo |
| --- | --- | --- |
| Espaços | `useWorkspaces` (lista) | Sim |
| Espaços | `useWorkspace` (detalhe, documentos, SSE, polling, WebSocket) | Sim |
| Espaços | `useChatSessions` (`/workspaces/:id/chat`) | Sim |
| Personas | `PersonaGruposProvider` (ticket + `EventSource` de grupos) | Sim |
| Personas | `usePersonas` (`/personas/selection`, `/quali/forms`) | Sim |
| Pesquisa | `useEntrevistas`, `useEntrevistaResultados` | Sim |
| AI squad | `SquadSessionsActivity` → `listSquadSessions` | Sim |
| AI squad | `CanvasView` → `sessionDetail` (deep link `/canvas/:sessionId`) | Sim |
| AI squad | `useSquadCatalog`, `useLibrarySquads`, `useLibraryProfiles` | **Não** (D3) |
| Plataforma | `TenantsProvider` (a própria lista de clientes), `AuthProvider` | **Não** |

## User Stories

### P1: Nenhuma leitura antes de escolher o cliente

Como `mjv-admin`, quero que as páginas operacionais não leiam nada antes de eu
escolher um cliente, para nunca ver na tela dado de um cliente que não escolhi.

**Acceptance Criteria**:

1. **MTFG-01** — WHEN um `mjv-admin` sem cliente selecionado abre Espaços (lista, detalhe ou chat do espaço) THEN a aplicação SHALL não emitir nenhuma das requisições do inventário para essa área.
2. **MTFG-02** — WHEN um `mjv-admin` sem cliente selecionado abre Personas ou Pesquisa THEN a aplicação SHALL não abrir o stream de grupos nem requisitar personas, entrevistas ou resultados.
3. **MTFG-03** — WHEN um `mjv-admin` sem cliente selecionado abre qualquer rota sob AI Squads THEN a aplicação SHALL não requisitar a lista de sessões nem o detalhe de sessão, AND SHALL continuar requisitando catálogo, perfis e squads (corpus global, D3).

### P2: Com cliente escolhido, os dados são daquele cliente

Como `mjv-admin`, quero que a rota aberta leia do cliente que escolhi, para que a
troca de cliente signifique troca de dados e não só de rótulo.

**Acceptance Criteria**:

4. **MTFG-04** — WHEN uma requisição chega ao `api-app` com `x-customer-id` THEN o serviço SHALL escopar a leitura por esse customer em vez do `x-tenant-id` do token **se, e somente se**, `x-app-roles` contiver `mjv-admin`. Para qualquer outro papel — `mjv-member` incluído — o `x-customer-id` SHALL ser ignorado e o `x-tenant-id` SHALL prevalecer. `x-customer-id` vazio SHALL ser tratado como ausente. A decisão depende das roles porque `x-app-roles` e `x-tenant-id` são derivados do JWT pelo gateway, enquanto `x-customer-id` vem do cliente; honrá-lo sem checar o papel seria escalonamento de privilégio.
   > Diverge dos serviços Python, que também honram o customer para `mjv-member` mediante atribuição. Motivo em `design.md` TD-2: D1 deixou o member fora da feature, e validar atribuição exigiria um lookup `x-user-sub` → `public.users.id` que o `api-app` não tem e cujo `keycloak_id` já casou zero linhas duas vezes nesta plataforma. Fail-closed não regride nada — o member vê hoje o que veria depois.
5. **MTFG-05** — WHEN há cliente selecionado THEN as requisições de Espaços (lista, detalhe, documentos e chat) SHALL enviar `x-customer-id`.
6. **MTFG-06** — WHEN há cliente selecionado THEN a emissão do ticket do stream de grupos de personas SHALL enviar `x-customer-id`, de modo que o `EventSource` aberto pertença ao cliente escolhido.
7. **MTFG-07** — WHEN o cliente muda com a rota aberta THEN cada sítio do inventário SHALL refazer a carga com o novo contexto, AND o resultado da carga anterior SHALL ser descartado. O `x-customer-id` SHALL fazer parte da chave de deduplicação/efeito de cada sítio — em particular, o guard por `accessToken` do `PersonaGruposProvider` não pode barrar a reabertura.

### P3: A tela explica a espera

Como `mjv-admin`, quero que a tela diga que falta escolher um cliente, para não
ler o vazio como "este cliente não tem nada".

**Acceptance Criteria**:

8. **MTFG-08** — WHEN uma área está adiada por falta de cliente THEN a tela SHALL exibir um estado vazio que peça a seleção de um cliente, distinto do estado vazio de "sem registros" e do estado de carregamento.

### P4: Ninguém mais muda

**Acceptance Criteria**:

9. **MTFG-09** — WHEN o usuário não é `mjv-admin` (incluindo `mjv-member`, `customer-admin` e `customer-member`) THEN a aplicação SHALL manter exatamente o carregamento atual, sem gate e sem header novo além do que já enviava.

## Edge Cases

- WHEN a seleção é removida (volta a "sem cliente") com uma requisição em voo THEN a resposta pendente SHALL ser descartada e o estado SHALL voltar ao adiado — nunca popular a tela.
- WHEN o cliente muda durante uma requisição em voo THEN a resposta do cliente anterior SHALL ser descartada (a chave de requisição já carrega o customer).
- ~~WHEN o `mjv-admin` seleciona um cliente THEN o `ClientesCard` navega para `/`~~ — **resolvido em 04/09/2026** (quick 022): o `navigate('/')` saiu do `handleSelect`. A rota aberta permanece e recarrega no novo contexto, então MTFG-07 passou a ser observável exatamente como escrito, sem a ressalva.
- WHEN o `mjv-admin` não tem nenhum cliente cadastrado THEN as áreas seguem adiadas indefinidamente e MTFG-08 é o que ele vê.
- WHEN o `x-customer-id` chega vazio (string vazia) ao `api-app` THEN SHALL ser tratado como ausente, e não como um customer de id vazio.

## Verificação

Critério: cada requisito nomeia o teste que o prova e a entidade sob teste. Sem
isso um requisito não passa a `Verified`.

| Requirement ID | Como se prova |
| --- | --- |
| MTFG-01 | Testes de `useWorkspaces`, `useWorkspace` e `useChatSessions`: com `appRole='mjv-admin'` e `currentTenantId=null`, o dublê de `apiFetch`/serviço não é chamado. |
| MTFG-02 | Testes de `PersonaGruposProvider` (nem ticket nem `EventSource`), `usePersonas`, `useEntrevistas` e `useEntrevistaResultados`. |
| MTFG-03 | Teste de `SquadSessionsActivity` e do `sessionDetail` do `CanvasView` (não buscam) **e** de `useSquadCatalog`/`useLibrary*` (continuam buscando). |
| MTFG-04 | Testes de unidade da função pura `resolveTenantScope` cobrindo: `mjv-admin` com customer; `mjv-admin` com customer vazio; `mjv-admin` sem customer; `mjv-member` com customer (ignora); `customer-admin` com customer (ignora); sem roles. Mais um teste do `WorkspacesController` provando que a lista sai escopada pelo tenant resolvido, e um do `CustomerScopeGuard` provando que ele roda depois do `GatewayContextGuard`. |
| MTFG-05 | Testes dos hooks de Espaços: com cliente, o header `x-customer-id` chega ao `apiFetch`. |
| MTFG-06 | Teste de `fetchGrupoStreamTicket` e do `PersonaGruposProvider`: o header vai na emissão do ticket. |
| MTFG-07 | **Testes de transição**, com `rerender` do mesmo hook mudando o cliente `null → A` e `A → B`: a segunda carga acontece e a primeira resposta, se chegar depois, é descartada. Montar o hook já com o cliente definido **não** prova este requisito. |
| MTFG-08 | Teste de renderização por área: com `mjv-admin` sem cliente, a tela mostra o texto de seleção e não o vazio de "sem registros". |
| MTFG-09 | Os testes existentes de cada hook, sem `appRole` MJV, seguem verdes e sem header novo. |

Gate do repositório: `pnpm test` no `apps/web` e a suíte do `api-app`. O
frontend roda `tsc -b` no pipeline, não `--noEmit`.

## Requirement Traceability

| Requirement ID | Área | Status | Provado por |
| --- | --- | --- | --- |
| MTFG-01 | apps/web — Espaços | Verified | `use-workspaces.test.tsx` (23), `use-workspace.acoes.test.tsx` (26), `use-chat-sessions.test.tsx` (23) |
| MTFG-02 | apps/web — Personas e Pesquisa | Verified | `PersonaGruposProvider.test.tsx` (10), `use-personas.test.ts` (14), `use-entrevistas.test.tsx` (8), `use-entrevista-resultados.test.tsx` (7) |
| MTFG-03 | apps/web — AI Squads | Verified | `SquadSessionsActivity.crud.test.tsx` (29), `CanvasView.session.test.tsx` (17); corpus global inalterado em `use-squad-catalog`/`use-library-*` (18) |
| MTFG-04 | apps/api-app | Verified | `tenant-scope.spec.ts` (8), `customer-scope.guard.spec.ts` (10), specs dos 3 controllers, e2e 56 verde em banco real |
| MTFG-05 | apps/web — Espaços | **Partial** | Lista, detalhe, documentos, chat e as 4 mutações carimbam o cliente (T7, T8, T9, T19). **Fora**: `upload.service.ts`, `document-sse.service.ts` e `chat-service.ts` — ver Pendências |
| MTFG-06 | apps/web — Personas | Verified | `persona-grupos-ticket.test.ts` (5) + transição `A→B` no provider |
| MTFG-07 | apps/web — todos os sítios | Verified | Testes de transição com `rerender` em `use-workspaces`, `use-workspace.acoes`, `use-chat-sessions`, `PersonaGruposProvider`, `use-personas`, `SquadSessionsActivity.crud` |
| MTFG-08 | apps/web — UI | Verified | `WorkspacesView`, `WorkspaceView`, `HomePersonasView`, `HomeQualiView`, `QualiResearchView`, `SquadSessionsActivity` |
| MTFG-09 | apps/web — regressão | Verified | Suíte do web 3302 de 3304 (as 2 falhas são pré-existentes em develop); `tsc -b` e `pnpm build` limpos; api-app 1375 + 56 e2e |

## Pendências conhecidas ao fechar (03/09/2026)

**MTFG-05 fica Partial.** Três serviços de Espaços seguem sem `x-customer-id`:

| Sítio | Rota | Por que não foi fechado |
| --- | --- | --- |
| `services/upload.service.ts` (5 `fetch`) | `/app/uploads/*` | O `uploads.controller` ficou fora do raio do guard por TD-1. Mandar o header hoje seria inerte — o mesmo defeito que motivou o rollback inicial. |
| `services/document-sse.service.ts` | `/app/documents/events` | Idem. |
| `services/chat-service.ts` (3 `fetch`) | `${API_BASE}/workspaces/...`, sem prefixo `/app` | Rota fora do inventário levantado; exige apuração antes de decidir. |

Fechar exige decisão de escopo: estender o `CustomerScopeGuard` a `uploads.controller`
(e apurar a rota de eventos de documentos), com o E2E correspondente. O upload é a
maior ESCRITA de Espaços ainda descarimbada.

**Duas falhas pré-existentes em develop**: `SquadSessionCard.test.tsx` espera o
subtítulo da receita, mas a linha do `prettyRecipe` está comentada em
`SquadSessionsActivity.tsx` desde antes desta branch (`d53f6012`). Não tocamos.

**`workspaceApiService.getWorkspaces` é código morto** — sem chamador fora do
próprio teste. Deixado sem `headers?` de propósito, para não expandir superfície morta.

## Riscos

- **MTFG-04 mexe na resolução de tenant de um serviço inteiro.** O `api-app` tem
  outras rotas escopadas por `x-tenant-id` além de workspaces. Mitigação em
  `design.md` TD-1: guard aplicado só aos controllers do inventário
  (`workspaces`, `workspace-documents`, `chat`), e não no `GatewayContextGuard`
  global — `workspace-members`, `documents`, `uploads` e `leads` seguem intactos.
- **Ordem de entrega.** MTFG-05 sem MTFG-04 é um header que ninguém lê — foi
  exatamente o defeito da tentativa revertida. Backend antes do front.
- **Dev com `mjv_customer_assignments` vazia.** É o degrau que hoje faz o MJV
  cair no próprio tenant; qualquer teste manual em dev precisa levar isso em
  conta antes de concluir que o gate "não funcionou".

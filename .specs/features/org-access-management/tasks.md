# Gestão de Acessos da Organização — Tasks

> Deriva de [`design.md`](./design.md) · Requisitos em [`spec.md`](./spec.md) · Decisões em [`context.md`](./context.md)
>
> `[P]` = paralelizável (sem dependência pendente e sem conflito de arquivo com outra `[P]` da mesma onda).
> **Gate backend:** `cd apps/api-app && pnpm test` · **Gate frontend:** `cd apps/web && pnpm test`
> **Gate global (antes do commit final):** `pnpm typecheck && pnpm lint`
> Toda task em `apps/web` passa também pelo portão de verificação manual da skill `aira-front`.

## Status

| # | Task | Camada | Status |
| --- | --- | --- | --- |
| T1 | Função pura `resolveManagedCustomerId` | api-app / common | concluída |
| T2 | Decorator `@ManagedCustomerId()` | api-app / common | concluída |
| T3 | `LastActiveAdminError` + `countActiveAdminsByTenant` | api-app / domain + infra | concluída |
| T4 | Regras de atribuição de role | api-app / application | concluída |
| T5 | Guarda de último admin na remoção | api-app / application | concluída |
| T6 | Controller de membros: escopo e roles por handler | api-app / presentation | concluída |
| T7 | Convite: e-mail MJV recusado para caller de cliente | api-app / application | concluída |
| T8 | `GET /admin/organization/overview` | api-app / presentation | concluída |
| T9 | Hook `useOrgAccess` | web / settings | concluída |
| T10 | Variante de permissões `customer-admin` | web / settings | concluída |
| T11 | `TenantOverviewView` com dados reais | web / settings | concluída |
| T12 | Bloqueio de último admin na UI | web / settings | concluída |
| T13 | Verificação de ponta a ponta | — | **parcial** — automatizada verde; falta a passada manual com um `customer-admin` real |

## Desvios da especificação

Registrados aqui porque a implementação divergiu do que a task escreveu, e o motivo importa
para quem for revisar.

| # | Desvio | Motivo |
| --- | --- | --- |
| T2 | O decorator NÃO é exportado num barrel de `common/decorators` | O barrel não existe: os quatro consumidores de `tenant-id.decorator` importam pelo caminho direto (`grep -rn "common/decorators" apps/api-app/src`). Criar um barrel só para este decorator inventaria uma convenção que o repositório não tem |
| T4 | Alvo `mjv-admin` volta 422, não 403 | O `UpdateMemberRoleSchema` só aceita `customer-admin \| customer-member \| mjv-member`: o alvo `mjv-admin` é recusado no DTO antes de chegar ao use case. A regra do use case cobre os dois de qualquer forma (testada em `update-customer-member-role.usecase.spec.ts`); o que muda é o status HTTP de uma linha da tabela de contratos do `design.md` |
| T5 | A guarda de último admin vale para TODO caller, inclusive `mjv-admin` | O `RemoveCustomerMemberUseCase` não recebe `callerRole`, e T6 exige que a assinatura dos use cases não mude. Diferenciar por perfil aqui exigiria um parâmetro novo — decisão que ultrapassa a task. Consequência: um `mjv-admin` também não remove o único admin ativo de um cliente |
| T8 | O recorte do payload vive num use case novo (`GetOrganizationOverviewUseCase`), não no controller | O contrato pede `organization.name` e `organization.status`, que o `CustomerOverviewDto` não carrega, e `seats.used`, que vem do `CustomerMemberRepository`. Fazer isso no controller obrigaria a presentation a injetar dois repositórios — violação da Clean Architecture que o `ARCHITECTURE.md` descreve, e que nenhum controller do `api-app` comete hoje. O `GetCustomerOverviewUseCase` segue **inalterado**, como o design pede |
| T11 | `welcomeEmailEnabled`/`onWelcomeEmailChange` saíram da Visão geral | Eram alimentados por `useTenants().update`, que chama `PATCH /admin/customers/:id` — rota de perfil MJV. Sem o provider, não há fonte para o toggle, e mantê-lo produziria um controle que falha com 403. O `MembersList` já trata as duas props como opcionais |
| T11 | O `FeatureToggleMatrix` do accordion continua renderizando, agora sem `toolsEnabled` | Mesma origem: `tools_enabled` vinha do `useTenants()`. O painel já era local-only nesta tela (sem `onFeatureFlagChange`, nada persistia). Removê-lo mexeria nas condições de render do `MembersList`, que o drill-in MJV compartilha — mudança que a task não pede. Vale reabrir junto com a D4 |
| T12 | A própria linha do viewer segue mostrando só "Editar perfil" | T12 pede que, havendo outro admin, as ações fiquem disponíveis "inclusive sobre o próprio usuário" (D6). Hoje o `MembersList` corta todas as ações destrutivas da linha do próprio usuário, em todas as variantes; mudar isso alteraria o drill-in MJV junto, contrariando "as demais variantes não mudam de comportamento". O auto-rebaixamento da D6 continua permitido **no backend**, e o comportamento atual está caracterizado em teste |

---

## Onda 1 — Fundação do backend

### T1 [P] — Função pura `resolveManagedCustomerId`

**O quê:** resolver qual organização uma requisição de gestão de acesso administra. Perfis MJV usam
o parâmetro da rota; perfis de cliente usam sempre o tenant do token, e o parâmetro é ignorado.

**Onde:** `apps/api-app/src/common/managed-customer.ts` (novo)

**Depende de:** —

**Reusa:** o desenho de `apps/api-app/src/common/tenant-scope.ts` — função pura, sem Nest, sem I/O,
com o racional de confiança de cada entrada no docblock.

**Pronto quando:**
- Caller com `mjv-admin` ou `mjv-member` recebe de volta o `customerIdParam`
- Caller sem role MJV recebe o `tenantId`, qualquer que seja o `customerIdParam`
- `customerIdParam` ausente, vazio ou só espaços, com caller MJV, recai no `tenantId`
- O docblock registra por que o parâmetro é ignorado e não comparado (D2)

**Testes:** `src/common/__tests__/managed-customer.spec.ts` — as quatro condições acima, mais
`customer-admin` tentando apontar para outra organização.

**Gate:** `cd apps/api-app && pnpm test`

**Rastreia:** RN-OAM-002, RN-OAM-011

---

### T3 [P] — `LastActiveAdminError` + `countActiveAdminsByTenant`

**O quê:** o erro de domínio e a contagem que sustentam a regra de "a organização nunca fica sem
admin ativo".

**Onde:**
- `apps/api-app/src/domain/customer-member/customer-member.errors.ts`
- `apps/api-app/src/domain/customer-member/customer-member.repository.ts` (assinatura)
- `apps/api-app/src/infrastructure/persistence/prisma-customer-member.repository.ts`

**Depende de:** —

**Reusa:** `countActiveByTenant` (mesmo arquivo, linhas 65-69) como molde da query.

**Pronto quando:**
- `LastActiveAdminError` existe com `code: 'LAST_ACTIVE_ADMIN'`, `httpStatus: 409` e mensagem
  acionável em PT-BR, no padrão dos demais erros do arquivo
- `countActiveAdminsByTenant(tenantId)` conta `appRole: 'customer-admin'` com `status: 'active'` —
  sem `pending`, ao contrário de `countActiveByTenant`
- A interface do repositório declara o método

**Testes:** unit do repositório com Prisma dublado, cobrindo tenant com 0, 1 e 2 admins ativos, e
confirmando que `pending` não entra na contagem.

**Gate:** `cd apps/api-app && pnpm test`

**Rastreia:** RN-OAM-007

---

### T7 [P] — Convite: e-mail MJV recusado para caller de cliente

**O quê:** um caller `customer-admin` não cria vínculo de consultor MJV. A bifurcação por domínio
do e-mail continua valendo para callers MJV.

**Onde:** `apps/api-app/src/application/customer-member/invite-customer-members.usecase.ts`

**Depende de:** —

**Reusa:** a detecção `email.toLowerCase().endsWith('@mjv.com.br')` já presente no `execute`.

**Pronto quando:**
- Caller `customer-admin` convidando `@mjv.com.br` recebe o item com `status: 'error'` e mensagem
  explicando que o vínculo de consultor é operação interna
- Nenhum `MjvAssignment` nem usuário é criado nesse caminho
- Caller `mjv-admin` mantém o comportamento atual, incluindo a criação de usuário MJV
- O e-mail recusado não entra na contagem de assentos do lote

**Testes:** `src/application/customer-member/__tests__/` — caller de cliente com e-mail MJV, caller
MJV com e-mail MJV (regressão), lote misto.

**Gate:** `cd apps/api-app && pnpm test`

**Rastreia:** RN-OAM-003 · Decisão D5

---

## Onda 2 — Regras de negócio

### T2 — Decorator `@ManagedCustomerId()`

**O quê:** expor a T1 aos handlers como parâmetro injetado.

**Onde:** `apps/api-app/src/common/decorators/managed-customer-id.decorator.ts` (novo)

**Depende de:** T1

**Reusa:** `tenant-id.decorator.ts` — inclusive o padrão de exportar a fábrica à parte
(`managedCustomerIdFactory`) para testar sem subir o Nest.

**Pronto quando:**
- A fábrica lê `req.user.roles`, `req.headers['x-tenant-id']` e o parâmetro `customerId` da rota, e
  delega a decisão à T1
- Roles ausentes em `req.user` recaem no `x-app-roles`, como faz o `CustomerScopeGuard`
- O decorator é exportado no barrel de `common/decorators`

**Testes:** `__tests__/managed-customer-id.decorator.spec.ts` com `ExecutionContext` dublado —
caller MJV, caller de cliente, e o fallback de roles.

**Gate:** `cd apps/api-app && pnpm test`

**Rastreia:** RN-OAM-002

---

### T4 — Regras de atribuição de role

**O quê:** substituir a condição única de hoje pelas quatro regras da spec, liberando a promoção a
admin e fechando as roles MJV.

**Onde:** `apps/api-app/src/application/customer-member/update-customer-member-role.usecase.ts`

**Depende de:** T3

**Reusa:** `MemberRoleForbiddenError` (existente) e `countActiveAdminsByTenant` (T3).

**Pronto quando:**
- Caller `customer-admin` atribui `customer-admin` a um `customer-member` — permitido (RN-OAM-006)
- Caller `customer-admin` atribui `customer-member` a um `customer-admin` — permitido, salvo
  quando o alvo é o único admin ativo, caso em que lança `LastActiveAdminError` (RN-OAM-007)
- Caller `customer-admin` atribui `mjv-admin` ou `mjv-member` — `MemberRoleForbiddenError`
  (RN-OAM-008)
- Caller `customer-admin` altera a role de um membro cuja role atual é `mjv-*` —
  `MemberRoleForbiddenError` (RN-OAM-011)
- Caller `mjv-admin` mantém acesso a todas as roles, sem a checagem de último admin
- A contagem de admins só é consultada quando a operação é de fato um rebaixamento — não em toda
  chamada

**Testes:** `__tests__/update-customer-member-role.usecase.spec.ts` — um caso por linha da tabela
de contratos do `design.md`, mais a regressão do caller `mjv-admin`.

**Gate:** `cd apps/api-app && pnpm test`

**Rastreia:** RN-OAM-006, RN-OAM-007, RN-OAM-008, RN-OAM-011

---

### T5 — Guarda de último admin na remoção

**O quê:** remover o único admin ativo deixaria a organização sem gestão. Recusar.

**Onde:** `apps/api-app/src/application/customer-member/remove-customer-member.usecase.ts`

**Depende de:** T3

**Reusa:** `countActiveAdminsByTenant` (T3), `LastActiveAdminError` (T3).

**Pronto quando:**
- Remover um `customer-admin` ativo que é o único da organização lança `LastActiveAdminError`
- Remover um `customer-admin` havendo outro ativo funciona
- Remover um `customer-member` nunca consulta a contagem
- A idempotência atual é preservada: membro já `removed` retorna sem erro e sem consultar a contagem

**Testes:** `__tests__/remove-customer-member.usecase.spec.ts` — os quatro casos acima.

**Gate:** `cd apps/api-app && pnpm test`

**Rastreia:** RN-OAM-005, RN-OAM-007

---

## Onda 3 — Superfície HTTP

### T6 — Controller de membros: escopo e roles por handler

**O quê:** a organização passa a vir do token para perfis de cliente, e as ações exclusivas do
`mjv-admin` deixam de ser alcançáveis pelo `@Roles` da classe.

**Onde:** `apps/api-app/src/presentation/admin/customer-members/customer-members.controller.ts`

**Depende de:** T2, T4, T5

**Reusa:** `@ManagedCustomerId()` (T2).

**Pronto quando:**
- Todos os handlers trocam `@Param('customerId')` por `@ManagedCustomerId()`
- `disable` e `enable` declaram `@Roles('mjv-admin')` (RN-OAM-009 / D3)
- `updateMemberFeatureFlags` declara `@Roles('mjv-admin', 'mjv-member')` (D4)
- Um `customer-admin` apontando para outra organização opera na própria — e o `findById` do use
  case devolve `MemberNotFoundError` para membros de fora
- A assinatura dos use cases não muda

**Testes:** `__tests__/customer-members.controller.spec.ts`
- Atualizar a asserção da linha 226: `customer-admin` atribuindo `customer-admin` passa a ser
  permitido; o caso de escalonamento migra para alvo `mjv-*`
- Manter a linha 247 (header forjado) e acrescentar o par: parâmetro de rota de outra organização
  é ignorado para caller de cliente
- Novos: `customer-admin` recebe 403 em `disable`, `enable` e `feature-flags`
- Regressão: `mjv-admin` segue operando por parâmetro de rota em todos os handlers

**Gate:** `cd apps/api-app && pnpm test`

**Rastreia:** RN-OAM-002, RN-OAM-009, RN-OAM-011

---

### T8 [P] — `GET /admin/organization/overview`

**O quê:** a leitura self-scoped que a tela do Customer Admin consome, sem parâmetro de organização
e sem os KPIs financeiros.

**Onde:**
- `apps/api-app/src/presentation/admin/organization/organization.controller.ts` (novo)
- `apps/api-app/src/presentation/admin/organization/dto/organization-overview.dto.ts` (novo)
- `apps/api-app/src/presentation/admin/organization/organization.module.ts` (novo)
- registro no `app.module.ts`

**Depende de:** — (paralelo à Onda 2; não toca nos arquivos de T4/T5/T6)

**Reusa:** `GetCustomerOverviewUseCase` sem alteração; `@TenantId()` de
`common/decorators/tenant-id.decorator.ts`; `countActiveByTenant` do
`CustomerMemberRepository`.

**Pronto quando:**
- `GET /admin/organization/overview` responde 200 com `organization`, `seats`, `plan.name` e
  `members`, conforme o contrato do `design.md`
- Nenhum campo financeiro (`mrrBrl`, `marginBrl`, `aiCostBrl`, `aiTokens*`, `storage*`) aparece na
  resposta
- `seats.used` vem de **`countActiveByTenant`** — a mesma contagem que bloqueia o convite — e
  **não** de `kpis.membersUsed`, que é `_count.users` cru e inclui `removed`/`disabled`
  (`prisma-tenant-usage.repository.ts:68`)
- `seats.limit` vem de `kpis.seatsLimit`
- `@Roles('mjv-admin', 'mjv-member', 'customer-admin')`
- A rota não aceita identificador de organização em path nem em query

**Testes:** `__tests__/organization.controller.spec.ts` — payload reduzido (asserção explícita de
ausência dos campos financeiros), organização vinda do `@TenantId()`, 403 para role desconhecida, e
um caso com membro `disabled` no tenant provando que `seats.used` não o conta.

**Gate:** `cd apps/api-app && pnpm test`

**Rastreia:** RN-OAM-001, RN-OAM-002, RN-OAM-010 · Decisão D7

---

## Onda 4 — Frontend

### T9 — Hook `useOrgAccess`

**O quê:** a fonte de dados única da tela do Customer Admin — leitura do overview self-scoped e as
três mutações.

**Onde:** `apps/web/src/features/settings/hooks/use-org-access.ts` (novo)

**Depende de:** T8 (contrato), T6 (mutações escopadas pelo token)

**Reusa:** `use-customer-members.ts` como molde — `useFetch` com contador `version` que sobe a cada
mutação, `apiFetch`, tratamento de `ApiError` com `toast`.

**Pronto quando:**
- Expõe `members`, `seatsUsed`, `seatsLimit`, `planName`, `loading`, `error`, `refresh`, `invite`,
  `changeRole`, `remove`
- `error` é preenchido quando a carga falha — não fica em `loading` indefinido
- Cada mutação invalida a lista e o contador de assentos
- `LAST_ACTIVE_ADMIN` e `SEATS_LIMIT_EXCEEDED` chegam à UI com a mensagem do backend, não com a
  genérica
- Não importa nada de `@/mocks`

**Testes:** `use-org-access.test.tsx` — carga com sucesso, carga com erro, invalidação após cada
mutação, e a propagação das duas mensagens de erro de negócio.

**Gate:** `cd apps/web && pnpm test`

**Rastreia:** RN-OAM-001, RN-OAM-004, RN-OAM-007, RN-OAM-010, NFR-OAM-001, NFR-OAM-002

---

### T10 [P] — Variante de permissões `customer-admin`

**O quê:** as ações que o Customer Admin tem na própria organização.

**Onde:** `apps/web/src/features/settings/lib/members-permissions.ts`

**Depende de:** —

**Reusa:** a estrutura de `permissionsForVariant`.

**Pronto quando:**
- `ClienteMembersVariant` inclui `'customer-admin'`
- A variante devolve `source: 'customer'` e
  `{ canChangeRole: true, canDeactivate: false, canRemove: true, canInvite: true }`
- O comentário do arquivo passa a descrever `commercial` como exclusiva do drill-in MJV
- As variantes existentes não mudam de comportamento

**Testes:** atualizar/estender o spec da função com a variante nova e a regressão das três antigas.

**Gate:** `cd apps/web && pnpm test`

**Rastreia:** RN-OAM-009 · Decisão D3

---

### T11 — `TenantOverviewView` com dados reais

**O quê:** trocar a dependência da lista global de clientes pelo hook próprio, e passar os dados e
callbacks ao `MembersList`.

**Onde:** `apps/web/src/features/settings/components/overview/TenantOverviewView.tsx`

**Depende de:** T9, T10

**Reusa:** `MembersList` — já aceita `members`, `seatsLimit`, `onInvite`, `onChangeRole` e
`onRemove` por prop. A única adição ao componente é a prop opcional `seatsUsed` descrita abaixo.

**Pronto quando:**
- `useTenants()` sai do componente; `useOrgAccess()` entra
- Os três estados renderizam: skeleton em `loading`, mensagem com ação de repetir em `error`, lista
  quando carregado — o `"Carregando…"` permanente desaparece
- `MembersList` ganha a prop **opcional** `seatsUsed`, e `MembersList.tsx:344` passa a ser
  `const totalUsed = seatsUsed ?? members.length` — o drill-in MJV, que não passa a prop, mantém o
  comportamento atual
- A Visão geral passa `seatsUsed` vindo do `seats.used` do contrato de T8 (RN-OAM-010: `active` +
  `pending`, sem contar desabilitados como o cálculo interno de `members.length` faz hoje)
- `MembersList` recebe também `members`, `seatsLimit`, `onInvite`, `onChangeRole`, `onRemove` e a
  variante de T10
- Nenhum dado de `MOCK_MEMBERS` alcança a tela
- O `OperationsPanel` segue composto como hoje

**Testes:** `TenantOverviewView.test.tsx` (novo) — os três estados, a lista renderizando os membros
do hook dublado, e uma asserção de que nenhum nome de `MOCK_MEMBERS` aparece. Em
`MembersList.test.tsx`, dois casos para a prop nova: com `seatsUsed` o contador usa o valor
recebido; sem ela, mantém `members.length` (regressão do drill-in).

**Gate:** `cd apps/web && pnpm test` + verificação manual da skill `aira-front`

**Rastreia:** RN-OAM-001, RN-OAM-010, NFR-OAM-001, NFR-OAM-004

---

### T12 — Bloqueio de último admin na UI

**O quê:** desabilitar rebaixamento e remoção do último admin ativo, com o motivo visível antes do
clique.

**Onde:** `apps/web/src/features/settings/components/MembersList.tsx` (uso da helper existente na
variante nova)

**Depende de:** T11

**Reusa:** `isLastActiveAdmin` de `src/features/settings/lib/members.ts` — já cobre o caso
`customer-admin` e não precisa mudar.

**Pronto quando:**
- Sendo o alvo o único `customer-admin` ativo, as ações de rebaixar e remover aparecem
  desabilitadas com tooltip explicando
- Havendo outro admin ativo, ambas ficam disponíveis — inclusive sobre o próprio usuário (D6)
- O erro `LAST_ACTIVE_ADMIN` vindo do backend continua sendo exibido caso a ação escape pela UI
  (NFR-OAM-003)
- As demais variantes não mudam de comportamento

**Testes:** casos em `MembersList.acoes.test.tsx` — único admin, dois admins, e o próprio usuário
como alvo.

**Gate:** `cd apps/web && pnpm test` + verificação manual da skill `aira-front`

**Rastreia:** RN-OAM-007, NFR-OAM-003

---

## Onda 5 — Fechamento

### T13 — Verificação de ponta a ponta

**O quê:** confirmar os cinco critérios de aceite com um `customer-admin` real, e a ausência de
regressão nos perfis MJV.

**Depende de:** T1–T12

**Pronto quando:**

| Verificação | Critério |
| --- | --- |
| Visão geral carrega com os usuários reais da organização | OAM-US-01 |
| Convite dentro do limite cria o usuário; acima recusa o lote | OAM-US-02 |
| Remoção encerra o acesso e libera o assento | OAM-US-03 |
| Promoção de `customer-member` a `customer-admin` funciona | OAM-US-04 |
| Rebaixar o único admin é recusado | OAM-US-04.3 |
| Requisição apontando para outra organização não devolve dados dela | OAM-US-05 |
| `mjv-admin` opera qualquer cliente como antes | OAM-US-05.3 |
| `mjv-member` opera as organizações do escopo como antes | OAM-US-05.4 |

**Gate:** `pnpm test && pnpm typecheck && pnpm lint`

**Rastreia:** todos

**Estado (09/09/2026).** A metade automatizada está verde e cada critério tem teste:

| Verificação | Onde está coberta |
| --- | --- |
| OAM-US-01 | `TenantOverviewView.test.tsx` (três estados + ausência de `MOCK_MEMBERS`), `use-org-access.test.tsx` |
| OAM-US-02 | `invite-customer-members.usecase.spec.ts`, `use-org-access.test.tsx` (mensagem de `SEATS_LIMIT_EXCEEDED`) |
| OAM-US-03 | `remove-customer-member.usecase.spec.ts`, `use-org-access.test.tsx` |
| OAM-US-04 | `update-customer-member-role.usecase.spec.ts`, `customer-members.controller.spec.ts` |
| OAM-US-04.3 | `update-customer-member-role.usecase.spec.ts` + `MembersList.acoes.test.tsx` (bloqueio na UI) |
| OAM-US-05 | `managed-customer.spec.ts`, `managed-customer-id.decorator.spec.ts`, `customer-members.controller.spec.ts` |
| OAM-US-05.3 / 05.4 | `customer-members.controller.spec.ts` (regressão MJV por parâmetro de rota) |

**Falta:** a passada manual com um `customer-admin` real contra o ambiente, que é o que a task
pede de fato e nenhum teste substitui.

**Estado dos portões, apurado no dia:**

| Portão | Resultado |
| --- | --- |
| `pnpm --filter api-app test` | 158 arquivos, 1434 testes — verde |
| `pnpm --filter web test` | 276 arquivos, 3355 testes — 2 falhas em `SquadSessionCard.test.tsx`, **pré-existentes** (reproduzem com as mudanças em stash) |
| `pnpm --filter web typecheck` | limpo |
| `pnpm --filter api-app typecheck` | 142 erros — baseline era 146; nenhum novo, quatro corrigidos de passagem |
| `pnpm --filter api-app lint` | 308 problemas (102 erros, 206 avisos) — idêntico ao baseline |
| `pnpm --filter web lint` | o app não tem ESLint configurado |

---

## Grafo de dependências

```mermaid
flowchart LR
    T1 --> T2 --> T6
    T3 --> T4 --> T6
    T3 --> T5 --> T6
    T7 -.-> T13
    T6 --> T9
    T8 --> T9
    T9 --> T11
    T10 --> T11
    T11 --> T12 --> T13
    T6 --> T13
```

**Ondas paralelizáveis:** `T1‖T3‖T7‖T8` → `T2‖T4‖T5‖T10` → `T6` → `T9` → `T11` → `T12` → `T13`

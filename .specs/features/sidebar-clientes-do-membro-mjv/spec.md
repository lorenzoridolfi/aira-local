# Sidebar: clientes associados ao membro MJV

> Porte: **Medium** (backend + front, < 10 passos). Implementa o **VMM-01** da spec
> [`visualizacoes-membro-mjv`](../visualizacoes-membro-mjv/spec.md), que nunca foi
> entregue.

## Problema

O card **Clientes** do sidebar (`apps/web/src/components/shared/ClientesCard.tsx`)
lista **todos** os clientes da plataforma para qualquer perfil MJV. Um `mjv-member`
(ex.: `diogo.miranda@mjv.com.br`) vê clientes com os quais não tem relação.

Causa, nas duas pontas:

- **Backend** — `GET /admin/customers` (`CustomersController.list` →
  `ListCustomersUseCase`) chama `customerRepo.findAll()` para `mjv-admin` **e**
  `mjv-member`, sem olhar quem pede.
- **Front** — o `ClientesCard` usa `useTenants()` sem filtro. O filtro que existe
  em `TenantSwitcher` e `SettingsView` usa `user.mjvScopeTenants`, campo que
  **nada preenche** (só é declarado no `AuthProvider`): para o member ele é sempre
  `[]`, o que esconde o `TenantSwitcher` e zera a lista da `SettingsView`.

A associação já existe no banco: `mjv_customer_assignments (mjv_user_id, customer_id)`,
com `mjv_user_id → users.id`.

> Nota de nomenclatura: o pedido fala em "mjv-user"; a role no código é
> **`mjv-member`** (`ROLES.MJV_USER = 'mjv-member'` no api-auth).

## Objetivos

- [ ] `mjv-member` vê no card Clientes **só** os clientes de `mjv_customer_assignments`.
- [ ] `mjv-admin` continua vendo **todos** os clientes.
- [ ] A restrição vale no **backend** — o front não recebe clientes fora do escopo.

## Fora de escopo

| Item | Motivo |
| --- | --- |
| Honrar `x-customer-id` de `mjv-member` no `api-app` (`resolveTenantScope`) | Decisão da `mjv-admin-tenant-fetch-gate`; mexe em todos os controllers gateados. Follow-up. |
| 403 em `/:customerId/overview` e `/audit-events` para cliente não associado (VMM-03/05) | Outras rotas; mesmo mecanismo, PR próprio. |
| Criar/alterar atribuições | Já existe em `mjv-assignments.controller`. |
| `customer-admin` / `customer-member` | Não veem o card (inalterado). |

---

## User Stories

### P1: Member vê só os clientes dele ⭐ MVP

**História:** Como `mjv-member`, quero que o card Clientes do sidebar liste só os
clientes associados a mim, para operar apenas no meu escopo.

**Critérios de aceite:**

1. WHEN um `mjv-member` chama `GET /app/admin/customers` THEN o `api-app` SHALL
   devolver só os clientes com linha em `mjv_customer_assignments` para
   `mjv_user_id = <sub do token>`.
2. WHEN o `mjv-member` não tem nenhuma atribuição THEN SHALL devolver `[]` (200).
3. WHEN a requisição de um `mjv-member` chega sem `x-user-sub` THEN SHALL devolver
   `[]` (fail-closed, nunca a lista global).
4. WHEN o `mjv-member` abre o card Clientes THEN o sidebar SHALL listar exatamente
   os clientes devolvidos pelo item 1, em ordem alfabética (já feito no
   `TenantsProvider`).
5. WHEN o member não tem clientes THEN o card SHALL mostrar "Nenhum outro cliente"
   (comportamento atual do dropdown vazio / clique leva à Home — inalterado).

**Teste independente:** logar como `diogo.miranda@mjv.com.br` em dev → card Clientes
mostra só os clientes atribuídos a ele (conferir contra
`SELECT customer_id FROM mjv_customer_assignments WHERE mjv_user_id = <id>`).

### P1: Admin continua vendo todos ⭐ MVP

**História:** Como `mjv-admin`, quero continuar vendo todos os clientes.

1. WHEN um `mjv-admin` chama `GET /app/admin/customers` THEN SHALL devolver todos
   os clientes, como hoje (sem consultar atribuições).
2. WHEN o token traz `mjv-admin` e `mjv-member` juntos THEN vale `mjv-admin` (lista
   global).

### P2: Remover o filtro morto `mjvScopeTenants` do front

**História:** Como `mjv-member`, quero que o `TenantSwitcher` e a lista de clientes
em Configurações mostrem os mesmos clientes do sidebar.

1. WHEN a lista do backend já vem recortada THEN `TenantSwitcher` e `SettingsView`
   SHALL usar `tenants` sem refiltrar por `mjvScopeTenants` (campo nunca preenchido).
2. WHEN o `currentTenantId` salvo no sessionStorage não está na lista do member
   THEN a seleção SHALL ser descartada (hoje `isStaleForScope` depende do campo morto).

---

## Edge cases

- WHEN o `x-user-sub` não casa nenhum `users.id` THEN `[]`.
- WHEN a atribuição aponta para cliente `disabled` THEN ele aparece (o admin também
  o vê hoje — mesmo recorte de status para os dois perfis).
- WHEN o admin cria um cliente THEN nada muda para o member até ser atribuído.

## Decisões

- **D1 — Filtro no backend, não só no front.** O gate do front é de ruído; a
  VMM-01 pede que o member "veja apenas" os dele. Lista recortada no `api-app`.
- **D2 — Identidade = `x-user-sub`.** O `api-auth` assina `sub: user.id`
  (`public.users.id`) nos três fluxos (local, Google, refresh), e o gateway
  repassa `x-user-sub` (já usado em `chat.controller`). Isso contradiz o comentário
  de `common/tenant-scope.ts` ("o api-app não tem o lookup") — ele é da era
  Keycloak; o comentário será corrigido. ⚠ Validar em dev que o `sub` do token do
  Diogo == `users.id` dele antes de fechar.
- **D3 — Reuso:** `MjvAssignmentRepository.findAllByMjvUser` já existe.

## Rastreabilidade

| ID | Requisito | Story | Status |
| --- | --- | --- | --- |
| SCM-01 | `GET /admin/customers` recorta por atribuição para `mjv-member` | P1 member | Implemented |
| SCM-02 | Sem `x-user-sub` / sem atribuição → `[]` | P1 member | Implemented |
| SCM-03 | `mjv-admin` segue com lista global | P1 admin | Implemented |
| SCM-04 | Card Clientes reflete a lista recortada | P1 member | Implemented — validar em dev |
| SCM-05 | `TenantSwitcher`/`SettingsView` sem filtro `mjvScopeTenants` | P2 | Implemented |
| SCM-06 | Seleção stale fora da lista é descartada | P2 | Deferred — ver desvio |

## Passos previstos (Execute)

1. `api-app`: `CustomersController.list` lê `req.user.roles` + `@Headers('x-user-sub')`;
   `ListCustomersUseCase.execute({ roles, userId })` — admin → `findAll`; member →
   ids de `findAllByMjvUser` → filtra. Testes unitários do use case + controller.
2. Corrigir o comentário de `common/tenant-scope.ts` (D2).
3. `web` (P2): tirar o filtro `mjvScopeTenants` de `TenantSwitcher`/`SettingsView`;
   stale = id fora de `tenants` carregados. Ajustar testes.
4. Gates: `api-app` vitest + `tsc`; `web` vitest + `tsc -b` (baseline de develop).
5. Validação em dev com `diogo.miranda@mjv.com.br` (member) e uma conta `mjv-admin`.

## Desvios (Execute, 30/09/2026)

- **SPEC_DEVIATION SCM-06 — adiado.** Descartar a seleção stale pela lista exigiria
  que o `TenantProvider` lesse o `TenantsProvider`; seis suítes montam o
  `TenantProvider` sozinho e quebrariam. O `isStaleForScope` antigo segue inerte
  (o campo `mjvScopeTenants` nunca é preenchido). Impacto baixo: para o member o
  `api-app` já ignora o `x-customer-id`, e o card mostra "Nenhum selecionado"
  quando o id salvo não está na lista.
- `useMjvScopeTenants` removido (ficou sem consumidor). O campo
  `AuthUser.mjvScopeTenants` continua, usado só pelo guard inerte acima.
- `list-customers.usecase.spec.ts` já falhava em 3 testes no develop (injetava um
  `PlanRepository` que o use case não recebe mais). Adaptado para
  `planFeatureFlags` no cliente; os 2 testes do `PlanRepository` saíram. Resta 1
  falha **pré-existente e fora de escopo**: "nome legado de Personas" — o
  `resolvePlanTools` não aceita mais `Pesquisa Quali` (mesma causa das falhas de
  `plan-tools.spec`, `update-plan.usecase.spec` etc.).

## Gates

- api-app: `tsc` sem erro nos arquivos tocados; vitest 1977/2003. As 26 falhas estão
  todas em specs de plano/tools, anteriores a esta mudança.
- web: `tsc -b` limpo; vitest 4712/4714 — 2 falhas em `BriefingStep.test.tsx`,
  sem relação com os arquivos tocados.

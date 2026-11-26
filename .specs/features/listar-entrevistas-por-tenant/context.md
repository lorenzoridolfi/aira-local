# Context — Decisões do usuário (discuss)

## Resolução de tenant por tipo de usuário
- **Usuário de tenant** (roles `customer-admin`/`customer-member`): tenant vem de
  `public.users.tenant_id` onde `keycloak_id = x-user-sub`.
- **Usuário MJV** (roles `mjv-admin`/`mjv-member`): tenant é o **customer atual
  selecionado**, validado contra `public.mjv_customer_assignments`
  (`mjv_user_id = <user>` AND `customer_id = <customer atual>`).

## MJV sem customer selecionado (refinamento pós-bug do 400)
- `/quali` é acessível por `mjv-member` sem scope, então MJV chega sem seleção e
  o front não envia `x-customer-id`. O 400 anterior virava erro na tela.
- Decisão (opção 1): MJV sem seleção **não** dá 400 — resolve para o customer
  **mais recentemente atribuído** em `public.mjv_customer_assignments`
  (`ORDER BY assigned_at DESC`); sem nenhuma atribuição → fallback `0000…`.
- 403 permanece quando o MJV envia um `x-customer-id` ao qual não está atribuído.

## mjv-admin é cross-tenant total
- Quando `mjv-admin` seleciona um cliente, as entrevistas desse tenant carregam
  **independente** de atribuição em `mjv_customer_assignments` (admin vê todos).
- A validação por atribuição (403) permanece apenas para `mjv-member`.

## MJV multi-customer → customer atual selecionado
- Confirmado: MJV vê apenas o customer atualmente selecionado (não a união).
- O front já tem esse estado: `TenantProvider.currentTenantId`
  (`providers/TenantProvider.tsx`, sessionStorage `currentTenantId`), trocado via
  TenantSwitcher. Falta **trafegá-lo ao backend** — `apiFetch` (`lib/api.ts`) hoje não
  envia header de tenant/customer.
- Mecanismo escolhido: header **`x-customer-id`** com `currentTenantId` na chamada de
  listagem. O serviço de personas valida a atribuição do MJV antes de usar.

## Onde resolver
- **No serviço de personas** (`api-personas-sinteticas-quali`), via query cross-schema
  ao `public` (mesmo Postgres). Não envolve mudar o bypass do gateway.

## Identidade / join
- `personas` identifica usuário por `google_sub` = header `x-user-sub` (sub do Keycloak).
- `public.users.keycloak_id` armazena o mesmo sub → join por `keycloak_id = x-user-sub`.

## Discriminador MJV vs tenant
- Via header `x-app-roles` (CSV). Contém `mjv-admin`/`mjv-member` → MJV; caso contrário,
  trata como usuário de tenant.

## Backfill / fallback
- Migração faz backfill das entrevistas existentes para `00000000-0000-0000-0000-000000000000`.
- Se o usuário não for encontrado em `public.users`, fallback para o tenant default
  `0000…` (cobre usuários só-dev presentes apenas em `personas.users`).

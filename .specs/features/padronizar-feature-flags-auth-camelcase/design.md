# Design — Feature flags da autenticação: atributo único, plano e efetivo

> Escopo elevado para **Large**. A decisão do usuário (1) unificar em um único `featureFlags`
> camelCase e (2) no **formato plano efetivo** (resolvido para o tenant atual) transforma o
> contrato de auth e exige um mecanismo de **re-resolução das flags ao trocar de cliente** para
> perfis mjv-*. Mecanismo escolhido: **forçar `/auth/refresh`** passando o tenant selecionado.

## Objetivo

A resposta `user` de `/auth/login`, `/auth/google` e `/auth/refresh` expõe **um único** atributo
`featureFlags: Record<flag, boolean>` (camelCase), já resolvido para o **contexto efetivo** (o
tenant atual). Os atributos `feature_flags`, `feature_flags_by_customer` e `featureFlagsByCustomer`
deixam de existir no contrato.

## Estado atual (resumo da investigação)

- `resolve-user-feature-flags.ts` (api-app) resolve **dois formatos**: `featureFlags` (plano,
  customer-*/admin) e `featureFlagsByCustomer` (mapa por cliente, mjv-*, **todos** os assignments).
- `auth.controller.ts` (api-auth) duplica em snake_case via `toUserResponse` → corpo carrega
  `featureFlags` **e** `feature_flags` ao mesmo tempo (bug original).
- Refresh resolve flags via `findByEmail` → `FindUserByEmailUseCase` → `resolveUserFeatureFlags`.
- Login resolve via `verify-credentials` → `VerifyCredentialsUseCase` → `resolveUserFeatureFlags`.
- **Não existe** endpoint/parametrização para resolver flags de **um** tenant específico.
- Front: `currentTenantId` vive só no `sessionStorage` (`TenantProvider`); mjv troca via
  `TenantSwitcher`; `useCanUseFeature` lê o mapa em memória sem refetch. `User.featuresByCustomer`
  é consumido **apenas** dentro do `AuthProvider` (hook + testes) — sem consumidores externos.
- Convenção existente: header `x-tenant-id` é **derivado e sobrescrito pelo gateway** a partir do
  claim `tenant_id` do JWT (`tenant-context.ts`). Existe `findByUserAndCustomer(mjvUserId, customerId)`.

## Decisão arquitetural

### 1. Contrato único e plano
`AppUser` (api-auth port e api-app `verify-credentials.AppUser`) passa a ter **somente**
`featureFlags?: Record<string, boolean>`. Remove-se `featureFlagsByCustomer`. O controller emite
`user: result.user` direto (camelCase; omitido quando `undefined`), sem `toUserResponse`.

### 2. Resolução efetiva por contexto de tenant
Substitui-se `resolveUserFeatureFlags` por um resolvedor **plano** que recebe um `tenantId?` opcional:

| Perfil | `tenantId` | Resultado |
| --- | --- | --- |
| customer-* / admin | (ignorado) | `featureFlags` do próprio tenant (`toEffectiveFeatureFlags(user.featureFlags)`) |
| mjv-* | presente | flags do assignment via `findByUserAndCustomer(user.id, tenantId)`; **se não houver assignment → `{}`** (sem permissão / contexto inválido) |
| mjv-* | ausente | `{}` (sem cliente selecionado) |
| outros | — | `{}` |

`{}` (sem `featureFlags`) é o estado "sem contexto": o front aplica default-on e a regra de produto
(mjv sem tenant → `workspaces` negada) no `useCanUseFeature`.

### 3. Entrega do tenant selecionado: header `x-customer-id` (convenção existente)
O front envia o cliente **selecionado** em `x-customer-id` — **a mesma convenção já usada no
produto** (`entrevistas-api.ts` envia o `currentTenantId` nesse header; o personas valida contra
`mjv_customer_assignments`). É distinto de `x-tenant-id` (derivado/sobrescrito pelo gateway a partir
do claim `tenant_id`), que colidiria com o cliente selecionado pelo mjv (≠ tenant home).

> **Validado (estática):** `/auth/*` É proxied pelo gateway para a api-auth; o `authPlugin` ignora
> `/auth` (sem JWT); o `tenantContextPlugin` deleta apenas headers forjados conhecidos
> (`x-app-role(s)`, `x-tenant-id`, `x-internal-token`, `x-user-*`) — **não** toca `x-customer-id`,
> que segue intacto ao upstream. O encaminhamento de `x-customer-id` já é coberto por teste do
> gateway (`tenant-context.spec.ts`: "encaminha x-customer-id do cliente para o upstream").

### 4. mjv troca de cliente → força `/auth/refresh` (decisão do usuário)
Ao `setCurrentTenant(id)`, o front chama `/auth/refresh` com `x-customer-id: id`, recebendo as
flags planas daquele cliente. `setCurrentTenant(null)` (sair p/ cross-tenant) → refresh sem o header
→ `featureFlags` vazio.

**Tradeoff aceito (documentado):** isso **rotaciona o refresh token (`aira_rt`) e re-emite o access
token a cada troca de cliente**. Efeitos: cookie reescrito; `accessToken` muda → hooks dependentes
refazem fetch. **Mitigação:** guarda de refresh em voo (ref) com *latest-wins* (ignora respostas
obsoletas / evita rotações concorrentes que disparariam detecção de reuso).

> Alternativa mais limpa (endpoint GET dedicado por tenant, sem rotacionar token) foi **descartada
> pelo usuário** para não criar rota nova. Registrado caso se queira revisitar.

## Fluxo (mjv troca de cliente)

```mermaid
sequenceDiagram
  participant U as Usuário (mjv)
  participant TS as TenantSwitcher
  participant TP as TenantProvider
  participant AP as AuthProvider
  participant AUTH as api-auth /auth/refresh
  participant APP as api-app (by-email)

  U->>TS: seleciona cliente X
  TS->>TP: setCurrentTenant("X")
  TP->>AP: refreshForTenant("X")
  AP->>AUTH: POST /auth/refresh (cookie aira_rt + x-customer-id: X)
  AUTH->>APP: GET /internal/users/by-email?email=&tenantId=X
  APP->>APP: findByUserAndCustomer(user, X) → flags planas
  APP-->>AUTH: AppUser { featureFlags: {...} }
  AUTH-->>AP: { access_token, user: { featureFlags } } + rotaciona aira_rt
  AP->>AP: setTokensInternal → user.features = featureFlags
  AP-->>U: gates reavaliadas (useCanUseFeature)
```

## Componentes afetados

### Backend — api-app
- `application/use-cases/resolve-user-feature-flags.ts`: resolvedor plano `(user, assignmentRepo, tenantId?) → { featureFlags?: Record<string,boolean> }`. Usa `findByUserAndCustomer`.
- `application/use-cases/find-user-by-email.use-case.ts`: `execute(email, tenantId?)` repassa `tenantId`.
- `application/use-cases/verify-credentials.use-case.ts`: `AppUser` com só `featureFlags`; `execute(email, password, tenantId?)`.
- `presentation/users/users.controller.ts`: `GET /internal/users/by-email` aceita `?tenantId=`; `verify-credentials` aceita `tenantId` no body.

### Backend — api-auth
- `domain/ports/app-provision.port.ts`: `AppUser.featureFlags` único; `findByEmail(email, tenantId?)`; `verifyCredentials(email, password, tenantId?)`.
- `infrastructure/app/app-provision.client.ts`: `toAppUser` só `featureFlags`; `findByEmail`/`verifyCredentials` repassam `tenantId` (query/body).
- `application/auth/refresh-token.usecase.ts`: `execute({ familyId, secret, tenantId? })` → `findByEmail(email, tenantId)`.
- `application/auth/login-local.usecase.ts` / `login-google.usecase.ts`: aceitam `tenantId?` e repassam.
- `presentation/auth/auth.controller.ts`: lê `x-customer-id`; remove `toUserResponse`/`AuthUserResponse`; emite `user: result.user`.

### Frontend — web
- `providers/AuthProvider.tsx`:
  - `UserDto.featureFlags?` (remove snake_case + by_customer); `User.features` (remove `featuresByCustomer`).
  - `buildUser` → `features: dto.featureFlags ?? {}`.
  - `setTokensInternal`/`login`/boot → mapear `featureFlags`; enviar `x-customer-id` (lendo `sessionStorage['currentTenantId']`).
  - novo método exposto `refreshForTenant(tenantId: string | null)` (POST /auth/refresh com header; guarda *latest-wins*).
  - `useCanUseFeature`: `if (isMjv && !currentTenantId) return key==='workspaces' ? false : DEFAULT_ON.includes(key); return user.features?.[key] ?? DEFAULT_ON.includes(key);`
- `providers/TenantProvider.tsx`: `setCurrentTenant` chama `refreshForTenant(id)` do `useAuth`.

## Decisões e tradeoffs (revisão antes do Execute)

1. **Token rotation por troca de cliente** — aceito pelo usuário; mitigado por guarda de concorrência.
2. **Header `x-customer-id`** (convenção já existente; distinto de `x-tenant-id`) — encaminhado intacto pelo gateway, validado por assignment no upstream.
3. **mjv sem tenant ⇒ `featureFlags` vazio** — a regra de produto (`workspaces` negada) fica no front.
4. **Autorização** — flags de um cliente só são resolvidas se o mjv tiver assignment (`findByUserAndCustomer`); sem assignment → vazio (não vaza flags de cliente alheio).

## Fora de escopo
- UI de **gerenciamento** de flags (settings/admin: `FeatureToggleMatrix`, `gerenciar-feature-flags`) — superfície própria.
- Flags como claim no JWT (mantém-se fora do token).
- Atualização *push*/tempo real de flags alteradas por outro admin durante a sessão (continua refletindo no próximo refresh/troca).

# Tasks — Feature flags da autenticação: atributo único, plano e efetivo

> **Status: ✅ Implementado** (branch `feature/feature-flags-auth-camelcase`). Gates verdes para
> api-app (resolvedor 6/6), api-auth (73/73) e web (providers 14/14 + typecheck). Falhas
> remanescentes nas suítes são pré-existentes e sem relação (vectors/upload/document; internal-members/quali).
> **Validação do gateway concluída:** `/auth/*` é proxied; `authPlugin` ignora `/auth`; `tenant-context`
> não remove `x-customer-id` (convenção já existente, encaminhada intacta e coberta por teste do gateway).

Fluxo de dependência: o contrato/resolução do backend (T1→T4) vem primeiro; o front (T5→T7)
consome. Testes acompanham cada camada. `[P]` = pode ir em paralelo após a dependência.

---

## T1 — api-app: resolvedor plano efetivo por tenant

- **What**: Trocar `resolveUserFeatureFlags` por um resolvedor que retorna **só** `{ featureFlags?: Record<string,boolean> }`, aceitando `tenantId?`.
- **Where**: `apps/api-app/src/application/use-cases/resolve-user-feature-flags.ts`
- **Reuses**: `toEffectiveFeatureFlags`, `MjvAssignmentRepository.findByUserAndCustomer`.
- **How**: customer-*/admin → `{ featureFlags: toEffectiveFeatureFlags(user.featureFlags) }`; mjv-* + `tenantId` → `findByUserAndCustomer(user.id, tenantId)`; achou → `{ featureFlags: toEffectiveFeatureFlags(a.featureFlags) }`, não achou/sem tenantId → `{}`; outros → `{}`. Remover montagem de `featureFlagsByCustomer`.
- **Done when**: assinatura `(user, assignmentRepo, tenantId?)`; nunca retorna `featureFlagsByCustomer`.
- **Tests**: T1b
- **Gate**: `pnpm --filter @aira/api-app test` (unit do resolvedor) verde; build/tsc ok.
- **Traces**: FFAUTH-03, FFAUTH-04

## T1b — api-app: testes do resolvedor [P após T1]
- **Where**: `apps/api-app/src/application/use-cases/resolve-user-feature-flags.spec.ts`
- **How**: casos — customer plano; mjv+tenant com assignment; mjv+tenant **sem** assignment ⇒ `{}`; mjv sem tenant ⇒ `{}`; perfil fora ⇒ `{}`.
- **Gate**: suíte verde. **Traces**: FFAUTH-03, FFAUTH-04

---

## T2 — api-app: plumbar `tenantId` em by-email / verify-credentials

- **What**: Propagar `tenantId?` até o resolvedor; `AppUser` interno só com `featureFlags`.
- **Where**: `find-user-by-email.use-case.ts`, `verify-credentials.use-case.ts`, `presentation/users/users.controller.ts`
- **How**: `FindUserByEmailUseCase.execute(email, tenantId?)`; `GET /internal/users/by-email?email=&tenantId=`; `VerifyCredentialsUseCase.execute(email, password, tenantId?)` + `tenantId` no body de `verify-credentials`; remover `featureFlagsByCustomer` da interface `AppUser`.
- **Depends on**: T1
- **Done when**: endpoints internos aceitam e repassam `tenantId`; `AppUser` interno sem campo legado.
- **Tests**: T2b
- **Gate**: `pnpm --filter @aira/api-app test` verde; build/tsc ok.
- **Traces**: FFAUTH-04, FFAUTH-05

## T2b — api-app: testes dos use-cases/controller [P após T2]
- **Where**: specs de `find-user-by-email`, `verify-credentials`, `users.controller`
- **How**: garantir repasse de `tenantId` e contrato `featureFlags` plano. **Gate**: verde. **Traces**: FFAUTH-04

---

## T3 — api-auth: port + client repassam `tenantId`; contrato plano

- **What**: `AppUser` (port) só `featureFlags`; `findByEmail`/`verifyCredentials` aceitam `tenantId?` e repassam à api-app.
- **Where**: `domain/ports/app-provision.port.ts`, `infrastructure/app/app-provision.client.ts`
- **How**: remover `featureFlagsByCustomer` da interface e do `toAppUser`; `findByEmail(email, tenantId?)` → query `?tenantId=`; `verifyCredentials(email, password, tenantId?)` → body.
- **Depends on**: T2
- **Done when**: client encaminha `tenantId`; tipos sem campo legado.
- **Tests**: T3b
- **Gate**: `pnpm --filter @aira/api-auth test` verde; build/tsc ok.
- **Traces**: FFAUTH-01, FFAUTH-05

## T3b — api-auth: testes do client [P após T3]
- **Where**: `apps/api-auth/src/infrastructure/app/app-provision.client.spec.ts`
- **How**: assert de que `tenantId` vira query/body; `toAppUser` mapeia só `featureFlags`. **Gate**: verde. **Traces**: FFAUTH-05

---

## T4 — api-auth: use-cases de auth + controller (header + contrato único)

- **What**: Ler `x-customer-id` e propagar; emitir `user` com `featureFlags` único; remover duplicação snake_case.
- **Where**: `application/auth/refresh-token.usecase.ts`, `login-local.usecase.ts`, `login-google.usecase.ts`, `presentation/auth/auth.controller.ts`
- **How**:
  - `RefreshTokenUseCase.execute({familyId, secret, tenantId?})` → `findByEmail(email, tenantId)`.
  - `login-local`/`login-google` aceitam `tenantId?` e repassam ao client.
  - Controller: ler header `x-customer-id` em `login`/`google`/`refresh`; remover `toUserResponse`/`AuthUserResponse`; retornar `user: result.user`.
  - ✅ Confirmado: `/auth/*` é proxied; `tenant-context` não remove `x-customer-id` (convenção existente, encaminhada intacta).
- **Depends on**: T3
- **Done when**: respostas só com `featureFlags`; tenant selecionado resolvido via header.
- **Tests**: T4b
- **Gate**: `pnpm --filter @aira/api-auth test` verde; build/tsc ok.
- **Traces**: FFAUTH-01, FFAUTH-02, FFAUTH-05

## T4b — api-auth: testes controller + refresh usecase [P após T4]
- **Where**: `auth.controller.spec.ts`, `refresh-token.usecase.spec.ts`
- **How**: corpo só com `featureFlags` (camelCase); **assert explícito** de ausência de `feature_flags`/`feature_flags_by_customer`/`featureFlagsByCustomer`; header `x-customer-id` propagado. **Gate**: verde. **Traces**: FFAUTH-01, FFAUTH-02

---

## T5 — web: AuthProvider para contrato plano + `refreshForTenant`

- **What**: Consumir `featureFlags` plano; expor método de re-resolução por tenant.
- **Where**: `apps/web/src/providers/AuthProvider.tsx`
- **How**:
  - `UserDto.featureFlags?: Record<string,boolean>` (remove snake_case + by_customer); `User.features` (remove `featuresByCustomer`).
  - `buildUser` → `features: dto.featureFlags ?? {}`.
  - `setTokensInternal`/`login`/boot → mapear `featureFlags`; enviar header `x-customer-id` lendo `sessionStorage['currentTenantId']`.
  - novo `refreshForTenant(tenantId: string | null)` exposto no contexto: POST `/auth/refresh` com `x-customer-id`; guarda de in-flight **latest-wins** (ignora resposta obsoleta).
  - `useCanUseFeature`: `if (isMjv && !currentTenantId) return key==='workspaces' ? false : DEFAULT_ON.includes(key); return user.features?.[key] ?? DEFAULT_ON.includes(key);`
- **Depends on**: T4 (contrato)
- **Done when**: nenhuma referência a `feature_flags*`/`featuresByCustomer` no AuthProvider; `refreshForTenant` disponível.
- **Tests**: T7
- **Gate**: `pnpm --filter web test` (AuthProvider) verde; build/tsc ok.
- **Traces**: FFAUTH-01, FFAUTH-06, FFAUTH-07

## T6 — web: TenantProvider dispara re-resolução na troca

- **What**: `setCurrentTenant` chama `refreshForTenant(id)`.
- **Where**: `apps/web/src/providers/TenantProvider.tsx`
- **How**: obter `refreshForTenant` via `useAuth()`; chamar em `setCurrentTenant` (id e `null`). Cuidar de não disparar em loop com o `useEffect` de stale-guard.
- **Depends on**: T5
- **Done when**: trocar de cliente recarrega as flags do cliente; sair p/ cross-tenant zera.
- **Tests**: T7
- **Gate**: `pnpm --filter web test` verde; build/tsc ok.
- **Traces**: FFAUTH-06

## T7 — web: testes do AuthProvider + useCanUseFeature [P após T6]
- **Where**: `AuthProvider.refresh.test.tsx`, `useCanUseFeature.test.tsx` (+ novo teste de troca de tenant se necessário)
- **How**: mocks com `featureFlags` plano; gate `workspaces` negada p/ mjv sem tenant; troca de cliente → `refreshForTenant` chamado com header e gates atualizadas; preservação de flags no refresh sem `user`; latest-wins.
- **Gate**: suítes verdes. **Traces**: FFAUTH-06, FFAUTH-07

---

## Verificação final
- [ ] `grep -rn "feature_flags\|feature_flags_by_customer\|featureFlagsByCustomer" apps/api-auth/src apps/api-app/src apps/web/src/providers` → vazio (fora a UI de gerenciamento).
- [ ] mjv alterna entre dois clientes e `useCanUseFeature` reflete cada um.
- [ ] Item do gateway (header `x-customer-id`) confirmado.
- [ ] Commits atômicos por camada (api-app / api-auth / web).

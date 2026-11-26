# Tasks — Feature flag de workspace por perfil na auth/refresh + gate do sidebar

Referência: `spec.md`, `design.md`. Fonte: customer-* → `users.feature_flags`;
mjv-* → `mjv_customer_assignments.feature_flags` (por cliente). Tudo na auth/refresh.

## Fase 1 — api-app

### T1 — Helper puro `toEffectiveFeatureFlags` ✅ Complete (4/4 testes)
- **What:** `FeatureFlag[] | null` → `Record<string,boolean>`; `workspaces` default-on;
  itens explícitos vencem (design §1.2). `DEFAULT_ON` centralizado.
- **Where:** `apps/api-app/src/domain/shared/feature-flags.ts` (novo).
- **Done when:** null → `{workspaces:true}`; `{workspaces,false}` → false; extras preservadas.
- **Tests:** unit do helper.
- **Gate:** `pnpm --filter @aira/api-app test`.

### T2 — Repo `findAllByMjvUser` [P com T1] ✅ Complete (7/7 testes)
- **What:** `MjvAssignmentRepository.findAllByMjvUser(mjvUserId): Promise<MjvAssignment[]>`
  + impl Prisma (`where: { mjvUserId }`).
- **Where:** `apps/api-app/src/domain/mjv-assignment/mjv-assignment.repository.ts`,
  `apps/api-app/src/infrastructure/persistence/prisma-mjv-assignment.repository.ts`.
- **Done when:** retorna todos os assignments do usuário (com featureFlags); `[]` se nenhum.
- **Tests:** spec do repo (já existe `__tests__/prisma-mjv-assignment.repository.spec.ts`).
- **Gate:** `pnpm --filter @aira/api-app test`.

### T3 — Resolução por perfil + AppUser interno (depende de T1, T2) ✅ Complete (9/9 testes novos; deviation: endpoint `provision` retorna UserRecord, não enriquecido)
- **What:** `AppUser` ganha `featureFlags?` (customer) e `featureFlagsByCustomer?`
  (mjv). Use-case `ResolveUserFeatureFlags` aplicado nos endpoints internos
  `/internal/users/by-email`, `/provision`, `/verify-credentials`:
  customer-*/admin → helper sobre `users.feature_flags`; mjv-* → mapa por
  `customerId` via `findAllByMjvUser`. Garantir leitura de `feature_flags`.
- **Where:** `apps/api-app/src/application/use-cases/verify-credentials.use-case.ts`
  + handlers/controllers internos + novo use-case de resolução.
- **Done when:** os 3 endpoints retornam a estrutura correta por perfil.
- **Tests:** unit/integração: customer → featureFlags; mjv → featureFlagsByCustomer.
- **Gate:** `pnpm --filter @aira/api-app test`.

## Fase 2 — api-auth

### T4 — Port/client carrega flags (depende de T3) ✅ Complete
- **What:** `AppUser` (`app-provision.port.ts`) + parsing (`app-provision.client.ts`)
  carregam `featureFlags?` e `featureFlagsByCustomer?`.
- **Where:** `apps/api-auth/src/domain/ports/app-provision.port.ts`,
  `apps/api-auth/src/infrastructure/app/app-provision.client.ts`.
- **Tests:** unit do client (mock com ambas as estruturas).
- **Gate:** `pnpm --filter @aira/api-auth test`.

### T5 — Login + Refresh expõem flags no corpo (depende de T4) ✅ Complete (api-auth 69/69; deviation: refresh agora retorna `user` completo)
- **What:** login (Google/local) e refresh incluem `user.feature_flags` e
  `user.feature_flags_by_customer`. `RefreshTokenResult` passa a devolver `user`
  (ou as flags) — o user já é rebuscado em `refresh-token.usecase.ts:52`.
- **Where:** `apps/api-auth/src/presentation/auth/auth.controller.ts`,
  `login-google.usecase.ts`, `login-local.usecase.ts`, `refresh-token.usecase.ts`.
- **Done when:** login e refresh retornam as flags conforme perfil; JWT inalterado.
- **Tests:** unit/integração de login e refresh (customer e mjv).
- **Gate:** `pnpm --filter @aira/api-auth test`.

## Fase 3 — web

### T6 — AuthProvider consome flags (depende de T5) ✅ Complete (web providers 23/23, typecheck 0; +fix Record<FeatureKey> em MemberAuditPanel)
- **What:** `UserDto` (+`feature_flags?`, +`feature_flags_by_customer?`); `User`
  (+`features`, +`featuresByCustomer`); mapper login/refresh; `FeatureKey` +
  `'workspaces'`; `useCanUseFeature` resolve por perfil + `currentTenantId`
  (design §3.1). Consome `useTenant()`.
- **Where:** `apps/web/src/providers/AuthProvider.tsx`.
- **Done when:** customer e mjv (com/sem cliente) resolvem conforme R5; sem regressão.
- **Tests:** unit do `useCanUseFeature` (customer on/off; mjv com cliente on/off; mjv sem cliente).
- **Gate:** `pnpm --filter @aira/web test` + `typecheck`.

### T7 — Gate do card "Espaços" no sidebar (depende de T6) ✅ Complete (4/4; gate por flag independente do perfil)
- **What:** `AppSidebarMVP` usa `useCanUseFeature('workspaces')`: não-MJV só com flag;
  MJV mostra Clientes + Espaços quando resolve true (só com cliente selecionado).
  Extrair `WorkspaceCard` local (design §3.2).
- **Where:** `apps/web/src/components/shared/AppSidebarMVP.tsx`.
- **Done when:** R6 nos cenários: customer on/off; mjv c/ cliente on/off; mjv s/ cliente.
- **Tests:** vitest dos cenários.
- **Gate:** `pnpm --filter @aira/web test` + `typecheck`.

## Ordem de execução

(T1 ∥ T2) → T3 → T4 → T5 → T6 → T7. Commits atômicos por fase; gate verde antes de avançar.

## Rastreabilidade

| Req | Tasks |
|-----|-------|
| R1  | T1 |
| R2  | T1 |
| R3  | T2, T3 |
| R4  | T4, T5 |
| R5  | T6 |
| R6  | T7 |
| R7  | T6 |

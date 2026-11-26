# Design — Feature flag de workspace por perfil (users / mjv-assignment) na auth

Referência: `spec.md`. Escopo Large, 3 camadas.
Fonte: customer-* → `users.feature_flags`; mjv-* → `mjv_customer_assignments.feature_flags`.

## Visão geral do fluxo

```
login / refresh (api-auth)
  └─ AppProvisionClient.findByEmail/verifyCredentials/provisionUser
        → api-app /internal/users/*  ──┐
                                        │ resolve por appRole:
                                        │  customer-* → users.feature_flags
                                        │  mjv-*      → todos MjvAssignment do user
        ◀───────────────────────────────┘ AppUser {
              ...,
              featureFlags?: Record<string,boolean>,                 // customer-*
              featureFlagsByCustomer?: Record<customerId, Record<string,boolean>> // mjv-*
            }
  └─ resposta de login/refresh: user.{ feature_flags, feature_flags_by_customer }

frontend (AuthProvider)
  └─ User.features / User.featuresByCustomer
  └─ useCanUseFeature('workspaces'):
        customer-* → features['workspaces'] ?? true
        mjv-*      → currentTenantId ? (featuresByCustomer[ct]?.['workspaces'] ?? true) : false
  └─ AppSidebarMVP: card "Espaços" sse useCanUseFeature('workspaces')
```

## Camada 1 — api-app

### 1.1 Flag canônica
- `workspaces` (visibilidade do módulo). Distinta de `create_workspace` (ação).

### 1.2 Helper puro (novo)
`apps/api-app/src/domain/shared/feature-flags.ts`:
```ts
const DEFAULT_ON = ['workspaces'] as const;
export function toEffectiveFeatureFlags(flags: FeatureFlag[] | null): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const k of DEFAULT_ON) map[k] = true;
  for (const f of flags ?? []) map[f.name] = f.enable;
  return map;
}
```
Testes: null → `{workspaces:true}`; `{workspaces,false}` → false; flags extras preservadas.

### 1.3 Repo: `findAllByMjvUser` (novo)
- `MjvAssignmentRepository` ganha `findAllByMjvUser(mjvUserId): Promise<MjvAssignment[]>`.
- Impl Prisma: `where: { mjvUserId }`, mapeia `featureFlags`.
- Testes: usuário com N assignments → N itens; sem assignment → `[]`.

### 1.4 Resolução por perfil + AppUser
- `AppUser` (`verify-credentials.use-case.ts`) ganha:
  - `featureFlags?: Record<string,boolean>` (customer-*).
  - `featureFlagsByCustomer?: Record<string, Record<string,boolean>>` (mjv-*).
- Ao montar o AppUser nos handlers internos (`/internal/users/by-email`,
  `/provision`, `/verify-credentials`):
  - Se `appRole` começa com `customer-` (ou `admin`) → `featureFlags =
    toEffectiveFeatureFlags(user.featureFlags)`.
  - Se `appRole` começa com `mjv-` → buscar `findAllByMjvUser(user.id)` e montar
    `featureFlagsByCustomer[a.customerId] = toEffectiveFeatureFlags(a.featureFlags)`
    para cada assignment.
- Garantir que a leitura do `User` traga a coluna `feature_flags`.

> Centralizar a resolução num use-case `ResolveUserFeatureFlags` (recebe AppUser-like
> + appRole) para reuso entre os 3 endpoints internos.

## Camada 2 — api-auth

- `AppUser` (`app-provision.port.ts`) e parsing (`app-provision.client.ts`) ganham
  `featureFlags?` e `featureFlagsByCustomer?` (desserializados da resposta interna).
- `login-google.usecase.ts` / `login-local.usecase.ts`: `user` já é o AppUser →
  carrega as flags sem trabalho extra.
- `refresh-token.usecase.ts`: já chama `findByEmail` (`:52`) → o `user` resolvido tem
  as flags. Incluir no `RefreshTokenResult` (passa a devolver `user` ou ao menos
  `featureFlags`/`featureFlagsByCustomer`).
- `auth.controller.ts`: respostas de **login** e **refresh** incluem, dentro de
  `user`, `feature_flags` (customer) e `feature_flags_by_customer` (mjv).
- **JWT inalterado.**

Testes: login/refresh de customer → `user.feature_flags`; de mjv →
`user.feature_flags_by_customer` com os assignments.

## Camada 3 — web

### 3.1 AuthProvider
- `UserDto`: `feature_flags?: Record<string,boolean>`,
  `feature_flags_by_customer?: Record<string, Record<string,boolean>>`.
- `User`: `features: Record<string,boolean>`,
  `featuresByCustomer: Record<string, Record<string,boolean>>`.
- Mapper (login/refresh): preenche ambos (`?? {}`).
- `FeatureKey` union: + `'workspaces'`.
- `useCanUseFeature(key)` passa a depender de perfil + tenant:
  ```ts
  const { user } = useAuth();
  const isMjv = user?.appRole.startsWith('mjv-');
  const { currentTenantId } = useTenant();
  if (!user) return false;
  const DEFAULT_ON = ['workspaces','generate_personas','run_quali','create_workspace'];
  if (isMjv) {
    if (!currentTenantId) return key === 'workspaces' ? false : DEFAULT_ON.includes(key);
    const m = user.featuresByCustomer?.[currentTenantId];
    return m?.[key] ?? DEFAULT_ON.includes(key);
  }
  return user.features?.[key] ?? DEFAULT_ON.includes(key);
  ```
  > `useCanUseFeature` passa a consumir `useTenant()` — garantir que o
  > `TenantProvider` é ancestral de todos os callers (é: envolve o app em `App.tsx`).
  > Demais flags (`generate_personas`, etc.) seguem default-on (R7).

### 3.2 AppSidebarMVP — gate do card "Espaços"
- `const canSeeWorkspaces = useCanUseFeature('workspaces')`.
- MJV: mantém `ClientesCard` (+ Dashboard/Novo cliente do admin) e **adiciona** o card
  "Espaços" quando `canSeeWorkspaces` (mjv só resolve true com cliente selecionado).
- Não-MJV: card "Espaços" **somente** quando `canSeeWorkspaces`.
- Lógica interna do card (collapsed/selectedWorkspace/"Nenhum selecionado") inalterada.
  Extrair `WorkspaceCard` local reduz duplicação.

Testes (vitest): customer flag on/off; mjv com cliente flag on → Clientes+Espaços;
mjv com cliente flag off → só Clientes; mjv **sem** cliente → só Clientes.

## Riscos / observações

- **Payload mjv:** `feature_flags_by_customer` cresce com nº de assignments (esparso;
  default-on cobre o resto). Monitorar mjv-admin com muitos assignments.
- **Refresh:** flags reavaliadas a cada refresh (já rebusca o user). Fresco o
  suficiente sem endpoint dedicado.
- **mjv troca de cliente:** resolvido 100% no front (mapa local), sem nova request.

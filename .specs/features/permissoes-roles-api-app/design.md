# Permissões por role no `api-app` (RBAC end-to-end) Design

**Spec**: `.specs/features/permissoes-roles-api-app/spec.md`
**Status**: Draft

---

## Architecture Overview

A mudança central é **mover a fronteira de confiança**: hoje o `api-app` revalida o JWT (jose/JWKS) em cada request; no alvo, o `api-gateway` é o único ponto de autenticação e o `api-app` passa a **confiar no contexto propagado por header** (`x-app-roles`, `x-tenant-id`) e a autorizar **só por role**.

### Fluxo atual (antes)

```mermaid
graph LR
    C[Cliente] -->|Bearer JWT| GW[api-gateway<br/>valida JWT]
    GW -->|/app/* + x-app-roles + x-tenant-id| APP[api-app]
    APP -->|JwtAuthGuard: jwtVerify JWKS<br/>req.user.roles| RG[AdminRoleGuard]
    RG --> H[Handler]
```

> Hoje o `api-app` **ignora** `x-app-roles` e re-deriva roles do JWT que ele mesmo revalida. Rotas de domínio (`/workspaces`, `/uploads`, `/documents`) são `@Public` → sem guard.

### Fluxo alvo (depois)

```mermaid
graph LR
    C[Cliente] -->|Bearer JWT| GW[api-gateway<br/>valida JWT - único ponto]
    GW -->|deleta headers forjados<br/>injeta x-app-roles + x-tenant-id| APP
    GW -. bloqueia /app/internal/* .-> X[404]
    subgraph APP[api-app - NÃO valida JWT]
      GC[GatewayContextGuard - global<br/>exige x-tenant-id<br/>req.user.roles = split x-app-roles] --> RG2[RolesGuard + @Roles]
      RG2 --> H2[Handler]
    end
```

**Invariante de segurança (CRÍTICA):** com o JWT fora do `api-app`, **quem alcançar o `api-app` direto com um `x-app-roles` forjado obtém acesso total**. O modelo só é seguro porque (1) o gateway **deleta** `x-app-roles`/`x-tenant-id`/`x-app-role`/`x-internal-token` vindos do cliente e re-deriva do JWT validado (`tenant-context.ts`), e (2) o `api-app` é alcançável **apenas** pela rede interna (ClusterIP/Service interno), nunca exposto publicamente. Esta invariante é pré-condição do deploy — ver "Tech Decisions" e o item de CONCERNS.

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --------- | -------- | ---------- |
| `AdminRoleGuard` (lógica de OR-match de roles) | `apps/api-app/src/presentation/admin/guards/admin-role.guard.ts` | **Renomear → `RolesGuard`** e mover p/ `common/guards/`; lógica intacta (lê `req.user.roles`, default `mjv-admin`) |
| `Roles`/`ROLES_KEY` decorator | mesmo arquivo | Move junto; reaproveitado em todos os controllers (admin + domínio) |
| `parseAllowlist(csv)` (split/trim/filter) | `presentation/admin/guards/claims.helpers.ts` | Reusar para o parse de `x-app-roles` (CSV → string[]), renomeando p/ uso genérico (`parseCsv`) ou novo `parseRolesHeader` que delega |
| `Public`/`IS_PUBLIC_KEY` decorator | `common/public.decorator.ts` | Mantido — `GatewayContextGuard` consulta a mesma chave (health + internos opt-out) |
| `requireTenantId` (já lança em ausência) | `uploads.controller.ts` | Padrão a generalizar: o guard global passa a centralizar a exigência de `x-tenant-id` |
| `deriveAuthHeaders` (gateway) | `apps/api-gateway/src/plugins/auth.helpers.ts` | **Nenhuma mudança de lógica**; apenas **atualizar o comentário** que diz que `x-app-roles` "não é fonte de autorização" — agora é |
| `httpProxy /app` + hook pattern | `apps/api-gateway/src/app.ts`, `plugins/tenant-context.ts` | Adicionar `onRequest` hook que bloqueia `/app/internal/*` (padrão de hook já usado) |

### Integration Points

| System | Integration Method |
| ------ | ------------------ |
| `api-gateway` → `api-app` | Headers `x-app-roles` (CSV) + `x-tenant-id` já propagados; viram a **única** fonte de contexto |
| Keycloak | Continua só no gateway (validação JWT/JWKS). `api-app` **deixa de** consumir `KEYCLOAK_*` no caminho de request |

---

## Components

### 1. `GatewayContextGuard` (novo — substitui `JwtAuthGuard` como `APP_GUARD`)

- **Purpose**: Estabelecer o contexto de autorização a partir dos headers do gateway, sem revalidar JWT.
- **Location**: `apps/api-app/src/common/guards/gateway-context.guard.ts`
- **Interfaces**:
  - `canActivate(ctx): boolean` — se rota `@Public` → `true` (sem checagens). Caso contrário: exige `x-tenant-id` (senão `401`), popula `req.user = { roles, tenantId }` com `roles = parseRolesHeader(x-app-roles)`.
- **Dependencies**: `Reflector` (lê `IS_PUBLIC_KEY`), `parseRolesHeader` (CSV).
- **Reuses**: `IS_PUBLIC_KEY` (public.decorator), `parseAllowlist`→`parseCsv` (claims.helpers).
- **Remove**: toda dependência de `jose`/JWKS/`jwtVerify` do caminho de request; o `jwt-auth.guard.ts` é deletado.

### 2. `RolesGuard` (renome de `AdminRoleGuard`)

- **Purpose**: OR-match de `req.user.roles` contra `@Roles(...)` (ou default `mjv-admin`).
- **Location**: `apps/api-app/src/common/guards/roles.guard.ts` (movido de `presentation/admin/guards/`).
- **Interfaces**: inalteradas — `canActivate(ctx): boolean`; `Roles(...roles)`; `ROLES_KEY`; `DEFAULT_REQUIRED_ROLES`.
- **Dependencies**: `Reflector`.
- **Reuses**: lógica atual 1:1 (sem mudança comportamental). Apenas renome + relocação + atualização dos imports nos 5 controllers admin que já a usam.

### 3. Gateway: bloqueio de `/app/internal/*`

- **Purpose**: impedir que `/internal/*` do `api-app` seja alcançável pela superfície externa do gateway.
- **Location**: `apps/api-gateway/src/plugins/block-internal.ts` (novo `fp` plugin) registrado em `app.ts` **antes** do `httpProxy` de `/app`.
- **Interfaces**: `onRequest` hook → se `request.url === '/app/internal' || startsWith('/app/internal/')` então `reply.code(404).send({ code: 'NOT_FOUND', message: 'recurso não encontrado' })`.
- **Dependencies**: `fastify-plugin`.
- **Reuses**: mesmo padrão de hook de `tenant-context.ts`/`correlation-id.ts`. Retornar **404** (não 403) para não revelar a existência da rota interna.

### 4. Controllers de domínio: remover `@Public`, aplicar `RolesGuard` + `@Roles`

- **Location**: `presentation/uploads/uploads.controller.ts`, `presentation/workspaces/{workspaces,workspace-members,workspace-documents}.controller.ts`
- **Mudanças**:
  - Remover `@Public()` da classe.
  - Adicionar `@UseGuards(RolesGuard)` + `@Roles(...)` por controller conforme a matriz:
    - `uploads` → `@Roles('mjv-admin','mjv-member','customer-admin','customer-member')`
    - `workspaces` → 4 roles
    - `workspace-documents` → 4 roles
    - `workspace-members` → `@Roles('mjv-admin','mjv-member')`
  - Remover `resolveTenantId()` + import `DEFAULT_DEV_TENANT_ID`; ler `x-tenant-id` direto (guard garante presença). `uploads` já usa `requireTenantId` — manter ou delegar ao guard.

### 5. Controllers admin: ajustar `@Roles` às divergências da matriz

- **Location**: `customers.controller.ts`, `plans.controller.ts`, `mjv-assignments.controller.ts`, `customer-members.controller.ts`
- **Mudanças pontuais** (demais permanecem):
  - `customers`: `GET /admin/customers` → `@Roles('mjv-admin','mjv-member')`; mutações permanecem default `mjv-admin`.
  - `plans`: `GET /admin/plans` → remover `mjv-member` (volta a default `mjv-admin`).
  - `mjv-assignments`: `GET /admin/mjv-members` → remover `mjv-member` (→ `mjv-admin`).
  - `customer-members`: classe `@Roles('mjv-admin','mjv-member','customer-admin')`; `disable`/`enable` deixam de ter override `@Roles('mjv-admin')` (passam a herdar os 3). `callerRole` (regra anti-escalonamento) **preservado**.

### 6. `app.module.ts` / cleanup de env

- Trocar `{ provide: APP_GUARD, useClass: JwtAuthGuard }` → `GatewayContextGuard`.
- `config/env.ts`: `KEYCLOAK_URL`/`KEYCLOAK_PUBLIC_URL`/`KEYCLOAK_REALM`/`KEYCLOAK_AZP_ALLOWLIST`/`KEYCLOAK_CLIENT_ID` ficam **sem uso** no caminho de request → remover do schema do `api-app` (ou marcar deprecated). Atualizar `.env.example` do api-app.
- `config/constants.ts`: remover `DEFAULT_DEV_TENANT_ID` (api-app).

---

## Data Models

### `AuthenticatedUser` (contexto da request no api-app)

```typescript
// antes (JwtAuthGuard): { sub, roles } — `sub` derivado do JWT
// depois (GatewayContextGuard): sem `sub` (não é usado em lugar nenhum do api-app)
interface AuthenticatedUser {
  roles: string[]   // de x-app-roles (CSV split/trim/dedupe); [] se header ausente
  tenantId: string  // de x-tenant-id (obrigatório em rota não-@Public)
}
```

**Relationships**: `req.user.roles` é consumido por `RolesGuard` e por `primaryAdminRole(...)` em `customer-members.controller`. `tenantId` é lido pelos controllers de workspace/upload (hoje via `@Headers('x-tenant-id')`).

> Confirmado por grep: `req.user.sub` não é usado no `api-app` — só `req.user.roles`. Remover `sub` é seguro.

---

## Error Handling Strategy

| Cenário | Tratamento | Resposta |
| ------- | ---------- | -------- |
| Rota não-`@Public` sem `x-tenant-id` | `GatewayContextGuard` lança `UnauthorizedException` | **401** `{ code, message: 'contexto de tenant ausente' }` |
| `x-app-roles` ausente/vazio em rota protegida | roles = `[]` → `RolesGuard` nega | **403** `Acesso negado: perfil insuficiente` |
| Role presente mas não autorizada para a rota | `RolesGuard` (`ForbiddenException`) | **403** |
| `/app/internal/*` via gateway (externo) | hook `block-internal` | **404** `{ code: 'NOT_FOUND' }` |
| Rota `@Public` (`/health`, `/internal/*` direto) | guard retorna `true` | segue sem tenant/role |

Filtro de exceções existente: `DomainExceptionFilter` (main.ts) — manter; `UnauthorizedException`/`ForbiddenException` do Nest já mapeiam para 401/403.

---

## Tech Decisions

| Decisão | Escolha | Racional |
| ------- | ------- | -------- |
| Validação de JWT no api-app | **Remover** (jose/JWKS) | Decisão do time (Q1=Sim); gateway é o ponto único de autenticação. Reduz latência e duplicação. |
| Fonte de roles no api-app | Header **`x-app-roles`** (CSV) | Já propagado pelo gateway com a mesma união de roles (`extractNativeRoles`). |
| Renomear `AdminRoleGuard` → `RolesGuard` + mover p/ `common/guards/` | **Sim** | Guard passa a ser app-wide (domínio + admin); nome "Admin" deixa de refletir o uso. Custo: atualizar 5 imports. |
| Código de bloqueio `/internal/*` | **404 no gateway** (não no api-app) | Não revela a rota; mantém `/internal/*` `@Public` no api-app para chamadas service-to-service diretas. |
| `x-tenant-id` ausente | **401** (não 400) | Indica request fora do contrato do gateway (contexto de auth incompleto). |
| Manter fallback `DEFAULT_DEV_TENANT_ID` **no gateway** | Sim (por ora) | Multi-tenant real (claim `tenant_id`) é outra feature; o gateway garante que o header sempre chega preenchido. Remoção só no api-app. |
| Exposição de rede do api-app | **ClusterIP/interno apenas** | Invariante de segurança do novo modelo de confiança — registrar em CONCERNS/deploy. |

---

## Mapa de arquivos a alterar

**api-app**
- `common/guards/gateway-context.guard.ts` *(novo)*
- `common/guards/roles.guard.ts` *(movido de presentation/admin/guards/admin-role.guard.ts)*
- `presentation/admin/guards/jwt-auth.guard.ts` *(deletar)*
- `presentation/admin/guards/claims.helpers.ts` *(extrair/renomear `parseCsv`; remover helpers de JWT órfãos: `azpAllowed`, `resolveIssuer`, `extractNativeRoles` se não usados)*
- `app.module.ts` *(APP_GUARD → GatewayContextGuard)*
- `presentation/uploads/uploads.controller.ts`, `presentation/workspaces/*.controller.ts` *(remover @Public, +@Roles, remover resolveTenantId)*
- `presentation/admin/{customers,plans,mjv-assignments,customer-members}.controller.ts` *(ajustar @Roles)*
- `config/constants.ts` *(remover DEFAULT_DEV_TENANT_ID)*, `config/env.ts` + `.env.example` *(remover KEYCLOAK_*)*

**api-gateway**
- `plugins/block-internal.ts` *(novo)* + registro em `app.ts`
- `plugins/auth.helpers.ts` *(atualizar comentário de `deriveAuthHeaders`)*

**Testes** (ver spec ARP-07): unit do `GatewayContextGuard` (parse CSV, tenant ausente) e do `RolesGuard` (renome); e2e por grupo de roles + bloqueio `/app/internal/*` no gateway.

---

## Concern a registrar (STATE/CONCERNS)

> **[segurança] Isolamento de rede do api-app.** Com a remoção da validação de JWT, o `api-app` confia em `x-app-roles`. É obrigatório que o `api-app` (e o `api-personas`) sejam acessíveis **apenas** via gateway (Service interno, sem Ingress público). Verificar manifestos `infra/k8s` antes do deploy desta feature.

# Tasks: Provisionar customer-admin

**Feature:** PROV-CA  
**Fases:** Phase A (código) → Phase B (migração manual) → Phase C (limpeza de schema)

---

## Phase A — Código de Provisionamento

### T1 — [api-auth] Adicionar `createOrFindUser` ao Keycloak admin client

**O que:** Novo método na porta e na implementação para criar usuário KC sem Google SSO e sem senha definida inicialmente.

**Onde:**
- `apps/api-auth/src/domain/ports/keycloak-admin.port.ts`
- `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.ts`

**Assinatura:**
```typescript
createOrFindUser(email: string, name: string): Promise<string>
```

**Lógica:**
1. `findUserByEmail(email)` → se encontrou, retorna id (idempotente)
2. `POST /admin/realms/{realm}/users` com `{ username, email, firstName, lastName, enabled: true, emailVerified: true }` — SEM `federatedIdentities`, SEM `credentials`
3. Extrai `keycloakId` do header `Location`
4. Retorna `keycloakId`

**Done when:**
- Método na interface e na implementação
- Spec unitária: criação nova, email já existe (idempotente), falha HTTP (erro propagado)

---

### T2 — [api-auth] Novo endpoint `POST /internal/users/provision-admin`

**O que:** Endpoint interno que orquestra KC (criar user + role + senha) e gera token de reset, retornando tudo para o chamador.

**Onde:** `apps/api-auth/src/presentation/internal/internal-roles.controller.ts` + `internal.module.ts`

**Lógica do endpoint:**
```typescript
@Post('users/provision-admin')
@HttpCode(200)
async provisionAdmin(@Body() body: { email: string; name: string; role: string }) {
  const keycloakId = await this.keycloakAdmin.createOrFindUser(body.email, body.name);
  await this.keycloakAdmin.ensureUserRole(keycloakId, body.role);
  const tempPassword = generateTempPassword();
  await this.keycloakAdmin.setUserPassword(keycloakId, tempPassword);
  const token = crypto.randomUUID();
  await this.tokenPort.save(token, body.email);
  const resetLink = `${this.frontendUrl}/forgot-password?token=${token}`;
  return { keycloakId, tempPassword, resetLink };
}
```

**`generateTempPassword` (no mesmo arquivo):**
- Usa chars sem ambiguidade (sem 0/O, 1/I/l)
- Garante: ≥2 maiúsculas, ≥2 dígitos, ≥3 minúsculas, 1 especial (`@#$!`) = 8+ chars
- Embaralha antes de retornar

**Injeções adicionais no módulo:**
- `IPasswordResetTokenPort` (já existe — `RedisTokenPort`)
- `FRONTEND_URL_TOKEN` (string do env — mesmo padrão do `ForgotPasswordUseCase`)

**Done when:**
- `POST /internal/users/provision-admin` com token válido retorna `{ keycloakId, tempPassword, resetLink }`
- Sem token → 401
- `resetLink` aponta para `${FRONTEND_URL}/forgot-password?token=...`

---

### T3 — [api-app] Porta `IUserProvisionPort` e cliente `AuthProvisionClient`

**O que:** Define a porta e implementa o cliente HTTP que chama api-auth.

**Onde:**
- NOVO: `apps/api-app/src/application/ports/user-provision.port.ts`
- NOVO: `apps/api-app/src/infrastructure/auth/auth-provision.client.ts`

**Port:**
```typescript
export interface AdminProvisionResult {
  keycloakId: string;
  tempPassword: string;
  resetLink: string;
}
export interface IUserProvisionPort {
  provisionAdminUser(email: string, name: string, role: string): Promise<AdminProvisionResult>;
}
export const USER_PROVISION_PORT = Symbol('UserProvisionPort');
```

**Client:** `POST ${env.API_AUTH_URL}/internal/users/provision-admin` com `x-internal-token`.  
Em falha HTTP: relança com mensagem clara (`Falha ao provisionar admin no Keycloak (${status}): ${body}`).

**Done when:**
- Port + client compilam sem erros
- Client propaga corretamente erros da API

---

### T4 — [api-app] Método `createForTenant` no `UserRepository`

**O que:** Criar user para um `tenantId` específico (diferente do `upsert` que deriva tenant do domínio do email).

**Onde:** `apps/api-app/src/infrastructure/prisma/user.repository.ts`

**Assinatura:**
```typescript
async createForTenant(params: {
  tenantId: string;
  keycloakId: string;
  email: string;
  name: string;
  role: string;
}): Promise<{ record: UserRecord; isNew: boolean }>
```

**Lógica:**
1. `prisma.withTenant(tenantId, async tx => { ... })`
2. `tx.user.findFirst({ where: { tenantId, email } })` → se existe: `{ record, isNew: false }`
3. `tx.user.create({ data: { tenantId, keycloakId, email, name, appRole: role } })` → `{ record, isNew: true }`

**Atenção:** NÃO altera o método `upsert` existente (usado pelo fluxo SSO).

**Done when:**
- Método cria user para o tenantId fornecido
- Idempotente: segundo call com mesmo tenantId+email retorna `isNew: false`

---

### T5 — [api-app] `ProvisionCustomerAdminUseCase`

**O que:** Orquestra provisionamento de um único customer-admin: KC + DB + email.

**Onde:** NOVO `apps/api-app/src/application/customer/provision-customer-admin.usecase.ts`

**Injeções:**
```typescript
constructor(
  @Inject(USER_PROVISION_PORT) private readonly provisionPort: IUserProvisionPort,
  private readonly userRepo: UserRepository,
  private readonly getMessage: GetMessageUseCase,
  @Inject(MAILER_SERVICE) private readonly mailer: IMailerService,
)
```

**Input:**
```typescript
interface ProvisionCustomerAdminInput {
  customerId: string;
  tenantName: string;
  email: string;
  name: string;
}
interface ProvisionCustomerAdminOutput {
  keycloakId: string;
  userId: string;
  status: 'created' | 'existing';
}
```

**Lógica:**
1. `provisionPort.provisionAdminUser(email, name, 'customer-admin')` → `{ keycloakId, tempPassword, resetLink }`
2. `userRepo.createForTenant({ customerId, keycloakId, email, name, role: 'customer-admin' })` → `{ record, isNew }`
3. Se `isNew === true`:
   - `getMessage.execute({ scenarioId: 'onboarding.invite.customer_admin', locale: 'pt-BR' })`
   - Renderizar subject + bodyHtml com `{{nome_admin}}`, `{{nome_cliente}}`, `{{senha_temporaria}}`, `{{link_redefinir_senha}}`
   - `mailer.sendWelcomeEmail({ to: email, subject, bodyHtml })`
4. Retorna `{ keycloakId, userId: record.id, status: isNew ? 'created' : 'existing' }`

**Falha no email:** Logar erro sem propagar (não deve bloquear o provisionamento).

**Done when:**
- Spec unitária cobre: happy path (created + email enviado), idempotente (existing, sem email), falha KC (propaga), falha email (logar + continuar)

---

### T6 — [api-app] `BackfillTenantAdminsUseCase`

**O que:** Itera todos os tenants com `first_admin_email` e chama `ProvisionCustomerAdminUseCase` para cada um.

**Onde:** NOVO `apps/api-app/src/application/customer/backfill-tenant-admins.usecase.ts`

**Injeção:** `prisma: PrismaService` + `ProvisionCustomerAdminUseCase`

**Lógica:**
1. `prisma.tenant.findMany({ where: { firstAdminEmail: { not: null } } })`
2. Para cada tenant com `firstAdminEmail != null` e `firstAdminName != null`:
   - Chama `ProvisionCustomerAdminUseCase.execute(...)`
   - `catch`: coleta `{ tenantId, tenantName, email, reason }` no array de erros
3. Retorna `BackfillResult: { total, provisioned, skipped (sem email), existing, errors[] }`

**Done when:**
- Itera todos os tenants com first_admin_email
- Continua mesmo com falha parcial
- Spec cobre: sem tenants, múltiplos tenants, falha parcial

---

### T7 — [api-app] Endpoint `POST /internal/migrate/tenant-admins`

**O que:** Controller + módulo para disparar o backfill via HTTP interno.

**Onde:**
- NOVO: `apps/api-app/src/presentation/internal/internal-migrate.controller.ts`
- NOVO: `apps/api-app/src/presentation/internal/internal.module.ts`
- EDITAR: `apps/api-app/src/app.module.ts` — adicionar `InternalMigrateModule` nos imports

**Controller:**
```typescript
@Controller('internal/migrate')
@UseGuards(InternalTokenGuard)  // mesmo guard que api-auth usa — valida x-internal-token
export class InternalMigrateController {
  @Post('tenant-admins')
  @HttpCode(200)
  async migrateTenantAdmins(): Promise<BackfillResult> {
    return this.backfillUseCase.execute();
  }
}
```

**Done when:**
- `POST /internal/migrate/tenant-admins` com token válido executa o backfill
- Sem token → 401
- Retorna `BackfillResult` com contagens e erros

---

### T8 — [api-app] Atualizar copy do email template `onboarding.invite.customer_admin`

**O que:** Substituir o conteúdo padrão do cenário por copy rica com senha e link de redefinição.

**Onde:** `apps/api-app/src/application/email-template/scenario-defaults.ts`

**Novo conteúdo pt-BR** (conforme design.md — template HTML com:
- Saudação com `{{nome_admin}}`
- Menção a `{{nome_cliente}}`
- Box destacado com `{{senha_temporaria}}` em monospace
- Botão "Redefinir minha senha" linkando para `{{link_redefinir_senha}}`
- Aviso de expiração de 30 minutos
- Nota sobre "Esqueci minha senha" como fallback

**Done when:**
- `SCENARIO_DEFAULTS['onboarding.invite.customer_admin']['pt-BR']` tem o novo subject, bodyHtml e ctaLabel
- Subject: `"Bem-vindo(a) à Aira, {{nome_admin}}! Sua conta está pronta."`
- HTML inclui todos os 4 placeholders
- `pnpm typecheck` em api-app passa

---

## Phase C — Limpeza de Schema (após Phase B confirmada)

### T9 — [api-app] Prisma migration: dropar colunas

**O que:** Gerar e aplicar migration SQL que remove os campos legados.

**Onde:**
- `apps/api-app/prisma/schema.prisma` — remover `firstAdminName`, `firstAdminEmail` do model `Tenant`
- `apps/api-app/prisma/migrations/` — nova migration

**Comando:**
```bash
cd apps/api-app && pnpm prisma migrate dev --name drop_tenant_first_admin_fields
```

**Done when:**
- Schema sem `firstAdminName`/`firstAdminEmail`
- Migration aplica sem erro em banco local

---

### T10 — [api-app] Limpeza de código: remover referências aos campos removidos

**O que:** Eliminar todas as referências no código a `first_admin_name`/`first_admin_email`.

**Arquivos afetados:**

| Arquivo | O que remove |
|---------|-------------|
| `domain/customer/customer-account.entity.ts` | Props `firstAdminName`/`firstAdminEmail` de `CustomerAccountProps`, `create()`, `updateDetails()` |
| `application/customer/create-customer.usecase.ts` | `firstAdminName`, `firstAdminEmail`, `sendWelcomeEmail` do input; toda lógica de mailer welcome |
| `application/customer/update-customer.usecase.ts` | `firstAdminName`, `firstAdminEmail` do input |
| `presentation/admin/customers/dto/create-customer.dto.ts` | Zod fields + superRefine |
| `presentation/admin/customers/dto/update-customer.dto.ts` | Zod fields |
| `infrastructure/persistence/prisma-customer.repository.ts` | Mapeamentos nos 3 pontos |
| `application/customer/__tests__/create-customer.usecase.spec.ts` | Refs a esses campos |

**Done when:**
- `grep -r "firstAdmin\|first_admin" apps/api-app/src` retorna zero resultados
- `pnpm typecheck` passa em api-app
- `cd apps/api-app && pnpm test:vitest` passa (todos os specs atualizados)

---

## Gate Checks por Fase

| Após | Verificação |
|------|-------------|
| T2 | `cd apps/api-auth && pnpm test` |
| T5 | `cd apps/api-app && pnpm test:vitest` (specs novas devem passar) |
| T7 | `cd apps/api-app && pnpm typecheck` |
| T10 | `pnpm test && pnpm typecheck && pnpm lint` (monorepo completo) |

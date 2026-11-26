# Design: Provisionar customer-admin

## Descoberta Importante

O endpoint `POST /internal/users/provision` **já existe** no api-app (`presentation/users/users.controller.ts`) e é chamado pelo api-auth durante o fluxo de SSO Google. Ele usa `ProvisionUserUseCase → UserRepository.upsert` que **deriva o tenant do domínio do email**. Para a migração, precisamos de uma variante que aceite `tenantId` explícito — **não modificamos o endpoint existente** para não quebrar o fluxo de SSO.

---

## Fluxo de Dados

```
POST /internal/migrate/tenant-admins  (api-app)
  └─► BackfillTenantAdminsUseCase
        └─► para cada tenant com first_admin_email:
              └─► ProvisionCustomerAdminUseCase
                    ├─► IUserProvisionPort.provisionAdminUser(email, name, role)
                    │     └─► HTTP POST api-auth /internal/users/provision-admin
                    │           ├─► KC: createOrFindUser(email, name)     [novo método]
                    │           ├─► KC: ensureUserRole(kcId, role)
                    │           ├─► KC: setUserPassword(kcId, tempPassword)
                    │           ├─► Token: IPasswordResetTokenPort.save(token, email)
                    │           └─► retorna { keycloakId, tempPassword, resetLink }
                    ├─► UserRepository.createForTenant(tenantId, keycloakId, email, name, role)
                    └─► se status='created':
                          ├─► GetMessageUseCase(onboarding.invite.customer_admin, pt-BR)
                          ├─► renderizar HTML com {{nome_admin}}, {{nome_cliente}},
                          │   {{senha_temporaria}}, {{link_redefinir_senha}}
                          └─► IMailerService.sendWelcomeEmail(to, subject, bodyHtml)
```

---

## Novos Componentes

### api-auth

| Arquivo | O que muda |
|---------|-----------|
| `domain/ports/keycloak-admin.port.ts` | Novo método `createOrFindUser(email, name): Promise<string>` |
| `infrastructure/keycloak/keycloak-admin.client.ts` | Implementar `createOrFindUser` (sem `federatedIdentities`, sem senha) |
| `presentation/internal/internal-roles.controller.ts` | Novo endpoint `POST /internal/users/provision-admin` |
| `presentation/internal/internal.module.ts` | Injetar `IPasswordResetTokenPort` e `FRONTEND_URL` |

**`createOrFindUser` — lógica:**
```typescript
// 1. findUserByEmail → se encontrou, retorna id (idempotente)
// 2. POST /admin/realms/{realm}/users:
{
  username: email,
  email: email,
  firstName: firstName,   // primeiro token do name
  lastName: lastName,     // restante
  enabled: true,
  emailVerified: true     // admin provisionando — email é confiável
  // SEM federatedIdentities (não é usuário Google SSO)
  // SEM credentials (definimos via setUserPassword logo após)
}
// 3. Extrai keycloakId do header Location
// 4. Retorna keycloakId
```

**Geração de senha temporária:**
```typescript
function generateTempPassword(): string {
  // Evita chars ambíguos: 0/O, 1/I/l
  const upper  = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower  = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const special = '@#$!';
  const pick = (chars: string, n: number) =>
    Array.from({ length: n }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  // Garante: 2 maiúsculas + 2 dígitos + 2 lower + 1 especial = 7 + 1 extra lower = 8 chars mín.
  const raw = pick(upper, 2) + pick(digits, 2) + pick(lower, 3) + pick(special, 1);
  return raw.split('').sort(() => Math.random() - 0.5).join('');
}
```

**Novo endpoint api-auth:**
```
POST /internal/users/provision-admin
Headers: x-internal-token
Body:  { email: string; name: string; role: string }
Response 200: { keycloakId: string; tempPassword: string; resetLink: string }
```

Internamente:
1. `createOrFindUser(email, name)` → `keycloakId`
2. `ensureUserRole(keycloakId, role)`
3. `tempPassword = generateTempPassword()`
4. `setUserPassword(keycloakId, tempPassword)`
5. `token = crypto.randomUUID(); tokenPort.save(token, email)`
6. `resetLink = ${frontendUrl}/forgot-password?token=${token}`
7. Retorna `{ keycloakId, tempPassword, resetLink }`

---

### api-app

| Arquivo | O que muda |
|---------|-----------|
| `application/ports/user-provision.port.ts` | **NOVO** — porta `IUserProvisionPort` |
| `infrastructure/auth/auth-provision.client.ts` | **NOVO** — client HTTP para api-auth `/internal/users/provision-admin` |
| `infrastructure/prisma/user.repository.ts` | Novo método `createForTenant` |
| `application/customer/provision-customer-admin.usecase.ts` | **NOVO** — orquestra KC + DB + email |
| `application/customer/backfill-tenant-admins.usecase.ts` | **NOVO** — itera tenants |
| `presentation/internal/internal-migrate.controller.ts` | **NOVO** — trigger endpoint |
| `presentation/internal/internal.module.ts` | **NOVO** — módulo |
| `app.module.ts` | Adicionar `InternalMigrateModule` nos imports |
| `application/email-template/scenario-defaults.ts` | Atualizar copy `onboarding.invite.customer_admin` |

**`IUserProvisionPort` — atualizado:**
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

**`UserRepository.createForTenant`:**
```typescript
async createForTenant(params: {
  tenantId: string;
  keycloakId: string;
  email: string;
  name: string;
  role: string;
}): Promise<{ record: UserRecord; isNew: boolean }>
// Usa prisma.withTenant(tenantId, ...)
// findFirst({ where: { tenantId, email } }) → se existe: { record, isNew: false }
// create(...) → { record, isNew: true }
```

**`ProvisionCustomerAdminUseCase` — injeções:**
```typescript
constructor(
  @Inject(USER_PROVISION_PORT) private readonly provisionPort: IUserProvisionPort,
  private readonly userRepo: UserRepository,
  private readonly getMessage: GetMessageUseCase,
  @Inject(MAILER_SERVICE) private readonly mailer: IMailerService,
)
```

**Relatório de backfill:**
```typescript
interface BackfillResult {
  total: number;
  provisioned: number;
  skipped: number;    // first_admin_email null
  existing: number;   // user já existia no DB
  errors: Array<{ tenantId: string; tenantName: string; email: string; reason: string }>;
}
```

---

## Template de Email

**Cenário:** `onboarding.invite.customer_admin` | **Locale:** `pt-BR`

**Copy atualizada para `SCENARIO_DEFAULTS`:**

```
Subject: Bem-vindo(a) à Aira, {{nome_admin}}! Sua conta está pronta.

bodyHtml:
<div style="font-family:Inter,sans-serif;max-width:600px;margin:0 auto;color:#1a1a2e">
  <div style="background:#6C2BD9;padding:32px 40px;border-radius:12px 12px 0 0">
    <h1 style="color:#fff;margin:0;font-size:24px">Bem-vindo(a) à Aira! 🚀</h1>
  </div>
  <div style="background:#fff;padding:40px;border:1px solid #e8e8f0;border-top:none;border-radius:0 0 12px 12px">
    <p style="font-size:16px;margin:0 0 16px">Olá, <strong>{{nome_admin}}</strong>,</p>
    <p style="color:#444;line-height:1.6;margin:0 0 24px">
      Sua conta de administrador na plataforma <strong>Aira</strong> para a empresa
      <strong>{{nome_cliente}}</strong> foi criada com sucesso.
    </p>

    <div style="background:#f5f0ff;border-left:4px solid #6C2BD9;padding:20px 24px;border-radius:8px;margin:0 0 32px">
      <p style="margin:0 0 8px;font-size:13px;color:#6C2BD9;font-weight:600;text-transform:uppercase;letter-spacing:.5px">Sua senha temporária</p>
      <p style="margin:0;font-size:28px;font-weight:700;letter-spacing:4px;color:#1a1a2e;font-family:monospace">{{senha_temporaria}}</p>
      <p style="margin:8px 0 0;font-size:12px;color:#888">Anote esta senha — ela não será exibida novamente.</p>
    </div>

    <p style="color:#444;line-height:1.6;margin:0 0 24px">
      Por segurança, recomendamos que você <strong>redefina sua senha</strong> logo após o primeiro acesso.
      Clique no botão abaixo para criar uma senha permanente:
    </p>

    <div style="text-align:center;margin:0 0 32px">
      <a href="{{link_redefinir_senha}}" style="display:inline-block;background:#6C2BD9;color:#fff;text-decoration:none;padding:14px 36px;border-radius:8px;font-size:16px;font-weight:600">
        Redefinir minha senha
      </a>
    </div>

    <p style="font-size:13px;color:#888;border-top:1px solid #e8e8f0;padding-top:24px;margin:0">
      ⏱️ O link de redefinição expira em <strong>30 minutos</strong>. Após expirar, acesse
      a plataforma e use a opção <em>"Esqueci minha senha"</em> para obter um novo link.<br><br>
      Se você não esperava receber este e-mail, entre em contato com o suporte.
    </p>
  </div>
</div>

ctaLabel: Redefinir minha senha
```

**Substituições aplicadas pelo use case:**
```typescript
const rendered = {
  subject:  template.subject
    .replaceAll('{{nome_admin}}', name)
    .replaceAll('{{nome_cliente}}', tenantName),
  bodyHtml: template.bodyHtml
    .replaceAll('{{nome_admin}}', name)
    .replaceAll('{{nome_cliente}}', tenantName)
    .replaceAll('{{senha_temporaria}}', tempPassword)
    .replaceAll('{{link_redefinir_senha}}', resetLink),
};
```

---

## Decisões de Design

| Decisão | Escolha | Motivo |
|---------|---------|--------|
| Senha temporária | Gerada em api-auth, definida via `setUserPassword` | KC controla credenciais; api-app não deve gerar senhas sem passá-las via KC |
| Reset link | Token via `IPasswordResetTokenPort` (Redis) | Reutiliza infra existente; token de 30min; usuário clica e troca diretamente |
| Email de boas-vindas | api-app (via `GetMessageUseCase` + `IMailerService`) | `GetMessageUseCase` e `IMailerService` já existem no api-app; api-auth não tem integração com templates de email |
| `createForTenant` vs `upsert` existente | Método separado | `upsert` deriva tenant do email (para SSO); `createForTenant` recebe tenantId explícito — sem risco de regressão |
| Idempotência com email | Só envia email se status='created' | Evita re-enviar senha para usuários já configurados |
| `@Public()` no controller de migração | NÃO — usar `InternalTokenGuard` | O controller existente (`UsersController`) é `@Public()` pois é chamado do api-auth; o de migração deve ser protegido por token |
| `provisionAdminUser` no port (não `provisionUser`) | Nome diferente | Separa semântica: `provisionUser` = SSO login; `provisionAdminUser` = admin provisioning com senha + link |

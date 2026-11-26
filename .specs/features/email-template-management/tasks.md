# Email Template Management — Tasks

## Status Legend
- `[ ]` Pendente
- `[~]` Em andamento
- `[x]` Concluída
- `[!]` Bloqueada

## Dependências

```
T01 (schema)  ──┬──→ T03 (seed)
                │
T02 (domain)  ──┤──→ T04 (infra)  ──→ T07 (presentation)  ──→ T08 (frontend)
                │                         ↑                         │
                └──→ T05 (use cases) ─────┘                         │
                          ↑                                          │
                     T06 (unit tests)  [junto com T05]              │
                                                                     │
                     T09 (integration tests) ← T07 ─────────────────┘
```

`[P]` = pode rodar em paralelo com tarefas do mesmo nível

---

## T01 — Prisma Schema + Migration `[P]`

**Status:** `[ ]`

**O que:** Adicionar modelos `EmailScenario` e `EmailMessage` ao schema Prisma e criar a migration.

**Onde:** `apps/api-app/prisma/schema.prisma`

**Depende de:** —

**Implementar:**

```prisma
model EmailScenario {
  id                 String         @id
  label              String
  section            String
  applicableProfiles String[]       @map("applicable_profiles")
  paused             Boolean        @default(false)
  isCustom           Boolean        @default(false) @map("is_custom")
  deletedAt          DateTime?      @map("deleted_at")
  messages           EmailMessage[]

  @@map("email_scenarios")
}

model EmailMessage {
  scenarioId String        @map("scenario_id")
  locale     String
  subject    String
  bodyHtml   String        @map("body_html") @db.Text
  ctaLabel   String        @map("cta_label")
  updatedAt  DateTime      @updatedAt @map("updated_at")
  scenario   EmailScenario @relation(fields: [scenarioId], references: [id], onDelete: Cascade)

  @@id([scenarioId, locale])
  @@map("email_messages")
}
```

**Pronto quando:**
- [ ] Schema adicionado sem quebrar os modelos existentes
- [ ] `pnpm --filter api-app prisma migrate dev --name add-email-templates` executa sem erro
- [ ] `pnpm --filter api-app prisma generate` gera tipos atualizados

**Gate:** `pnpm --filter api-app prisma validate`

---

## T02 — Domain Layer `[P]`

**Status:** `[ ]`

**O que:** Criar entidades de domínio, interfaces de repositório e erros tipados.

**Onde:** `apps/api-app/src/domain/`

**Depende de:** —

**Reutiliza:** Padrão de `apps/api-app/src/domain/upload/upload.entity.ts` (private constructor, static create/reconstitute, getters, toProps)

**Arquivos a criar:**

### `domain/email-template/email-scenario.entity.ts`
```typescript
export type EmailSection = 'notifications' | 'security' | 'billing' | 'template';
export type EmailProfile = 'customer-admin' | 'customer-member' | 'mjv-admin' | 'mjv-member';

export const VALID_SECTIONS: EmailSection[] = ['notifications', 'security', 'billing', 'template'];
export const VALID_PROFILES: EmailProfile[] = ['customer-admin', 'customer-member', 'mjv-admin', 'mjv-member'];
const SCENARIO_ID_REGEX = /^[a-z0-9._-]+$/;
const MAX_ID_LENGTH = 32;

export interface EmailScenarioProps {
  id: string;
  label: string;
  section: EmailSection;
  applicableProfiles: EmailProfile[];
  paused: boolean;
  isCustom: boolean;
  deletedAt: Date | null;
}

export class EmailScenario {
  private constructor(private props: EmailScenarioProps) {}

  static create(input: { id: string; label: string; section: EmailSection; applicableProfiles: EmailProfile[] }): EmailScenario {
    if (!SCENARIO_ID_REGEX.test(input.id) || input.id.length > MAX_ID_LENGTH) {
      throw new ScenarioIdInvalidError(`ID inválido: ${input.id}`);
    }
    if (!VALID_SECTIONS.includes(input.section)) {
      throw new ValidationError(`section inválida: ${input.section}`);
    }
    if (input.applicableProfiles.length === 0) {
      throw new ValidationError('applicableProfiles não pode ser vazio');
    }
    return new EmailScenario({ ...input, paused: false, isCustom: true, deletedAt: null });
  }

  static reconstitute(props: EmailScenarioProps): EmailScenario {
    return new EmailScenario(props);
  }

  pause(): void { this.props.paused = true; }
  resume(): void { this.props.paused = false; }
  softDelete(): void { this.props.deletedAt = new Date(); }

  get id(): string { return this.props.id; }
  get label(): string { return this.props.label; }
  get section(): EmailSection { return this.props.section; }
  get applicableProfiles(): EmailProfile[] { return [...this.props.applicableProfiles]; }
  get paused(): boolean { return this.props.paused; }
  get isCustom(): boolean { return this.props.isCustom; }
  get deletedAt(): Date | null { return this.props.deletedAt; }

  toProps(): EmailScenarioProps { return { ...this.props, applicableProfiles: [...this.props.applicableProfiles] }; }
}
```

### `domain/email-template/email-message.entity.ts`
```typescript
export type EmailLocale = 'pt-BR' | 'en' | 'es';
export const VALID_LOCALES: EmailLocale[] = ['pt-BR', 'en', 'es'];

export interface EmailMessageProps {
  scenarioId: string;
  locale: EmailLocale;
  subject: string;
  bodyHtml: string;
  ctaLabel: string;
  updatedAt: Date;
}

export class EmailMessage {
  private constructor(private props: EmailMessageProps) {}

  static create(input: Omit<EmailMessageProps, 'updatedAt'>): EmailMessage {
    return new EmailMessage({ ...input, updatedAt: new Date() });
  }

  static reconstitute(props: EmailMessageProps): EmailMessage {
    return new EmailMessage(props);
  }

  get scenarioId(): string { return this.props.scenarioId; }
  get locale(): EmailLocale { return this.props.locale; }
  get subject(): string { return this.props.subject; }
  get bodyHtml(): string { return this.props.bodyHtml; }
  get ctaLabel(): string { return this.props.ctaLabel; }
  get updatedAt(): Date { return this.props.updatedAt; }

  toProps(): EmailMessageProps { return { ...this.props }; }
}
```

### `domain/email-template/email-scenario.repository.ts`
```typescript
export interface EmailScenarioRepository {
  findAll(): Promise<EmailScenario[]>;
  findById(id: string): Promise<EmailScenario | null>;
  existsById(id: string): Promise<boolean>;
  save(scenario: EmailScenario): Promise<void>;
  delete(id: string): Promise<void>;
}
export const EMAIL_SCENARIO_REPOSITORY = Symbol('EmailScenarioRepository');
```

### `domain/email-template/email-message.repository.ts`
```typescript
export interface EmailMessageRepository {
  findByScenarioAndLocale(scenarioId: string, locale: string): Promise<EmailMessage | null>;
  hasAnyOverride(scenarioId: string): Promise<boolean>;
  save(message: EmailMessage): Promise<void>;
  delete(scenarioId: string, locale: string): Promise<void>;
}
export const EMAIL_MESSAGE_REPOSITORY = Symbol('EmailMessageRepository');
```

### `domain/email-template/index.ts`
Re-exportar todos os símbolos, tipos e classes.

### `domain/errors/email-template-errors.ts`
```typescript
import { DomainError, ValidationError } from './domain-error';

export class ScenarioNotFoundError extends DomainError {
  readonly code = 'SCENARIO_NOT_FOUND';
  readonly httpStatus = 404;
  constructor() { super('Cenário não encontrado'); }
}

export class ScenarioIdInvalidError extends DomainError {
  readonly code = 'SCENARIO_ID_INVALID';
  readonly httpStatus = 422;
  constructor(message = 'ID de cenário inválido') { super(message); }
}

export class ScenarioIdTakenError extends DomainError {
  readonly code = 'SCENARIO_ID_TAKEN';
  readonly httpStatus = 422;
  constructor() { super('ID de cenário já existe'); }
}

export class LocaleInvalidError extends DomainError {
  readonly code = 'LOCALE_INVALID';
  readonly httpStatus = 422;
  constructor() { super('Locale inválido. Use: pt-BR, en ou es'); }
}
```

Adicionar `export * from './email-template-errors';` ao `domain/errors/index.ts`.

**Pronto quando:**
- [ ] Todos os arquivos criados sem erros de TypeScript
- [ ] `pnpm --filter api-app build` passa (ou typecheck)

**Gate:** `pnpm --filter api-app typecheck`

---

## T03 — Seed: catálogo estático + defaults `[P após T01+T02]`

**Status:** `[ ]`

**O que:** Criar o script de seed com os ~30 cenários estáticos e seus copies default (PT-BR / EN / ES).

**Onde:** `apps/api-app/prisma/seed.ts`

**Depende de:** T01 (tipos Prisma gerados), T02 (tipos EmailSection/EmailProfile)

**Implementar:**

O arquivo exporta duas constantes:
- `SCENARIO_CATALOG`: array com todos os cenários estáticos (sem copy — só metadados)
- `SCENARIO_DEFAULTS`: `Record<scenarioId, Record<locale, { subject, bodyHtml, ctaLabel }>>` — copy default por cenário e locale

O copy vem de `docs/planning/email-templates-automaticos.md` (seções 1.1 a 4.1 + Anexo de IDs).

Cenários a incluir (do Anexo — Mapeamento espec → implementação):

```typescript
// Exemplo de estrutura:
export const SCENARIO_CATALOG = [
  { id: 'onboarding.invite.customer_admin', label: 'Convite admin (cliente)', section: 'template', applicableProfiles: ['customer-admin'], paused: false, isCustom: false, deletedAt: null },
  { id: 'onboarding.invite.customer_member', label: 'Convite user (cliente)', section: 'template', applicableProfiles: ['customer-member'], paused: false, isCustom: false, deletedAt: null },
  { id: 'onboarding.invite.mjv-member', label: 'Convite mjv-member (SSO)', section: 'template', applicableProfiles: ['mjv-admin', 'mjv-member'], paused: false, isCustom: false, deletedAt: null },
  { id: 'onboarding.reminder.password', label: 'Lembrete de convite (cliente)', section: 'notifications', applicableProfiles: ['customer-admin', 'customer-member'], paused: false, isCustom: false, deletedAt: null },
  { id: 'onboarding.reminder.sso', label: 'Lembrete de convite (SSO)', section: 'notifications', applicableProfiles: ['mjv-admin', 'mjv-member'], paused: false, isCustom: false, deletedAt: null },
  // ... demais cenários do catálogo
];

export const SCENARIO_DEFAULTS: Record<string, Record<string, { subject: string; bodyHtml: string; ctaLabel: string }>> = {
  'auth.password.reset': {
    'pt-BR': { subject: 'Redefinir senha da Aira', bodyHtml: '<p>...</p>', ctaLabel: 'Redefinir senha' },
    'en': { subject: 'Reset your Aira password', bodyHtml: '<p>...</p>', ctaLabel: 'Reset password' },
    'es': { subject: 'Restablece tu contraseña de Aira', bodyHtml: '<p>...</p>', ctaLabel: 'Restablecer contraseña' },
  },
  // ... todos os cenários com os 3 locales
};
```

Adicionar ao `apps/api-app/package.json`:
```json
"prisma": {
  "seed": "ts-node --transpile-only prisma/seed.ts"
}
```

**Pronto quando:**
- [ ] `pnpm --filter api-app prisma db seed` executa sem erros
- [ ] Banco contém os ~30 cenários estáticos
- [ ] `SCENARIO_DEFAULTS` tem entrada para todos os cenários + 3 locales cada

**Gate:** `pnpm --filter api-app prisma db seed`

---

## T04 — Infrastructure: Repositórios Prisma + PersistenceModule `[após T01+T02]`

**Status:** `[ ]`

**O que:** Implementar os dois repositórios Prisma e registrá-los no `PersistenceModule`.

**Onde:** `apps/api-app/src/infrastructure/persistence/`

**Depende de:** T01 (Prisma types), T02 (domain interfaces)

**Reutiliza:** Padrão de `prisma-upload.repository.ts`

**Arquivos a criar/modificar:**

### `prisma-email-scenario.repository.ts`
```typescript
@Injectable()
export class PrismaEmailScenarioRepository implements EmailScenarioRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<EmailScenario[]> {
    const rows = await this.prisma.emailScenario.findMany({ where: { deletedAt: null } });
    return rows.map((r) => EmailScenario.reconstitute({ ...r, deletedAt: r.deletedAt }));
  }

  async findById(id: string): Promise<EmailScenario | null> {
    const row = await this.prisma.emailScenario.findUnique({ where: { id } });
    return row ? EmailScenario.reconstitute({ ...row, deletedAt: row.deletedAt }) : null;
  }

  async existsById(id: string): Promise<boolean> {
    const row = await this.prisma.emailScenario.findFirst({ where: { id }, select: { id: true } });
    return row !== null;
  }

  async save(scenario: EmailScenario): Promise<void> {
    const props = scenario.toProps();
    await this.prisma.emailScenario.upsert({
      where: { id: props.id },
      create: props,
      update: { paused: props.paused, deletedAt: props.deletedAt },
    });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.emailScenario.delete({ where: { id } });
  }
}
```

### `prisma-email-message.repository.ts`
```typescript
@Injectable()
export class PrismaEmailMessageRepository implements EmailMessageRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByScenarioAndLocale(scenarioId: string, locale: string): Promise<EmailMessage | null> {
    const row = await this.prisma.emailMessage.findUnique({
      where: { scenarioId_locale: { scenarioId, locale } },
    });
    return row ? EmailMessage.reconstitute({ ...row, locale: row.locale as EmailLocale }) : null;
  }

  async hasAnyOverride(scenarioId: string): Promise<boolean> {
    const row = await this.prisma.emailMessage.findFirst({ where: { scenarioId }, select: { scenarioId: true } });
    return row !== null;
  }

  async save(message: EmailMessage): Promise<void> {
    const props = message.toProps();
    await this.prisma.emailMessage.upsert({
      where: { scenarioId_locale: { scenarioId: props.scenarioId, locale: props.locale } },
      create: { scenarioId: props.scenarioId, locale: props.locale, subject: props.subject, bodyHtml: props.bodyHtml, ctaLabel: props.ctaLabel },
      update: { subject: props.subject, bodyHtml: props.bodyHtml, ctaLabel: props.ctaLabel },
    });
  }

  async delete(scenarioId: string, locale: string): Promise<void> {
    await this.prisma.emailMessage.deleteMany({ where: { scenarioId, locale } });
  }
}
```

### `persistence.module.ts` (modificar)
Adicionar os dois novos providers e exports:
```typescript
{ provide: EMAIL_SCENARIO_REPOSITORY, useClass: PrismaEmailScenarioRepository },
{ provide: EMAIL_MESSAGE_REPOSITORY, useClass: PrismaEmailMessageRepository },
```

**Pronto quando:**
- [ ] Repositórios implementam as interfaces sem erros de TypeScript
- [ ] `PersistenceModule` exporta os dois novos tokens

**Gate:** `pnpm --filter api-app typecheck`

---

## T05 — Application: 7 Use Cases `[após T02, junto com T06]`

**Status:** `[ ]`

**O que:** Implementar os 7 use cases da feature.

**Onde:** `apps/api-app/src/application/email-template/`

**Depende de:** T02 (entities + repository interfaces), T03 (SCENARIO_DEFAULTS)

**Reutiliza:** Padrão de `initiate-upload.usecase.ts` (`@Injectable`, `@Inject(Symbol)`, Input/Output interfaces, método `execute()`)

**Arquivos a criar:**

### `list-scenarios.usecase.ts`
```typescript
export interface ListScenariosOutput {
  id: string; label: string; section: EmailSection;
  applicableProfiles: EmailProfile[]; paused: boolean;
  isCustom: boolean; hasOverride: boolean;
}

// Para cada scenario: hasOverride = await messageRepo.hasAnyOverride(scenario.id)
// (N+1 aceitável para ~30 itens; otimizar com JOIN se necessário futuramente)
```

### `create-scenario.usecase.ts`
```typescript
// 1. Valida ID e section via EmailScenario.create() (lança ScenarioIdInvalidError)
// 2. Verifica existsById — lança ScenarioIdTakenError se já existe (inclui deletedAt não-null)
// 3. Persiste via scenarioRepo.save()
```

**Nota:** `existsById` deve verificar registros soft-deleted também (chamar sem filtro de `deletedAt`). Implementar `findByIdIncludingDeleted` no repo ou checar `findById` + consulta adicional. Alternativa: usar apenas `existsById` sem filtro.

### `update-scenario.usecase.ts`
```typescript
// 1. findById (sem deletedAt) → lança ScenarioNotFoundError se null
// 2. scenario.pause() ou scenario.resume() conforme input.paused
// 3. scenarioRepo.save(scenario)
```

### `delete-scenario.usecase.ts`
```typescript
// 1. findById → lança ScenarioNotFoundError se null
// 2. Se isCustom: scenarioRepo.delete(id)
// 3. Se !isCustom: scenario.softDelete() + scenarioRepo.save(scenario)
```

### `get-message.usecase.ts`
```typescript
import { SCENARIO_DEFAULTS } from '../../../prisma/seed';

// 1. Valida locale — lança LocaleInvalidError se inválido
// 2. findById → lança ScenarioNotFoundError se null ou deletedAt não-null
// 3. messageRepo.findByScenarioAndLocale()
// 4. Se encontrou: retorna com isDefault: false
// 5. Se não: retorna SCENARIO_DEFAULTS[scenarioId]?.[locale] com isDefault: true
//    Se default também não existe: lança ScenarioNotFoundError (locale sem default)
```

### `upsert-message.usecase.ts`
```typescript
// 1. Valida locale — lança LocaleInvalidError
// 2. findById → lança ScenarioNotFoundError se null ou deleted
// 3. EmailMessage.create() com os dados
// 4. messageRepo.save(message)
```

### `reset-message.usecase.ts`
```typescript
// 1. findById → lança ScenarioNotFoundError se null ou deleted
// 2. Valida locale — lança LocaleInvalidError
// 3. messageRepo.delete(scenarioId, locale) — idempotente (deleteMany não lança se não existe)
```

### `index.ts`
Re-exportar todos os use cases.

**Pronto quando:**
- [ ] 7 use cases criados e compilam sem erros
- [ ] Lógica de cada use case alinhada com os ACs do spec

**Gate:** `pnpm --filter api-app typecheck`

---

## T06 — Unit Tests `[junto com T05]`

**Status:** `[x]`

**O que:** Testes unitários para os 7 use cases com repositórios in-memory inline nos arquivos `.spec.ts`.

**Onde:** `apps/api-app/src/application/email-template/*.spec.ts`

**Depende de:** T02 (interfaces de repositório para criar in-memory fakes)

**Cobertura por use case (ETM-T01 a ETM-T07):**

| Use Case | Happy Path | Erros |
|----------|-----------|-------|
| `ListScenariosUseCase` | retorna lista sem deletados; `hasOverride: true` quando há mensagem | — |
| `CreateScenarioUseCase` | cria custom com ID válido | ID inválido (regex); ID já existe (ativo e soft-deleted) |
| `UpdateScenarioUseCase` | pause e resume | cenário não encontrado |
| `DeleteScenarioUseCase` | soft-delete (estático); hard-delete (custom) | cenário não encontrado |
| `GetMessageUseCase` | retorna override; retorna default (isDefault: true) | locale inválido; cenário não encontrado |
| `UpsertMessageUseCase` | salva override | cenário não encontrado; locale inválido |
| `ResetMessageUseCase` | deleta override; idempotente sem override | cenário não encontrado; locale inválido |

**Pronto quando:**
- [x] Todos os 7 arquivos `.spec.ts` criados
- [x] Todos os testes passam (`pnpm --filter api-app test`)

**Gate:** `pnpm --filter api-app test`

---

## T07 — Presentation: Controller + Module + Wiring `[após T04+T05]`

**Status:** `[ ]`

**O que:** DTOs Zod, controller REST, módulo NestJS e registro no `AppModule`.

**Onde:** `apps/api-app/src/presentation/email-templates/`

**Depende de:** T04 (PersistenceModule), T05 (use cases)

**Reutiliza:** Padrão de `uploads.controller.ts` e `uploads.module.ts`

**Arquivos a criar:**

### `dto/create-scenario.dto.ts`
```typescript
export const CreateScenarioSchema = z.object({
  id: z.string().regex(/^[a-z0-9._-]+$/, 'ID deve conter apenas letras minúsculas, números, pontos, hífens e underscores').max(32),
  label: z.string().min(1).max(100),
  section: z.enum(['notifications', 'security', 'billing', 'template']),
  applicableProfiles: z.array(z.enum(['customer-admin', 'customer-member', 'mjv-admin', 'mjv-member'])).min(1),
});
```

### `dto/update-scenario.dto.ts`
```typescript
export const UpdateScenarioSchema = z.object({ paused: z.boolean() });
```

### `dto/upsert-message.dto.ts`
```typescript
export const UpsertMessageSchema = z.object({
  subject: z.string().min(1),
  bodyHtml: z.string().min(1),
  ctaLabel: z.string().min(1),
});
```

### `email-templates.controller.ts`
Rotas:
```
GET    /admin/email-scenarios          → listScenarios.execute()
POST   /admin/email-scenarios          → createScenario.execute()
PATCH  /admin/email-scenarios/:id      → updateScenario.execute()
DELETE /admin/email-scenarios/:id      → deleteScenario.execute()
GET    /admin/email-messages           → getMessage.execute() (query: scenario, locale)
PUT    /admin/email-messages           → upsertMessage.execute() (query: scenario, locale)
DELETE /admin/email-messages/:scenario/:locale → resetMessage.execute()
```

Validação: `Schema.safeParse(req.body)` → lança `ValidationError` se falhar.

### `email-templates.module.ts`
```typescript
@Module({
  imports: [PersistenceModule],
  controllers: [EmailTemplatesController],
  providers: [
    ListScenariosUseCase, CreateScenarioUseCase, UpdateScenarioUseCase, DeleteScenarioUseCase,
    GetMessageUseCase, UpsertMessageUseCase, ResetMessageUseCase,
  ],
})
```

### `app.module.ts` (modificar)
Adicionar `EmailTemplatesModule` ao array de `imports`.

**Pronto quando:**
- [ ] Controller registrado e acessível em `GET /admin/email-scenarios`
- [ ] `pnpm --filter api-app build` passa sem erros

**Gate:** `pnpm --filter api-app build && pnpm --filter api-app test`

---

## T08 — Frontend: Substituir localStorage por API `[após T07]`

**Status:** `[ ]`

**O que:** Conectar os hooks do frontend aos endpoints reais, removendo uso de `localStorage` para os 4 storage keys da feature.

**Onde:** `apps/web/src/features/settings/hooks/`

**Depende de:** T07 (endpoints funcionando)

**Arquivos a modificar:**

### `use-email-templates.ts`
Substituir:
- `readFromStorage()` → `GET /api/admin/email-messages?scenario=X&locale=Y`
- `writeToStorage()` em `setMessage` → `PUT /api/admin/email-messages?scenario=X&locale=Y`
- `resetMessage` (que deleta do localStorage) → `DELETE /api/admin/email-messages/:scenario/:locale`

Usar `useMutation` de `apps/web/src/hooks/use-mutation.ts` para operações de escrita.

### Overlay de cenários (arquivo que gerencia `paused[]`, `deleted[]`, `custom[]`)
Localizar o hook/arquivo que lê/escreve `aira:email-scenarios-overlay:v1` e substituir por:
- Pause/resume → `PATCH /api/admin/email-scenarios/:id`
- Delete → `DELETE /api/admin/email-scenarios/:id`
- Create custom → `POST /api/admin/email-scenarios`
- List (com status) → `GET /api/admin/email-scenarios`

### Template de convite (`aira:invite-template:v5`)
Os cenários de section `template` (1.1, 1.2, 1.3) seguem o mesmo padrão de `email-messages`. Substituir o storage por chamadas aos mesmos endpoints.

**Pronto quando:**
- [ ] Nenhuma referência a `aira:email-messages:v5`, `aira:email-scenarios-overlay:v1` ou `aira:invite-template:v5` em código de produção
- [ ] Editar uma mensagem na UI e recarregar a página → dado persiste
- [ ] Pausar um cenário na UI → dado persiste após refresh

**Gate:** Inspeção manual de Network tab no browser — operações de save/pause devem mostrar chamadas HTTP, não apenas localStorage.

---

## T09 — Integration Tests: Controller HTTP `[após T07]`

**Status:** `[x]`

**O que:** Testes de integração que exercem a stack completa (HTTP → Controller → Use Case → Prisma → PostgreSQL de teste) para os 13 cenários ETM-IT01 a ETM-IT13.

**Onde:**
```
apps/api-app/
├── jest.integration.config.ts
├── test/integration/
│   ├── setup.ts
│   ├── teardown.ts
│   ├── helpers/app-factory.ts
│   └── email-templates/
│       ├── email-scenarios.spec.ts
│       └── email-messages.spec.ts
```

**Depende de:** T07 (controller + módulo registrado)

**Implementar:**

### 1. `jest.integration.config.ts`
```typescript
import type { Config } from 'jest';
const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: 'test/integration/.*\\.spec\\.ts$',
  transform: { '^.+\\.(t|j)s$': 'ts-jest' },
  testEnvironment: 'node',
  globalSetup: './test/integration/setup.ts',
  globalTeardown: './test/integration/teardown.ts',
};
export default config;
```

### 2. Adicionar script ao `package.json`
```json
"test:integration": "jest --config jest.integration.config.ts --runInBand"
```

### 3. `test/integration/setup.ts`
- Aponta `DATABASE_URL` para banco de teste (ex: `aira_test`)
- Executa `prisma migrate deploy` no banco de teste
- Executa seed dos cenários estáticos

### 4. `test/integration/helpers/app-factory.ts`
- Cria `NestApplication` via `Test.createTestingModule({ imports: [AppModule] })`
- Aplica global prefix `api` e middlewares idênticos ao `main.ts`

### 5. Auth nos testes
- Verificar se o guard MJV-admin pode ser desabilitado em `NODE_ENV=test` OU
- Usar override do módulo para substituir o guard por um `MockMjvAdminGuard` que sempre retorna `true`
- Registrar decisão em `STATE.md`

### 6. Cobertura por arquivo

**`email-scenarios.spec.ts`** (ETM-IT01 a ETM-IT08):
- `GET /api/admin/email-scenarios` → 200 com lista de cenários seed (ETM-IT01)
- `POST /api/admin/email-scenarios` com payload válido → 201 (ETM-IT02)
- `POST /api/admin/email-scenarios` com ID inválido → 422 `SCENARIO_ID_INVALID` (ETM-IT03)
- `POST /api/admin/email-scenarios` com ID duplicado → 422 `SCENARIO_ID_TAKEN` (ETM-IT04)
- `PATCH /api/admin/email-scenarios/:id` com `paused: true` → 200 (ETM-IT05)
- `PATCH /api/admin/email-scenarios/:id` inexistente → 404 (ETM-IT06)
- `DELETE /api/admin/email-scenarios/:id` estático → 204, cenário não aparece em GET (ETM-IT07)
- `DELETE /api/admin/email-scenarios/:id` custom → 204, hard-delete (ETM-IT08)

**`email-messages.spec.ts`** (ETM-IT09 a ETM-IT13):
- `GET /api/admin/email-messages?scenario=X&locale=Y` com override → `isDefault: false` (ETM-IT09)
- `GET /api/admin/email-messages?scenario=X&locale=Y` sem override → `isDefault: true` (ETM-IT10)
- `PUT /api/admin/email-messages?scenario=X&locale=Y` → 200, persiste (ETM-IT11)
- `DELETE /api/admin/email-messages/:scenario/:locale` com override → 204 (ETM-IT12)
- `DELETE /api/admin/email-messages/:scenario/:locale` sem override → 204, idempotente (ETM-IT13)

**Pronto quando:**
- [x] `jest.integration.config.ts` configurado
- [x] `test:integration` script no `package.json`
- [x] `setup.ts` migra e faz seed no banco de teste
- [x] Todos os 13 casos ETM-IT01 a ETM-IT13 cobertos e passando
- [x] Decisão sobre auth nos testes registrada em `STATE.md` (D-ETM-02)

**Nota:** ETM-IT03 retorna `VALIDATION_ERROR` (não `SCENARIO_ID_INVALID`) — o DTO Zod valida antes do domínio. Registrado em STATE.md como D-ETM-01.

**Gate:** `pnpm --filter api-app test:integration` ✓

---

## Ordem de Execução Recomendada

```
Fase 1 [paralelo]: T01 + T02
Fase 2 [paralelo]: T03 + T04 + T05+T06 (use cases com testes escritos junto)
Fase 3 [sequencial]: T07
Fase 4 [paralelo]: T08 + T09
```

## Gate Final

```bash
pnpm --filter api-app prisma migrate dev --name add-email-templates
pnpm --filter api-app prisma db seed
pnpm --filter api-app test              # unit tests — todos passando
pnpm --filter api-app test:integration  # integration tests — todos passando
pnpm --filter api-app build             # zero erros de compilação
```

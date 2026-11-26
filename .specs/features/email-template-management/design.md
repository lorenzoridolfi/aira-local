# Email Template Management — Design

## Decisões Arquiteturais

### D1 — Templates são globais (sem `tenantId`)
Emails são administrados por MJV-admin e não pertencem a nenhum tenant. As queries em `EmailScenario` e `EmailMessage` são diretas no Prisma Client — sem `prisma.withTenant()`. Nenhum `tenantId` nas entidades ou repositórios.

### D2 — Defaults em código, overrides no banco
- `EmailScenario` → banco (seed idempotente dos ~30 cenários estáticos + custom criados pelo admin)
- `EmailMessage` → banco **somente** quando há override do admin. O copy default dos cenários estáticos fica em `email-scenario-defaults.ts` (exportado junto com o seed)
- `GET /admin/email-messages?scenario=X&locale=Y`: busca override no banco → se não encontrar, retorna default do código com `isDefault: true`
- `DELETE /admin/email-messages/:scenario/:locale`: remove override → next GET retorna default

Essa abordagem evita duplicar ~90 registros de default no banco e torna o reset trivial (delete simples).

### D3 — Seed via `prisma db seed` com script TypeScript
Seed configurado em `package.json` da `api-app` como `"prisma": { "seed": "ts-node prisma/seed.ts" }`. Script faz `upsert` idempotente dos cenários estáticos. Roda com `pnpm --filter api-app prisma db seed`.

### D4 — Módulo independente `EmailTemplatesModule`
Novo módulo adicionado ao `app.module.ts`. Importa `PersistenceModule` (já existente, que provê `PrismaService`). Não há dependência de outros módulos de feature.

### D5 — Erros tipados específicos
Novos erros em `domain/errors/email-template-errors.ts` e adicionados ao `index.ts`.

---

## Estrutura de Arquivos

```
apps/api-app/
├── prisma/
│   ├── schema.prisma              ← MODIFY: adicionar EmailScenario + EmailMessage
│   └── seed.ts                   ← CREATE: seed dos ~30 cenários estáticos
│
└── src/
    ├── domain/
    │   ├── email-template/
    │   │   ├── email-scenario.entity.ts         ← CREATE
    │   │   ├── email-scenario.repository.ts     ← CREATE
    │   │   ├── email-message.entity.ts          ← CREATE
    │   │   ├── email-message.repository.ts      ← CREATE
    │   │   └── index.ts                         ← CREATE
    │   └── errors/
    │       ├── email-template-errors.ts         ← CREATE
    │       └── index.ts                         ← MODIFY: re-export email-template-errors
    │
    ├── application/
    │   └── email-template/
    │       ├── list-scenarios.usecase.ts        ← CREATE
    │       ├── create-scenario.usecase.ts       ← CREATE
    │       ├── update-scenario.usecase.ts       ← CREATE  (pause/resume)
    │       ├── delete-scenario.usecase.ts       ← CREATE
    │       ├── get-message.usecase.ts           ← CREATE
    │       ├── upsert-message.usecase.ts        ← CREATE
    │       ├── reset-message.usecase.ts         ← CREATE
    │       └── index.ts                         ← CREATE
    │
    ├── infrastructure/
    │   └── persistence/
    │       ├── prisma-email-scenario.repository.ts  ← CREATE
    │       ├── prisma-email-message.repository.ts   ← CREATE
    │       └── persistence.module.ts                ← MODIFY: adicionar providers
    │
    └── presentation/
        ├── email-templates/
        │   ├── email-templates.controller.ts    ← CREATE
        │   ├── email-templates.module.ts        ← CREATE
        │   └── dto/
        │       ├── create-scenario.dto.ts       ← CREATE
        │       ├── update-scenario.dto.ts       ← CREATE
        │       └── upsert-message.dto.ts        ← CREATE
        └── (app.module.ts)                      ← MODIFY: importar EmailTemplatesModule
```

---

## Prisma Schema

Adicionar ao final de `apps/api-app/prisma/schema.prisma`:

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

**Notas:**
- `EmailScenario.id` é string natural (ex: `auth.password.reset`), não UUID
- `EmailMessage` tem PK composta `(scenarioId, locale)`
- `onDelete: Cascade` — deletar cenário remove overrides associados

---

## Domain Layer

### EmailScenario Entity

```typescript
// domain/email-template/email-scenario.entity.ts

export type EmailSection = 'notifications' | 'security' | 'billing' | 'template';
export type EmailProfile = 'customer-admin' | 'customer-member' | 'mjv-admin' | 'mjv-member';

export interface EmailScenarioProps {
  id: string;
  label: string;
  section: EmailSection;
  applicableProfiles: EmailProfile[];
  paused: boolean;
  isCustom: boolean;
  deletedAt: Date | null;
}

const SCENARIO_ID_REGEX = /^[a-z0-9._-]+$/;
const MAX_ID_LENGTH = 32;

export class EmailScenario {
  private constructor(private props: EmailScenarioProps) {}

  static create(input: {
    id: string;
    label: string;
    section: EmailSection;
    applicableProfiles: EmailProfile[];
  }): EmailScenario {
    // validações de negócio em create()
  }

  static reconstitute(props: EmailScenarioProps): EmailScenario {
    return new EmailScenario(props);
  }

  pause(): void { /* muta paused = true */ }
  resume(): void { /* muta paused = false */ }
  softDelete(): void { /* muta deletedAt = new Date() */ }

  // getters: id, label, section, applicableProfiles, paused, isCustom, deletedAt
  toProps(): EmailScenarioProps { ... }
}
```

### EmailMessage Entity

```typescript
// domain/email-template/email-message.entity.ts

export type EmailLocale = 'pt-BR' | 'en' | 'es';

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

  static create(input: Omit<EmailMessageProps, 'updatedAt'>): EmailMessage { ... }
  static reconstitute(props: EmailMessageProps): EmailMessage { ... }

  // getters simples — sem lógica de negócio relevante nesta entidade
  toProps(): EmailMessageProps { ... }
}
```

### Repository Interfaces

```typescript
// domain/email-template/email-scenario.repository.ts
export interface EmailScenarioRepository {
  findAll(): Promise<EmailScenario[]>;              // exclui deletedAt não-null
  findById(id: string): Promise<EmailScenario | null>;
  existsById(id: string): Promise<boolean>;
  save(scenario: EmailScenario): Promise<void>;
  delete(id: string): Promise<void>;               // hard-delete (custom)
}
export const EMAIL_SCENARIO_REPOSITORY = Symbol('EmailScenarioRepository');

// domain/email-template/email-message.repository.ts
export interface EmailMessageRepository {
  findByScenarioAndLocale(scenarioId: string, locale: string): Promise<EmailMessage | null>;
  hasAnyOverride(scenarioId: string): Promise<boolean>;  // para hasOverride no list
  save(message: EmailMessage): Promise<void>;
  delete(scenarioId: string, locale: string): Promise<void>;
}
export const EMAIL_MESSAGE_REPOSITORY = Symbol('EmailMessageRepository');
```

### Erros de Domínio

```typescript
// domain/errors/email-template-errors.ts
export class ScenarioNotFoundError extends DomainError {
  readonly code = 'SCENARIO_NOT_FOUND';
  readonly httpStatus = 404;
}

export class ScenarioIdInvalidError extends DomainError {
  readonly code = 'SCENARIO_ID_INVALID';
  readonly httpStatus = 422;
}

export class ScenarioIdTakenError extends DomainError {
  readonly code = 'SCENARIO_ID_TAKEN';
  readonly httpStatus = 422;
}

export class LocaleInvalidError extends DomainError {
  readonly code = 'LOCALE_INVALID';
  readonly httpStatus = 422;
}
```

---

## Application Layer — Use Cases

### Assinaturas

```typescript
// list-scenarios.usecase.ts
interface ListScenariosOutput {
  id: string; label: string; section: EmailSection;
  applicableProfiles: EmailProfile[]; paused: boolean;
  isCustom: boolean; hasOverride: boolean;
}
execute(): Promise<ListScenariosOutput[]>

// create-scenario.usecase.ts
interface CreateScenarioInput { id: string; label: string; section: EmailSection; applicableProfiles: EmailProfile[] }
execute(input: CreateScenarioInput): Promise<{ id: string }>
// lança ScenarioIdInvalidError | ScenarioIdTakenError

// update-scenario.usecase.ts
interface UpdateScenarioInput { id: string; paused: boolean }
execute(input: UpdateScenarioInput): Promise<void>
// lança ScenarioNotFoundError

// delete-scenario.usecase.ts
interface DeleteScenarioInput { id: string }
execute(input: DeleteScenarioInput): Promise<void>
// soft-delete se isCustom=false; hard-delete se isCustom=true
// lança ScenarioNotFoundError

// get-message.usecase.ts
interface GetMessageInput { scenarioId: string; locale: string }
interface GetMessageOutput { scenarioId: string; locale: string; subject: string; bodyHtml: string; ctaLabel: string; isDefault: boolean }
execute(input: GetMessageInput): Promise<GetMessageOutput>
// retorna override ou default do SCENARIO_DEFAULTS; lança ScenarioNotFoundError | LocaleInvalidError

// upsert-message.usecase.ts
interface UpsertMessageInput { scenarioId: string; locale: string; subject: string; bodyHtml: string; ctaLabel: string }
execute(input: UpsertMessageInput): Promise<void>
// lança ScenarioNotFoundError | LocaleInvalidError

// reset-message.usecase.ts
interface ResetMessageInput { scenarioId: string; locale: string }
execute(input: ResetMessageInput): Promise<void>
// idempotente — retorna 204 mesmo sem override
// lança ScenarioNotFoundError
```

---

## Infrastructure Layer

### PrismaEmailScenarioRepository

- `findAll()`: `prisma.emailScenario.findMany({ where: { deletedAt: null } })`
- `findById()`: `prisma.emailScenario.findUnique({ where: { id } })`
- `existsById()`: `prisma.emailScenario.findFirst({ where: { id }, select: { id: true } }) !== null`
- `save()`: `prisma.emailScenario.upsert({ where: { id }, create: {...}, update: {...} })`
- `delete()`: `prisma.emailScenario.delete({ where: { id } })`

### PrismaEmailMessageRepository

- `findByScenarioAndLocale()`: `prisma.emailMessage.findUnique({ where: { scenarioId_locale: { scenarioId, locale } } })`
- `hasAnyOverride()`: `prisma.emailMessage.findFirst({ where: { scenarioId }, select: { scenarioId: true } }) !== null`
- `save()`: `prisma.emailMessage.upsert({ where: { scenarioId_locale: {...} }, create: {...}, update: {...} })`
- `delete()`: `prisma.emailMessage.deleteMany({ where: { scenarioId, locale } })` — `deleteMany` é idempotente (não lança se não existir)

### PersistenceModule (modificação)

Adicionar os dois novos providers e exports ao `persistence.module.ts` existente.

---

## Presentation Layer

### Controller — Rotas

```
GET    /admin/email-scenarios
POST   /admin/email-scenarios
PATCH  /admin/email-scenarios/:id
DELETE /admin/email-scenarios/:id
GET    /admin/email-messages            ?scenario=X&locale=Y
PUT    /admin/email-messages            ?scenario=X&locale=Y
DELETE /admin/email-messages/:scenario/:locale
```

### DTOs (Zod)

```typescript
// create-scenario.dto.ts
const VALID_SECTIONS = ['notifications', 'security', 'billing', 'template'] as const;
const VALID_PROFILES = ['customer-admin', 'customer-member', 'mjv-admin', 'mjv-member'] as const;

export const CreateScenarioSchema = z.object({
  id: z.string().regex(/^[a-z0-9._-]+$/).max(32),
  label: z.string().min(1).max(100),
  section: z.enum(VALID_SECTIONS),
  applicableProfiles: z.array(z.enum(VALID_PROFILES)).min(1),
});

// update-scenario.dto.ts
export const UpdateScenarioSchema = z.object({
  paused: z.boolean(),
});

// upsert-message.dto.ts
export const UpsertMessageSchema = z.object({
  subject: z.string().min(1),
  bodyHtml: z.string().min(1),
  ctaLabel: z.string().min(1),
});
```

### EmailTemplatesModule

```typescript
@Module({
  imports: [PersistenceModule],
  controllers: [EmailTemplatesController],
  providers: [
    ListScenariosUseCase,
    CreateScenarioUseCase,
    UpdateScenarioUseCase,
    DeleteScenarioUseCase,
    GetMessageUseCase,
    UpsertMessageUseCase,
    ResetMessageUseCase,
  ],
})
export class EmailTemplatesModule {}
```

---

## Seed

`apps/api-app/prisma/seed.ts` — script TypeScript executado via `prisma db seed`.

```typescript
// Exporta SCENARIO_CATALOG (array com todos os cenários estáticos) e
// SCENARIO_DEFAULTS (mapa scenarioId → locale → { subject, bodyHtml, ctaLabel })
// Esses dados são importados pelo GetMessageUseCase para retornar defaults sem bater no banco

async function main() {
  for (const scenario of SCENARIO_CATALOG) {
    await prisma.emailScenario.upsert({
      where: { id: scenario.id },
      create: scenario,
      update: { label: scenario.label, section: scenario.section, applicableProfiles: scenario.applicableProfiles },
    });
  }
}
```

`package.json` da `api-app`:
```json
"prisma": {
  "seed": "ts-node --transpile-only prisma/seed.ts"
}
```

**SCENARIO_DEFAULTS** é importado pelo `GetMessageUseCase` em runtime. Não vai para o banco — é o fallback de código.

---

## Frontend — Integração

Arquivos a modificar em `apps/web/src/features/settings/hooks/`:

- `use-email-templates.ts` — substituir `localStorage` (`aira:email-messages:v5`) por chamadas a `GET /admin/email-messages` e `PUT /admin/email-messages`
- `use-email-scenarios.ts` (se existir) ou padrão similar — substituir overlay localStorage por `GET/PATCH/DELETE /admin/email-scenarios`

Padrão de chamada (reutilizar `useMutation` de `apps/web/src/hooks/use-mutation.ts`):

```typescript
// Exemplo: salvar mensagem
const saveMutation = useMutation({
  mutationFn: (data) => fetch(`/api/admin/email-messages?scenario=${scenarioId}&locale=${locale}`, {
    method: 'PUT', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' },
  }),
  successMessage: 'Salvo com sucesso',
});
```

---

## Testes

### Unitários (por use case, com repositórios in-memory)

Para cada use case, criar repositórios in-memory inline no arquivo `.spec.ts` implementando as interfaces de domínio.

Cobertura obrigatória:
- `ListScenariosUseCase`: retorna só não-deletados; `hasOverride` correto
- `CreateScenarioUseCase`: happy path; ID inválido; ID duplicado (ativo e soft-deleted)
- `UpdateScenarioUseCase`: happy path; cenário não encontrado
- `DeleteScenarioUseCase`: soft-delete para estático; hard-delete para custom; não encontrado
- `GetMessageUseCase`: retorna override; retorna default quando sem override; locale inválido; cenário não encontrado
- `UpsertMessageUseCase`: happy path; cenário não encontrado; locale inválido
- `ResetMessageUseCase`: com override; sem override (idempotente); cenário não encontrado

**Localização:** `src/application/email-template/*.spec.ts`  
**Comando:** `pnpm --filter api-app test`

---

### Integração (HTTP controller + banco real)

Testes que exercem a stack completa: HTTP → Controller → Use Case → Repositório Prisma → PostgreSQL de teste.

#### Setup

**Banco de teste:** `DATABASE_URL` com banco separado (`aira_test`). Antes de cada suite: `prisma migrate deploy` + seed dos cenários estáticos. Após cada teste: cleanup via `prisma.$transaction` revertendo os dados inseridos.

**Configuração Jest:** projeto separado em `jest.integration.config.ts` apontando para `test/integration/**/*.spec.ts`. Adicionar script `"test:integration"` no `package.json`.

```typescript
// jest.integration.config.ts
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

**Estrutura de arquivos:**

```
apps/api-app/
├── test/
│   └── integration/
│       ├── setup.ts                          ← migrate deploy + seed
│       ├── teardown.ts                       ← drop test data
│       ├── helpers/
│       │   └── app-factory.ts               ← NestJS app para testes
│       └── email-templates/
│           ├── email-scenarios.spec.ts      ← testes dos endpoints de cenários
│           └── email-messages.spec.ts       ← testes dos endpoints de mensagens
└── jest.integration.config.ts
```

#### app-factory.ts

```typescript
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AppModule } from '../../src/app.module';

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
  return app;
}
```

#### Padrão de teste (SuperTest)

```typescript
import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { createTestApp } from '../helpers/app-factory';

describe('GET /admin/email-scenarios', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('retorna 200 com lista de cenários seed', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/admin/email-scenarios')
      .set('Authorization', `Bearer ${MJV_ADMIN_TOKEN}`)
      .expect(200);

    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeGreaterThan(0);
    expect(response.body[0]).toMatchObject({
      id: expect.any(String),
      label: expect.any(String),
      section: expect.stringMatching(/notifications|security|billing|template/),
      paused: expect.any(Boolean),
      isCustom: expect.any(Boolean),
      hasOverride: expect.any(Boolean),
    });
  });
});
```

#### Cobertura obrigatória

| Arquivo | Casos |
|---------|-------|
| `email-scenarios.spec.ts` | ETM-IT01 a ETM-IT08 (list, create, patch, delete) |
| `email-messages.spec.ts` | ETM-IT09 a ETM-IT13 (get, put, delete) |

#### Auth nos testes de integração

Usar token JWT fixo de um usuário MJV-admin de teste (gerado no `setup.ts` via Keycloak test realm, ou via `Authorization: Bearer <static-test-token>` se o guard for bypassável em `NODE_ENV=test`).

> **Decisão a tomar:** verificar se o guard MJV-admin pode ser desabilitado em ambiente de test (`APP_ENV=test`) ou se é necessário provisionar token real. Registrar decisão em `STATE.md` após implementação.

---

### Verificação Final

```bash
pnpm --filter api-app prisma migrate dev --name add-email-templates
pnpm --filter api-app prisma db seed
pnpm --filter api-app test                  # unit tests
pnpm --filter api-app test:integration      # integration tests
pnpm --filter api-app build
```

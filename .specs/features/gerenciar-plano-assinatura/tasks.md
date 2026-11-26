# Gerenciar Plano de Assinatura — Tasks

## Status Legend
- `[ ]` Pendente
- `[~]` Em andamento
- `[x]` Concluída
- `[!]` Bloqueada

## Dependências

```
T01 (schema) ─────────────────────────────────────────────────────────────┐
                                                                           ↓
T02 (domain) ──→ T03 (use cases + T04 unit tests) ──→ T05 (infra) ──→ T07 (presentation)
                                                                           ↑
T06 (AdminRoleGuard) ──────────────────────────────────────────────────────┘
                                                                           │
                                                                     T08 (frontend)
                                                                     T09 (integration tests)
```

`[P]` = pode rodar em paralelo com tarefas do mesmo nível

---

## T01 — Prisma Schema: model Plan `[P]`

**Status:** `[x]`

**O que:** Adicionar o model `Plan` ao schema Prisma e criar a migration.

**Onde:** `apps/api-app/prisma/schema.prisma`

**Depende de:** —

**Implementar:**

```prisma
model Plan {
  id           String   @id @default(uuid()) @db.Uuid
  name         String
  seats        Int
  tokens       Int
  storageGb    Int      @map("storage_gb")
  featureFlags String[] @map("feature_flags")
  trialDays    Int?     @map("trial_days")
  createdAt    DateTime @default(now()) @map("created_at")
  updatedAt    DateTime @updatedAt @map("updated_at")

  tenants      Tenant[]

  @@map("plans")
}
```

No model `Tenant` existente, adicionar a relação inversa (sem migration extra — faz junto):
```prisma
// Adicionar ao model Tenant:
planId     String?  @map("plan_id") @db.Uuid
plan       Plan?    @relation(fields: [planId], references: [id])
```

> Nota: Os campos `status` e `disabledAt` no `Tenant` são responsabilidade de US-001 (T01 lá). Coordenar para não conflitar migrations.

**Pronto quando:**
- [ ] `pnpm --filter api-app prisma migrate dev --name add-plans` executa sem erro
- [ ] `pnpm --filter api-app prisma generate` gera tipos atualizados com `Plan` e relação `Tenant.plan`

**Gate:** `pnpm --filter api-app prisma validate`

---

## T02 — Domain Layer: Plan `[P]`

**Status:** `[x]`

**O que:** Criar entidade `Plan`, interface de repositório e erros tipados.

**Onde:** `apps/api-app/src/domain/plan/`

**Depende de:** —

**Reutiliza:** Padrão de `domain/upload/upload.entity.ts` (private constructor, static create/reconstitute, getters, toProps)

**Arquivos a criar:**

### `domain/plan/plan.entity.ts`
Conforme spec em `design.md` — Plan entity com validação em `create()`.

### `domain/plan/plan.repository.ts`
```typescript
export interface PlanRepository {
  findAll(): Promise<Plan[]>;
  findById(id: string): Promise<Plan | null>;
  save(plan: Plan): Promise<void>;
}
export const PLAN_REPOSITORY = Symbol('PlanRepository');
```

### `domain/plan/plan.errors.ts`
```typescript
export class PlanNotFoundError extends DomainError {
  readonly code = 'PLAN_NOT_FOUND';
  readonly httpStatus = 404;
  constructor() { super('Plano não encontrado'); }
}
export class PlanNameRequiredError extends DomainError {
  readonly code = 'PLAN_NAME_REQUIRED';
  readonly httpStatus = 422;
  constructor() { super('Nome do plano é obrigatório'); }
}
export class PlanInvalidFieldError extends DomainError {
  readonly code = 'PLAN_INVALID_FIELD';
  readonly httpStatus = 422;
  constructor(message: string) { super(message); }
}
```

### `domain/plan/index.ts`
Re-exportar todos os símbolos, tipos e classes.

### `domain/errors/index.ts`
Adicionar: `export * from './plan-errors';` (se os erros forem colocados em `domain/errors/`).

**Pronto quando:**
- [ ] Arquivos criados sem erros de TypeScript
- [ ] `pnpm --filter api-app typecheck` passa

**Gate:** `pnpm --filter api-app typecheck`

---

## T03 — Application: Use Cases `[após T02, junto com T04]`

**Status:** `[x]`

**O que:** Implementar os 2 use cases de planos.

**Onde:** `apps/api-app/src/application/plan/`

**Depende de:** T02 (entities + repository interfaces)

**Reutiliza:** Padrão de `application/email-template/create-scenario.usecase.ts` (`@Injectable`, `@Inject(SYMBOL)`, Input/Output, método `execute()`)

**Arquivos a criar:**

### `create-plan.usecase.ts`
```typescript
// Input: { name, seats, tokens, storageGb, featureFlags?, trialDays? }
// 1. Plan.create(input) → lança erro de domínio se inválido
// 2. planRepo.save(plan)
// 3. return { id: plan.id }
```

### `list-plans.usecase.ts`
```typescript
// 1. planRepo.findAll()
// 2. return plans.map(p => p.toProps())
```

### `index.ts`
Re-exportar os 2 use cases.

**Pronto quando:**
- [ ] 2 use cases criados e compilam sem erros
- [ ] Lógica alinhada com ACs do spec

**Gate:** `pnpm --filter api-app typecheck`

---

## T04 — Unit Tests `[junto com T03]`

**Status:** `[x]`

**O que:** Testes unitários para os 2 use cases com repositórios in-memory inline.

**Onde:** `apps/api-app/src/application/plan/__tests__/`

**Depende de:** T02 (interfaces de repositório)

**Cobertura:**

| Use Case | Happy Path | Erros |
|---|---|---|
| `CreatePlanUseCase` | cria plano com todos os campos; cria plano trial | nome vazio; seats=0; tokens=0; storageGb=0 |
| `ListPlansUseCase` | retorna lista vazia; retorna lista com planos | — |

**Pronto quando:**
- [ ] Arquivos `.spec.ts` criados
- [ ] Todos os testes passam: `pnpm --filter api-app test`

**Gate:** `pnpm --filter api-app test`

---

## T05 — Infrastructure: PrismaPlanRepository `[após T01+T02]`

**Status:** `[x]`

**O que:** Implementar `PrismaPlanRepository` e registrar no `PersistenceModule`.

**Onde:** `apps/api-app/src/infrastructure/persistence/`

**Depende de:** T01 (Prisma types gerados), T02 (PlanRepository interface)

**Reutiliza:** Padrão de `prisma-email-scenario.repository.ts`

**Arquivos a criar/modificar:**

### `prisma-plan.repository.ts`
```typescript
@Injectable()
export class PrismaPlanRepository implements PlanRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<Plan[]> {
    const rows = await this.prisma.plan.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.map((r) => Plan.reconstitute({ ...r, trialDays: r.trialDays }));
  }

  async findById(id: string): Promise<Plan | null> {
    const row = await this.prisma.plan.findUnique({ where: { id } });
    return row ? Plan.reconstitute({ ...row }) : null;
  }

  async save(plan: Plan): Promise<void> {
    const props = plan.toProps();
    await this.prisma.plan.upsert({
      where: { id: props.id },
      create: { id: props.id, name: props.name, seats: props.seats, tokens: props.tokens, storageGb: props.storageGb, featureFlags: props.featureFlags, trialDays: props.trialDays },
      update: { name: props.name, seats: props.seats, tokens: props.tokens, storageGb: props.storageGb, featureFlags: props.featureFlags, trialDays: props.trialDays },
    });
  }
}
```

### `persistence.module.ts` (modificar)
Adicionar:
```typescript
{ provide: PLAN_REPOSITORY, useClass: PrismaPlanRepository },
// + exportar PLAN_REPOSITORY
```

**Pronto quando:**
- [ ] Repositório implementa a interface sem erros TS
- [ ] `PersistenceModule` exporta `PLAN_REPOSITORY`

**Gate:** `pnpm --filter api-app typecheck`

---

## T06 — AdminRoleGuard (compartilhado) `[P]`

**Status:** `[x]`

**O que:** Criar o guard NestJS que lê `X-App-Role` header (propagado pelo api-gateway) e protege todas as rotas `/admin/*`.

**Onde:** `apps/api-app/src/presentation/admin/guards/admin-role.guard.ts`

**Depende de:** —

**Implementar:**

```typescript
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class AdminRoleGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]) ?? ['mjv-admin'];

    const req = context.switchToHttp().getRequest();
    const appRole = req.headers['x-app-role'] as string | undefined;

    if (!requiredRoles.includes(appRole ?? '')) {
      throw new ForbiddenException('Acesso negado: perfil insuficiente');
    }
    return true;
  }
}
```

Criar também `apps/api-app/src/presentation/admin/guards/index.ts` re-exportando.

**Pronto quando:**
- [ ] Guard compila sem erros
- [ ] Testado manualmente: request sem `X-App-Role` retorna 403

**Gate:** `pnpm --filter api-app typecheck`

---

## T07 — Presentation: Controller + Module `[após T03+T05+T06]`

**Status:** `[x]`

**O que:** DTOs Zod, controller REST, módulo NestJS e registro no `AppModule`.

**Onde:** `apps/api-app/src/presentation/admin/plans/`

**Depende de:** T03 (use cases), T05 (PersistenceModule), T06 (AdminRoleGuard)

**Reutiliza:** Padrão de `presentation/email-templates/email-templates.module.ts`

**Arquivos a criar:**

### `dto/create-plan.dto.ts`
```typescript
export const CreatePlanSchema = z.object({
  name: z.string().min(1).max(100),
  seats: z.number().int().positive(),
  tokens: z.number().int().positive(),
  storageGb: z.number().int().positive(),
  featureFlags: z.array(z.string()).optional().default([]),
  trialDays: z.number().int().positive().optional(),
});
export type CreatePlanDto = z.infer<typeof CreatePlanSchema>;
```

### `plans.controller.ts`
```typescript
@Controller('admin/plans')
@UseGuards(AdminRoleGuard)
export class PlansController {
  @Get()
  @HttpCode(200)
  async list() { return this.listPlans.execute(); }

  @Post()
  @HttpCode(201)
  async create(@Req() req: Request) {
    const parsed = CreatePlanSchema.safeParse(req.body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    return this.createPlan.execute(parsed.data);
  }
}
```

### `plans.module.ts`
```typescript
@Module({
  imports: [PersistenceModule],
  controllers: [PlansController],
  providers: [CreatePlanUseCase, ListPlansUseCase],
})
export class PlansModule {}
```

### `app.module.ts` (modificar)
Adicionar `PlansModule` ao array de `imports`.

**Pronto quando:**
- [ ] `GET /admin/plans` retorna `[]` (banco vazio)
- [ ] `POST /admin/plans` com payload válido retorna 201 com `{ id }`
- [ ] `POST /admin/plans` sem `X-App-Role` retorna 403
- [ ] `pnpm --filter api-app build` passa sem erros

**Gate:** `pnpm --filter api-app build`

---

## T08 — Frontend: usePlans + PlansServicesPanel `[após T07]`

**Status:** `[x]`

**O que:** Substituir o mock de planos por chamadas à API real.

**Onde:** `apps/web/src/features/settings/`

**Depende de:** T07 (endpoints funcionando)

**Arquivos a criar/modificar:**

### `hooks/use-plans.ts` (criar)
```typescript
// GET /api/app/admin/plans → lista de planos
// POST /api/app/admin/plans → criar plano
// Usar apiFetch de apps/web/src/lib/api.ts
// Usar useMutation de apps/web/src/hooks/use-mutation.ts para criar
```

### `lib/plans-services-storage.ts` (modificar)
Substituir leitura/escrita de localStorage por chamadas ao hook `usePlans()`.

### `components/PlansServicesPanel.tsx` (modificar)
Substituir `usePlansMock()` (ou equivalente) por `usePlans()`.

**Pronto quando:**
- [ ] Criar plano na UI → plano aparece na lista após refresh
- [ ] Nenhuma escrita em localStorage para planos
- [ ] Console sem erros de rede relacionados a planos

**Gate:** Inspeção visual no browser — Network tab mostra `GET /api/app/admin/plans` ao abrir a aba de planos.

---

## T09 — Integration Tests `[após T07]`

**Status:** `[ ]` ⚠️ Requer banco de dados em execução (`docker compose up`)

**O que:** Testes de integração HTTP para os endpoints de planos.

**Onde:** `apps/api-app/test/integration/plans/`

**Depende de:** T07 (controller registrado)

**Reutiliza:** Setup de `test/integration/helpers/app-factory.ts` e `setup.ts` (criados em email-template-management)

**Cobertura:**

| ID | Cenário | Esperado |
|---|---|---|
| GPA-IT01 | `GET /admin/plans` sem planos → 200 `[]` | 200 |
| GPA-IT02 | `POST /admin/plans` com payload válido → 201 `{ id }` | 201 |
| GPA-IT03 | `POST /admin/plans` sem nome → 422 | 422 |
| GPA-IT04 | `POST /admin/plans` com `seats: 0` → 422 | 422 |
| GPA-IT05 | `POST /admin/plans` trial com `trialDays: 30` → 201, `isTrial: false` (campo no response) | 201 |
| GPA-IT06 | `GET /admin/plans` após criar → retorna plano criado | 200 com 1 item |
| GPA-IT07 | Request sem `X-App-Role` → 403 | 403 |

**Pronto quando:**
- [ ] Todos os 7 casos cobertos e passando

**Gate:** `pnpm --filter api-app test:integration`

---

## Ordem de Execução Recomendada

```
Fase 1 [paralelo]: T01 + T02 + T06
Fase 2 [paralelo]: T03+T04 + T05
Fase 3 [sequencial]: T07
Fase 4 [paralelo]: T08 + T09
```

## Gate Final

```bash
pnpm --filter api-app prisma migrate dev --name add-plans
pnpm --filter api-app test              # unit tests passando
pnpm --filter api-app test:integration  # integration tests passando
pnpm --filter api-app build             # zero erros de compilação
```

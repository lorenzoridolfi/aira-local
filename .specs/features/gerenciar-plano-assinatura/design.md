# Gerenciar Plano de Assinatura — Design

> **US-007** · Onda 1 · Depende de: — · Bloqueador para: US-001, US-003

## Decisões Arquiteturais

### D-GPA-01 — Modelo Plan como entidade independente
`Plan` é uma entidade própria (não embutida em `Tenant`). Cada `Tenant` terá um `planId?` FK apontando para `Plan`. Isso permite reutilizar planos em múltiplos clientes e gerenciar o catálogo de planos separadamente.

### D-GPA-02 — Feature flags do plano como array de strings
`featureFlags: String[]` no modelo Prisma (array nativo PostgreSQL). O catálogo de flags não é um enum no banco — é validado apenas na camada de aplicação/DTO. Isso permite adicionar novas flags sem migration de banco.

### D-GPA-03 — Trial como campo `trialDays` no modelo Plan
`trialDays: Int?` — se preenchido, o plano é do tipo trial com prazo em dias. O cálculo de expiração (`assignedAt + trialDays`) é responsabilidade do contexto de Conta do Cliente (US-001), não do domínio de Plan.

### D-GPA-04 — Proteção de rotas admin via header X-App-Role
O api-gateway já valida o JWT Keycloak e propaga `X-App-Role` como header para o api-app (`apps/api-gateway/src/plugins/tenant-context.ts`). O api-app cria um `AdminRoleGuard` NestJS que lê `X-App-Role` do request e rejeita com 403 se o papel não for `mjv-admin`. **Este guard é compartilhado por todas as features admin (US-001 a US-009).**

### D-GPA-05 — Sem edição ou exclusão de plano no MVP
O backlog (US-007) não especifica edição nem exclusão de planos. Somente criação e listagem fazem parte deste escopo. A associação de plano a cliente fica em US-001.

---

## Estrutura de Arquivos

```
api-app:
  prisma/schema.prisma                          → adicionar model Plan
  src/
    domain/
      plan/
        plan.entity.ts                          → Plan entity
        plan.repository.ts                      → PlanRepository interface + token
        plan.errors.ts                          → PlanErrors
        index.ts
      errors/
        plan-errors.ts                          → re-exportar de domain/plan/
    application/
      plan/
        create-plan.usecase.ts
        list-plans.usecase.ts
        index.ts
    infrastructure/
      persistence/
        prisma-plan.repository.ts               → PrismaPlanRepository
        persistence.module.ts                   → adicionar Plan
    presentation/
      admin/
        guards/
          admin-role.guard.ts                   → NOVO — lê X-App-Role
        plans/
          plans.controller.ts
          plans.module.ts
          dto/
            create-plan.dto.ts
      
apps/web:
  src/features/settings/
    hooks/
      use-plans.ts                              → NOVO — hook de planos via API
    lib/
      plans-services-storage.ts                → substituir mock por chamadas API
    components/
      PlansServicesPanel.tsx                    → conectar a usePlans()
```

---

## Modelo Prisma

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

No modelo `Tenant` existente, adicionar (implementado em US-001):
```prisma
planId     String?  @map("plan_id") @db.Uuid
plan       Plan?    @relation(fields: [planId], references: [id])
```

---

## Domain Layer

### `plan.entity.ts`

```typescript
export interface PlanProps {
  id: string;
  name: string;
  seats: number;
  tokens: number;
  storageGb: number;
  featureFlags: string[];
  trialDays: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export class Plan {
  private constructor(private props: PlanProps) {}

  static create(input: {
    name: string;
    seats: number;
    tokens: number;
    storageGb: number;
    featureFlags?: string[];
    trialDays?: number;
  }): Plan {
    if (!input.name || input.name.trim().length === 0) throw new PlanNameRequiredError();
    if (input.seats <= 0) throw new PlanInvalidFieldError('seats deve ser > 0');
    if (input.tokens <= 0) throw new PlanInvalidFieldError('tokens deve ser > 0');
    if (input.storageGb <= 0) throw new PlanInvalidFieldError('storageGb deve ser > 0');
    if (input.trialDays !== undefined && input.trialDays <= 0)
      throw new PlanInvalidFieldError('trialDays deve ser > 0');

    return new Plan({
      id: crypto.randomUUID(),
      name: input.name.trim(),
      seats: input.seats,
      tokens: input.tokens,
      storageGb: input.storageGb,
      featureFlags: input.featureFlags ?? [],
      trialDays: input.trialDays ?? null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  static reconstitute(props: PlanProps): Plan {
    return new Plan(props);
  }

  get id() { return this.props.id; }
  get name() { return this.props.name; }
  get seats() { return this.props.seats; }
  get tokens() { return this.props.tokens; }
  get storageGb() { return this.props.storageGb; }
  get featureFlags() { return [...this.props.featureFlags]; }
  get trialDays() { return this.props.trialDays; }
  get isTrial() { return this.props.trialDays !== null; }

  toProps(): PlanProps { return { ...this.props, featureFlags: [...this.props.featureFlags] }; }
}
```

### `plan.repository.ts`

```typescript
export interface PlanRepository {
  findAll(): Promise<Plan[]>;
  findById(id: string): Promise<Plan | null>;
  save(plan: Plan): Promise<void>;
}
export const PLAN_REPOSITORY = Symbol('PlanRepository');
```

### Erros de domínio

```typescript
export class PlanNotFoundError extends DomainError {
  readonly code = 'PLAN_NOT_FOUND';
  readonly httpStatus = 404;
}
export class PlanNameRequiredError extends DomainError {
  readonly code = 'PLAN_NAME_REQUIRED';
  readonly httpStatus = 422;
}
export class PlanInvalidFieldError extends DomainError {
  readonly code = 'PLAN_INVALID_FIELD';
  readonly httpStatus = 422;
}
```

---

## Application Layer

### `create-plan.usecase.ts`

Input: `{ name, seats, tokens, storageGb, featureFlags?, trialDays? }`  
Output: `{ id: string }`

1. `Plan.create(input)` — lança erro de domínio se inválido
2. `planRepo.save(plan)`
3. Retorna `{ id: plan.id }`

### `list-plans.usecase.ts`

Output: `PlanProps[]`

1. `planRepo.findAll()` — retorna lista de planos

---

## AdminRoleGuard (compartilhado)

```typescript
// src/presentation/admin/guards/admin-role.guard.ts
@Injectable()
export class AdminRoleGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.get<string[]>('roles', context.getHandler())
      ?? ['mjv-admin'];
    const req = context.switchToHttp().getRequest<Request>();
    const appRole = req.headers['x-app-role'] as string | undefined;
    return requiredRoles.includes(appRole ?? '');
  }
}
```

Aplicar via `@UseGuards(AdminRoleGuard)` no controller.

---

## Presentation Layer

### API

```
GET  /admin/plans      → lista todos os planos
POST /admin/plans      → cria plano
```

### DTOs (Zod)

```typescript
export const CreatePlanSchema = z.object({
  name: z.string().min(1).max(100),
  seats: z.number().int().positive(),
  tokens: z.number().int().positive(),
  storageGb: z.number().int().positive(),
  featureFlags: z.array(z.string()).optional().default([]),
  trialDays: z.number().int().positive().optional(),
});
```

### Response

```json
// GET /admin/plans → 200
[{
  "id": "uuid",
  "name": "Starter",
  "seats": 5,
  "tokens": 10000,
  "storageGb": 10,
  "featureFlags": ["personas", "research"],
  "trialDays": null,
  "isTrial": false
}]

// POST /admin/plans → 201
{ "id": "uuid" }
```

---

## Frontend

### `use-plans.ts`

```typescript
export function usePlans() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<Plan[]>('/api/app/admin/plans', { token })
      .then(setPlans)
      .finally(() => setLoading(false));
  }, []);

  const createPlan = useMutation({
    mutationFn: (data) => apiFetch('/api/app/admin/plans', { method: 'POST', body: data, token }),
    onSuccess: () => refetch(),
  });

  return { plans, loading, createPlan };
}
```

`PlansServicesPanel.tsx` substitui `usePlansMock()` por `usePlans()`.

---

## Fluxo de Dados

```
[mjv-admin browser]
    → POST /admin/plans (X-App-Role: mjv-admin via Keycloak JWT no api-gateway)
    → api-gateway valida JWT, propaga X-App-Role
    → api-app AdminRoleGuard: verifica X-App-Role === 'mjv-admin'
    → PlansController → CreatePlanUseCase → Plan.create() → PlanRepository.save()
    → Prisma INSERT INTO plans
    → 201 { id }
```

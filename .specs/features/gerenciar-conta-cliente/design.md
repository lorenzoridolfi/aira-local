# Gerenciar Conta do Cliente — Design

> **US-001** · Onda 1 · Depende de: US-007 (Plan model) · Bloqueador para: US-002, US-003, US-004, US-005, US-006

## Decisões Arquiteturais

### D-GCC-01 — Tenant existente = Conta do Cliente
O modelo `Tenant` já existe no schema Prisma com `id`, `name`, `slug`, `users[]`, `workspaces[]`. Ele mapeia diretamente para "Conta do Cliente". Vamos estender o `Tenant` com campos administrativos (`status`, `planId`, `disabledAt`) em vez de criar um modelo separado. O domínio da feature usa `CustomerAccount` como nome da entidade (mais expressivo que `Tenant` no contexto admin).

### D-GCC-02 — Desabilitação em cascata via use case, não trigger de banco
`DisableCustomerUseCase` desabilita o `Tenant` e também desabilita todos os `User` associados na mesma transação Prisma (`$transaction`). Não usamos cascade no banco nem evento de domínio — a cascata explícita no use case é mais legível e testável.

### D-GCC-03 — Status da conta como campo String no Tenant
`status: String @default("trial")` — valores possíveis: `'trial' | 'active' | 'disabled'`. Optamos por `String` (não enum Postgres) para evitar migration custosa ao adicionar novos estados futuramente. Validado na camada de domínio via union type TypeScript.

### D-GCC-04 — Slug gerado automaticamente a partir do nome
Ao criar uma conta, o `slug` é gerado automaticamente a partir do `name` (lowercase, trim, replace espaços por hífens, remover caracteres especiais). Se o slug gerado já existir, o use case aplica sufixo numérico sequencial. Sem exposição do slug na API de criação.

### D-GCC-05 — Auth via AdminRoleGuard (criado em US-007)
Reutiliza o `AdminRoleGuard` definido em US-007 (`presentation/admin/guards/admin-role.guard.ts`). Todos os endpoints de `/admin/customers` exigem `mjv-admin`.

### D-GCC-06 — Criação de conta não dispara Keycloak
Criar uma Conta do Cliente = inserir um `Tenant` no banco. O Keycloak não tem representação por tenant (single realm `aira`). Membros do cliente são criados/convidados separadamente (US-002).

### D-GCC-07 — Edição cadastral via `UpdateCustomerUseCase` + endereço como JSONB
A edição cadastral (`PATCH /admin/customers/:id`) é um caso de uso dedicado (`UpdateCustomerUseCase`) que carrega o `CustomerAccount`, aplica `updateDetails(input)` (merge parcial — só sobrescreve campos definidos) e persiste. O **endereço** é gravado como **JSONB** (`address Json?`) no Tenant — shape `{ cep, street, number, complement, district, city, state }` — em vez de tabela ou colunas separadas, porque é um value object sempre lido/escrito em bloco e sem necessidade de query por campo. Migration: `20260529005242_extend_tenant_identity_contact_address`.

### D-GCC-08 — Mapeamento de status backend (en) ↔ frontend (pt)
O backend usa `'trial' | 'active' | 'disabled'`; a UI usa `'trial' | 'ativo' | 'pausado'`. A conversão fica no `TenantsProvider` (`customerDtoToTenant`): `active→ativo`, `disabled→pausado`, `trial→trial`. Motivo: a convenção pt-BR já estava consolidada no frontend; mudar a UI seria mais invasivo (ver STATE D-ADM-03).

### D-GCC-09 — Criação persiste apenas `name` (gap conhecido)
O `POST /admin/customers` aceita **somente `name`** (`CreateCustomerSchema`); slug e status (`trial`) são derivados. O `CreateTenantModal` coleta identidade/contato/endereço/admin/plano/período, mas **só `name` é enviado na criação** — o restante depende de uma edição subsequente (`PATCH`) e da associação de plano. É uma dívida intencional do MVP: unificar "criar + cadastro completo" numa só chamada é refinamento pendente. Risco: um cliente recém-criado fica com cadastro incompleto até a primeira edição.

### D-GCC-10 — Estado de clientes/planos via Context Provider (dedup de fetch)
A lista de clientes e os planos são servidos por **React Context** (`TenantsProvider`, `PlansProvider`), não por hooks locais que refazem fetch. Os hooks `useTenants`/`usePlans` são apenas re-exports do `useContext`. Motivo: múltiplos componentes da página de settings consomem os mesmos dados; o provider único elimina fetches duplicados (problema corrigido nos commits 0cd19a5 / 3097f56). Atualizações são otimistas, com rollback + toast em falha.

### D-GCC-11 — Mudança de status (`pausado`) usa endpoint dedicado, separado da edição cadastral
No `EditTenantInfoModal`, alterar dados cadastrais chama `PATCH /admin/customers/:id`; transicionar para `pausado` chama o endpoint separado `PATCH /admin/customers/:id/disable` (idempotente, com cascata para membros — D-GCC-02). O modal **não** permite editar um cliente já `pausado` para outro status (reativação é fora de escopo nesta US — ver commit ac868db). Motivo: desabilitação tem efeito colateral em cascata e merece um endpoint explícito, não um campo no payload de update.

---

## Estrutura de Arquivos

```
api-app:
  prisma/schema.prisma              → extend Tenant: status, planId, disabledAt + Plan relation
  src/
    domain/
      customer/
        customer-account.entity.ts  → CustomerAccount (wraps Tenant)
        customer-account.repository.ts
        customer-account.errors.ts
        index.ts
    application/
      customer/
        create-customer.usecase.ts
        list-customers.usecase.ts
        assign-plan.usecase.ts
        disable-customer.usecase.ts
        update-customer.usecase.ts      → NOVO: edição cadastral (merge parcial)
        index.ts
    infrastructure/
      persistence/
        prisma-customer.repository.ts   → implementa CustomerAccountRepository (save grava campos cadastrais + address JSONB)
        persistence.module.ts           → adicionar Customer
    presentation/
      admin/
        customers/
          customers.controller.ts       → GET, POST, POST :id/plan, PATCH :id, PATCH :id/disable
          customers.module.ts           → provê UpdateCustomerUseCase
          dto/
            create-customer.dto.ts
            assign-plan.dto.ts
            update-customer.dto.ts       → NOVO: UpdateCustomerSchema (identidade/contato/endereço/admin)

apps/web:
  src/providers/
    TenantsProvider.tsx          → fonte única dos clientes; GET/POST/PATCH /admin/customers (D-GCC-10)
    PlansProvider.tsx            → fonte única dos planos; GET/POST/PATCH /admin/plans
  src/features/tenants/
    types.ts                     → Tenant, TenantAddress, CreateTenantInput, TenantUpdate
    hooks/
      use-tenants.ts             → re-export de useTenantsContext
    components/
      CreateTenantModal.tsx      → POST (envia só name hoje — D-GCC-09); autofill p/ homologação
      EditTenantInfoModal.tsx    → NOVO: PATCH :id (cadastro) + :id/disable (status); autofill
      TenantStatusActions.tsx    → pausar/reativar (disable)
      TenantSearchDialog.tsx     → command palette de busca
  src/features/settings/
    SettingsView.tsx             → composição; resolve ?tenantId= e drill-in
    components/SettingsAside.tsx → lista de clientes (grupo "Clientes") via TenantsProvider
    hooks/use-plans.ts           → re-export de usePlansContext
    hooks/use-settings-navigation.ts → query params (?tab, ?tenantId)
```

---

## Modelo Prisma (extensão do Tenant existente)

```prisma
model Tenant {
  id         String    @id @default(uuid()) @db.Uuid
  name       String
  slug       String    @unique
  status     String    @default("trial")           // 'trial' | 'active' | 'disabled'
  planId     String?   @map("plan_id") @db.Uuid
  disabledAt DateTime? @map("disabled_at")

  // Identidade (migration extend_tenant_identity_contact_address)
  legalName  String?   @map("legal_name")
  tradeName  String?   @map("trade_name")
  cnpj       String?   @map("cnpj")

  // Contato
  contactEmail String? @map("contact_email")
  phone        String? @map("phone")
  website      String? @map("website")

  // Endereço — JSONB { cep, street, number, complement, district, city, state }
  address    Json?     @map("address")

  // Admin responsável (denormalizado — snapshot do primeiro admin)
  firstAdminName  String? @map("first_admin_name")
  firstAdminEmail String? @map("first_admin_email")

  createdAt  DateTime  @default(now()) @map("created_at")
  updatedAt  DateTime  @updatedAt @map("updated_at")

  plan       Plan?     @relation(fields: [planId], references: [id])
  users      User[]
  workspaces Workspace[]

  @@map("tenants")
}
```

> Adicionar `tenants Tenant[]` à relação inversa no model `Plan` (criado em US-007).

Também precisamos adicionar campo `disabledAt` ao `User` para a desabilitação em cascata:
```prisma
model User {
  // ... campos existentes ...
  disabledAt DateTime? @map("disabled_at")   // novo campo
}
```

---

## Domain Layer

### `customer-account.entity.ts`

```typescript
export type CustomerStatus = 'trial' | 'active' | 'disabled';

export interface CustomerAddress {
  cep?: string; street?: string; number?: string; complement?: string;
  district?: string; city?: string; state?: string;
}

export interface CustomerAccountProps {
  id: string;
  name: string;
  slug: string;
  status: CustomerStatus;
  planId: string | null;
  disabledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  // Identidade
  legalName?: string | null;
  tradeName?: string | null;
  cnpj?: string | null;
  // Contato
  contactEmail?: string | null;
  phone?: string | null;
  website?: string | null;
  // Endereço (JSONB)
  address?: CustomerAddress | null;
  // Admin responsável (denormalizado)
  firstAdminName?: string | null;
  firstAdminEmail?: string | null;
  // Computados na listagem — não persistidos, populados pelo repositório
  memberCount?: number;
  seatsLimit?: number | null;
}

export class CustomerAccount {
  private constructor(private props: CustomerAccountProps) {}

  static create(input: { name: string }): CustomerAccount { /* slugify + status 'trial' */ }
  static reconstitute(props: CustomerAccountProps): CustomerAccount { /* ... */ }

  // Merge parcial: só sobrescreve campos !== undefined; valida name não-vazio se presente (D-GCC-07)
  updateDetails(input: Partial<{
    name: string; legalName: string | null; tradeName: string | null; cnpj: string | null;
    contactEmail: string | null; phone: string | null; website: string | null;
    address: CustomerAddress | null; firstAdminName: string | null; firstAdminEmail: string | null;
  }>): void { /* ... atualiza updatedAt ... */ }

  assignPlan(planId: string): void { /* planId + status='active' */ }
  disable(): void { /* status='disabled' + disabledAt=now */ }

  // Resolução de colisão de slug na criação (D-GCC-04)
  withSlugSuffix(suffix: number): CustomerAccount { /* reconstitute com slug-{suffix} */ }

  // getters: id, name, slug, status, planId, disabledAt, createdAt, updatedAt
  toProps(): CustomerAccountProps { return { ...this.props }; }
}
```

> `rename(name)` foi mantido como `@deprecated` → delega para `updateDetails({ name })`.

### `customer-account.repository.ts`

```typescript
export interface CustomerAccountRepository {
  findAll(): Promise<CustomerAccount[]>;
  findById(id: string): Promise<CustomerAccount | null>;
  existsBySlug(slug: string): Promise<boolean>;
  save(customer: CustomerAccount): Promise<void>;
  disableWithUsers(customerId: string): Promise<void>;  // transação: disable tenant + todos users
}
export const CUSTOMER_ACCOUNT_REPOSITORY = Symbol('CustomerAccountRepository');
```

### Erros de domínio

```typescript
export class CustomerNotFoundError extends DomainError {
  readonly code = 'CUSTOMER_NOT_FOUND';
  readonly httpStatus = 404;
}
export class CustomerNameRequiredError extends DomainError {
  readonly code = 'CUSTOMER_NAME_REQUIRED';
  readonly httpStatus = 422;
}
export class CustomerAlreadyDisabledError extends DomainError {
  readonly code = 'CUSTOMER_ALREADY_DISABLED';
  readonly httpStatus = 409;
}
export class PlanNotFoundError extends DomainError {  // re-export from plan domain
  readonly code = 'PLAN_NOT_FOUND';
  readonly httpStatus = 404;
}
```

---

## Application Layer

### `create-customer.usecase.ts`

Input: `{ name: string }`  
Output: `{ id: string; slug: string }`

1. `CustomerAccount.create({ name })` — lança `CustomerNameRequiredError` se inválido
2. Verifica slug único: `repo.existsBySlug(slug)` → se existir, aplica sufixo `-2`, `-3`...
3. `repo.save(customer)`
4. Retorna `{ id, slug }`

### `list-customers.usecase.ts`

Output: `Array<{ id, name, slug, status, planId, createdAt, ...campos cadastrais, memberCount, seatsLimit }>`

1. `repo.findAll()` — retorna lista. O repositório popula `memberCount` (contagem de `User` ativos do tenant) e `seatsLimit` (do plano associado) — campos computados, não colunas (ver entidade). Enriquecimento adicionado no commit df7f875.

### `update-customer.usecase.ts` (NOVO)

Input: `{ customerId, name?, legalName?, tradeName?, cnpj?, contactEmail?, phone?, website?, address?, firstAdminName?, firstAdminEmail? }` (todos opcionais exceto `customerId`)
Output: `CustomerAccountProps`

1. `repo.findById(customerId)` → lança `CustomerNotFoundError` se null
2. `customer.updateDetails(input)` — merge parcial (D-GCC-07)
3. `repo.save(customer)`
4. Retorna `customer.toProps()`

### `assign-plan.usecase.ts`

Input: `{ customerId: string; planId: string }`

1. `repo.findById(customerId)` → lança `CustomerNotFoundError` se null
2. `planRepo.findById(planId)` → lança `PlanNotFoundError` se null
3. `customer.assignPlan(planId)`
4. `repo.save(customer)`

### `disable-customer.usecase.ts`

Input: `{ customerId: string }`

1. `repo.findById(customerId)` → lança `CustomerNotFoundError` se null
2. Se `customer.status === 'disabled'`: operação idempotente (retorna sem erro)
3. `customer.disable()`
4. `repo.disableWithUsers(customerId)` — transação Prisma: atualiza `tenants.status = 'disabled'` + `tenants.disabled_at = now()` + `users.disabled_at = now()` WHERE `tenant_id = customerId`

---

## Infrastructure Layer

### `prisma-customer.repository.ts`

```typescript
@Injectable()
export class PrismaCustomerRepository implements CustomerAccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<CustomerAccount[]> {
    const rows = await this.prisma.tenant.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.map((r) => CustomerAccount.reconstitute({
      ...r,
      status: r.status as CustomerStatus,
      planId: r.planId,
      disabledAt: r.disabledAt,
    }));
  }

  async findById(id: string): Promise<CustomerAccount | null> {
    const row = await this.prisma.tenant.findUnique({ where: { id } });
    if (!row) return null;
    return CustomerAccount.reconstitute({ ...row, status: row.status as CustomerStatus, planId: row.planId, disabledAt: row.disabledAt });
  }

  async existsBySlug(slug: string): Promise<boolean> {
    const row = await this.prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
    return row !== null;
  }

  async save(customer: CustomerAccount): Promise<void> {
    const props = customer.toProps();
    await this.prisma.tenant.upsert({
      where: { id: props.id },
      create: { id: props.id, name: props.name, slug: props.slug, status: props.status },
      update: {
        name: props.name, status: props.status, planId: props.planId, disabledAt: props.disabledAt,
        // campos cadastrais
        legalName: props.legalName, tradeName: props.tradeName, cnpj: props.cnpj,
        contactEmail: props.contactEmail, phone: props.phone, website: props.website,
        firstAdminName: props.firstAdminName, firstAdminEmail: props.firstAdminEmail,
        // address é Json? — precisa de mapeamento explícito (ver STATE L-07)
        address:
          props.address === undefined ? undefined
          : props.address === null ? Prisma.JsonNull
          : (props.address as Prisma.InputJsonValue),
      },
    });
  }

  async disableWithUsers(customerId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.tenant.update({
        where: { id: customerId },
        data: { status: 'disabled', disabledAt: new Date() },
      }),
      this.prisma.user.updateMany({
        where: { tenantId: customerId },
        data: { disabledAt: new Date() },
      }),
    ]);
  }
}
```

---

## Presentation Layer

### API

```
GET   /admin/customers             → lista contas (com memberCount + seatsLimit + campos cadastrais)
POST  /admin/customers             → cria conta (só name — D-GCC-09)            → 201
POST  /admin/customers/:id/plan    → associa plano ao cliente                   → 200
PATCH /admin/customers/:id         → edita dados cadastrais (merge parcial)      → 200  [NOVO]
PATCH /admin/customers/:id/disable → desabilita cliente e membros (idempotente)  → 200
```

### DTOs (Zod)

```typescript
export const CreateCustomerSchema = z.object({
  name: z.string().min(1).max(200),
});

export const AssignPlanSchema = z.object({
  planId: z.string().uuid(),
});

// NOVO — todos os campos opcionais (atualização parcial)
const AddressSchema = z.object({
  cep: z.string().optional(), street: z.string().optional(), number: z.string().optional(),
  complement: z.string().optional(), district: z.string().optional(),
  city: z.string().optional(), state: z.string().optional(),
}).optional().nullable();

export const UpdateCustomerSchema = z.object({
  name: z.string().min(1, 'Nome obrigatório').optional(),
  legalName: z.string().nullable().optional(),
  tradeName: z.string().nullable().optional(),
  cnpj: z.string().nullable().optional(),
  contactEmail: z.string().email('E-mail inválido').nullable().optional(),
  phone: z.string().nullable().optional(),
  website: z.string().nullable().optional(),
  address: AddressSchema,
  firstAdminName: z.string().nullable().optional(),
  firstAdminEmail: z.string().email('E-mail do admin inválido').nullable().optional(),
});
```

### Responses

```json
// GET /admin/customers → 200
[{
  "id": "uuid",
  "name": "Acme Corp",
  "slug": "acme-corp",
  "status": "trial",
  "planId": null,
  "memberCount": 3,
  "seatsLimit": 10,
  "legalName": null, "tradeName": null, "cnpj": null,
  "contactEmail": null, "phone": null, "website": null,
  "address": null,
  "firstAdminName": null, "firstAdminEmail": null,
  "createdAt": "2026-05-28T..."
}]

// POST /admin/customers → 201
{ "id": "uuid", "slug": "acme-corp" }

// POST /admin/customers/:id/plan → 200
{ "id": "uuid", "status": "active", "planId": "uuid" }

// PATCH /admin/customers/:id → 200  (retorna CustomerAccountProps completo)
{
  "id": "uuid", "name": "Acme Corp", "slug": "acme-corp", "status": "active",
  "planId": "uuid", "legalName": "Acme Ltda", "cnpj": "00.000.000/0000-00",
  "contactEmail": "contato@acme.com", "phone": "(11) 99999-9999",
  "address": { "cep": "00000-000", "city": "São Paulo", "state": "SP" },
  "firstAdminName": "Fulano", "firstAdminEmail": "admin@acme.com"
}

// PATCH /admin/customers/:id/disable → 200
{ "id": "uuid", "status": "disabled" }
```

---

## Frontend

> A implementação evoluiu do hook local da Onda 1 para **Context Providers** (D-GCC-10). `use-tenants.ts` / `use-plans.ts` são apenas re-exports do `useContext`.

### `TenantsProvider.tsx` (fonte única de clientes)

Contexto exposto:
```typescript
interface TenantsContextValue {
  tenants: Tenant[];
  loading: boolean; error: string | null;
  refresh: () => Promise<void>;
  create: (input: CreateTenantInput) => Promise<Tenant>;          // POST /admin/customers
  update: (id: string, patch: TenantUpdate) => Promise<Tenant | null>; // PATCH /admin/customers/:id (+ :id/disable)
}
```
- `refresh()` → `GET /admin/customers` (no mount / quando o token muda).
- `customerDtoToTenant(dto)` faz o mapeamento de status en→pt (D-GCC-08) e aplica defaults para campos que o backend ainda não tem (`workspace_count`, `avatar_url` — STATE D-ADM-04).
- `update()` envia os campos cadastrais a `PATCH :id`; se `patch.status === 'pausado'` e o cliente ainda não está pausado, chama também `PATCH :id/disable` (D-GCC-11). Atualizações otimistas, com rollback + toast em falha.

### `PlansProvider.tsx`
Fonte única dos planos (`GET/POST/PATCH /admin/plans`); consumido por `usePlans`. Os modais de cliente leem `plans` daqui para o seletor de plano (commits cfc08d8 / 3eb976e), bloqueando planos com `assentos < member_count`.

### Tipos — `features/tenants/types.ts`
`Tenant` (status pt, `member_count`, `seats_limit`, `legal_name`, `trade_name`, `cnpj`, `email`, `phone`, `website`, `address`, `firstAdminName`, `firstAdminEmail`, ...), `TenantAddress`, `CreateTenantInput`, `TenantUpdate = Partial<Pick<Tenant, ...>>`.

### Componentes
| Componente | Papel |
|---|---|
| `SettingsView.tsx` | Composição; resolve `?tenantId=` → drill-in; consome `useTenants`/`usePlans`. |
| `SettingsAside.tsx` | Lista os clientes (grupo "Clientes"); botões `+`/`🔍` só para `mjv-admin`; filtra por escopo de role. |
| `CreateTenantModal.tsx` | Form em accordions (básico/admin/identidade/contato/endereço); `onCreate → create()`. **Hoje só `name` chega ao backend (D-GCC-09).** Autofill p/ homologação. |
| `EditTenantInfoModal.tsx` | Pré-preenchido com o tenant; `onSave → update()`. Não permite editar cliente já `pausado`. Autofill. |
| `TenantStatusActions.tsx` | Pausar/reativar (disable). |
| `TenantSearchDialog.tsx` | Command palette sobre a lista; seleção atualiza `?tenantId=`. |

---

## Fluxo de Dados — Criar Conta

```
[mjv-admin browser]
    → POST /admin/customers { name: "Acme Corp" }
    → api-gateway: valida JWT, propaga X-App-Role: mjv-admin
    → api-app AdminRoleGuard: ok
    → CustomersController → CreateCustomerUseCase
    → CustomerAccount.create() → slugify("Acme Corp") = "acme-corp"
    → existsBySlug("acme-corp") = false
    → PrismaCustomerRepository.save() → INSERT INTO tenants
    → 201 { id, slug: "acme-corp" }
```

## Fluxo de Dados — Desabilitar Cliente

```
[mjv-admin browser]
    → PATCH /admin/customers/:id/disable
    → api-app AdminRoleGuard: ok
    → DisableCustomerUseCase
    → findById(id) → customer.status !== 'disabled'
    → customer.disable()
    → prisma.$transaction([
        UPDATE tenants SET status='disabled', disabled_at=now() WHERE id=:id,
        UPDATE users SET disabled_at=now() WHERE tenant_id=:id
      ])
    → 200 { id, status: "disabled" }
```

## Fluxo de Dados — Editar Cliente

```
[mjv-admin browser — EditTenantInfoModal]
    → onSave(patch)  →  TenantsProvider.update(id, patch)
    → PATCH /admin/customers/:id  { name?, legalName?, cnpj?, contactEmail?, address?, ... }
    → api-app AdminRoleGuard: ok
    → CustomersController.update → UpdateCustomerSchema.safeParse (422 se inválido)
    → UpdateCustomerUseCase: findById (404 se null) → customer.updateDetails(parcial) → repo.save
    → 200 { CustomerAccountProps completo }
    → (se patch.status == 'pausado' e ainda não pausado)
        → PATCH /admin/customers/:id/disable  → cascata de membros
    → provider faz merge do DTO no estado + toast "Atualizado com sucesso"
```

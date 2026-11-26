# Convidar Usuário MJV para Cliente — Tasks

**Design**: `.specs/features/convidar-mjv-cliente/design.md`
**Status**: Done

---

## Execution Plan

### Phase 1 — Foundation paralela (T1 ∥ T3)

```
T1 [P] ─────────────────────────────────────┐
                                             ▼
T3 [P] ──────────────────────────────── (T4 ready)
```

> T1 e T3 não têm dependências entre si. Rodam em paralelo.

### Phase 2 — Infraestrutura (T2)

```
T1 ──→ T2
```

### Phase 3 — Núcleo do use case (T4)

```
T1 + T2 + T3 ──→ T4
```

### Phase 4 — Integração paralela (T5 ∥ T6)

```
T4 ──┬──→ T5
     └──→ T6 [P]
```

> T5 (wiring NestJS) e T6 (hook frontend) são independentes entre si após T4.

---

## Task Breakdown

### T1: `findByEmail` na interface `MjvMemberRepository` [P]

**What**: Adicionar método `findByEmail(email: string): Promise<MjvMemberProps | null>` à interface do repositório
**Where**: `apps/api-app/src/domain/mjv-assignment/mjv-member.repository.ts`
**Depends on**: nenhuma
**Reuses**: `MjvMemberProps` (já definido em `mjv-member.types.ts`)
**Requirement**: IMC-09

**Done when**:
- [x] Método `findByEmail(email: string): Promise<MjvMemberProps | null>` adicionado à interface `MjvMemberRepository`
- [x] TypeScript compila sem erros (`pnpm -F api-app tsc --noEmit` limpo na camada de domínio)
- [x] `PrismaMjvMemberRepository` ainda compila (TypeScript vai exigir a implementação após T2)

**Tests**: none (interface — sem código executável)
**Gate**: implicit (TypeScript; violação detectada em T2 quando a interface é implementada)

**Commit**: `feat(api-app): add findByEmail to MjvMemberRepository interface`

---

### T3: Cenário `onboarding.invite.mjv_member` em `SCENARIO_DEFAULTS` [P]

**What**: Adicionar o cenário de e-mail MJV (pt-BR, en, es) ao mapa `SCENARIO_DEFAULTS` + 1 teste unitário validando a estrutura do novo cenário
**Where**:
- `apps/api-app/src/application/email-template/scenario-defaults.ts` (produção)
- `apps/api-app/src/application/email-template/list-scenarios.usecase.spec.ts` (ou novo arquivo de teste no mesmo nível)
**Depends on**: nenhuma
**Reuses**: estrutura `ScenarioDefaults` + padrão pt-BR/en/es dos outros cenários
**Requirement**: IMC-07

**Detalhes do cenário**:
```
scenarioId: 'onboarding.invite.mjv_member'
pt-BR:
  subject: 'Você foi adicionado a um cliente na plataforma Aira'
  variáveis: {{nome_convidado}}, {{nome_cliente}}, {{link_plataforma}}
  SEM {{senha_temporaria}} e SEM {{link_redefinir_senha}}
  ctaLabel: 'Acessar a plataforma'
en/es: versões simplificadas com as mesmas variáveis
```

**Done when**:
- [x] Chave `'onboarding.invite.mjv_member'` adicionada ao objeto `SCENARIO_DEFAULTS`
- [x] Cenário pt-BR inclui `subject`, `bodyHtml` (com as 3 variáveis corretas), `ctaLabel`
- [x] Versões `en` e `es` incluídas (podem ser simplificadas)
- [x] Teste unitário: `SCENARIO_DEFAULTS['onboarding.invite.mjv_member']` existe e tem chave `'pt-BR'` com `subject`, `bodyHtml` contendo `{{nome_convidado}}`, `{{nome_cliente}}`, `{{link_plataforma}}`; NÃO contém `{{senha_temporaria}}`
- [x] Gate: `cd apps/api-app && pnpm test` — todos os testes existentes + 1 novo passam

**Tests**: unit (camada application)
**Gate**: quick — `cd apps/api-app && pnpm test:vitest`

**Commit**: `feat(api-app): add onboarding.invite.mjv_member email scenario default`

---

### T2: `findByEmail` em `PrismaMjvMemberRepository` + teste unitário

**What**: Implementar `findByEmail` no repositório Prisma e adicionar 1 teste unitário
**Where**:
- `apps/api-app/src/infrastructure/persistence/prisma-mjv-member.repository.ts` (produção)
- `apps/api-app/src/infrastructure/persistence/__tests__/prisma-mjv-member.repository.spec.ts` (teste)
**Depends on**: T1
**Reuses**: padrão de `findById` no mesmo arquivo (same mapper `MjvMemberProps`)
**Requirement**: IMC-09

**Implementação**:
```typescript
async findByEmail(email: string): Promise<MjvMemberProps | null> {
  const row = await this.prisma.user.findFirst({
    where: { email, appRole: { in: ['mjv-admin', 'mjv-member'] } },
  });
  if (!row) return null;
  return {
    id: row.id, email: row.email, name: row.name, appRole: row.appRole,
    status: row.status, createdAt: row.createdAt, lastAccessAt: row.lastAccessAt ?? null,
  };
}
```

**Teste unitário** (adicionar ao `.spec.ts` existente do repositório):
- Caso 1: e-mail encontrado com role MJV → retorna `MjvMemberProps`
- Caso 2: e-mail não encontrado → retorna `null`
- Caso 3: e-mail encontrado mas `appRole` não é MJV (`customer-member`) → retorna `null`

**Done when**:
- [x] `PrismaMjvMemberRepository` implementa `findByEmail` satisfazendo a interface de T1
- [x] 3 novos testes adicionados ao spec existente do repositório
- [x] Gate: `cd apps/api-app && pnpm test` — todos os testes existentes + 3 novos passam

**Tests**: unit (infrastructure layer)
**Gate**: quick — `cd apps/api-app && pnpm test:vitest`

**Commit**: `feat(api-app): implement PrismaMjvMemberRepository.findByEmail`

---

### T4: Fork MJV em `InviteCustomerMembersUseCase` + 6 testes unitários

**What**: Implementar a detecção de `@mjv.com.br` e o método privado `handleMjvInvite` no use case, expandir os testes existentes com 6 novos casos MJV
**Where**:
- `apps/api-app/src/application/customer-member/invite-customer-members.usecase.ts` (produção)
- `apps/api-app/src/application/customer-member/__tests__/invite-customer-members.usecase.spec.ts` (testes)
**Depends on**: T1, T2, T3
**Reuses**: `MjvAssignment.create()`, `MjvAssignmentRepository.existsAssignment` e `.save()`, `GetMessageUseCase`, `IMailerService`, `InternalAudit.create()`
**Requirement**: IMC-01, IMC-02, IMC-03, IMC-04, IMC-05, IMC-06, IMC-08, IMC-10, IMC-11, IMC-12, IMC-13, IMC-17

**Mudanças no use case**:
1. Novas injeções no construtor:
   ```typescript
   @Inject(MJV_MEMBER_REPOSITORY) private readonly mjvMemberRepo: MjvMemberRepository,
   @Inject(MJV_ASSIGNMENT_REPOSITORY) private readonly assignmentRepo: MjvAssignmentRepository,
   ```
2. Detecção no loop `execute()`:
   ```typescript
   const isMjvEmail = item.email.toLowerCase().endsWith('@mjv.com.br');
   if (isMjvEmail) {
     results.push(await this.handleMjvInvite(item, input.customerId, actor));
     continue;
   }
   // fluxo regular abaixo, inalterado
   ```
3. Método privado `handleMjvInvite(item, customerId, actor): Promise<InviteResult>`
4. Expandir `InviteResultStatus` com os 3 novos valores
5. Campo `warning?: string` em `InviteResult`

**Novo fluxo do método privado** (conforme design):
```
mjvUser = mjvMemberRepo.findByEmail(email)
se null → provision KC → enviar e-mail MJV (inner try/catch + auditoria) → { status: 'provisioned_pending', warning }
se appRole não-MJV → { status: 'error', error }
already = assignmentRepo.existsAssignment(mjvUser.id, customerId)
se already → { status: 'already_assigned' }
assignmentRepo.save(MjvAssignment.create(...)) → enviar e-mail MJV (inner try/catch) → { status: 'assigned' }
```

**6 novos testes** (adicionar ao `.spec.ts` existente — baseline: 11/11 conforme D-CMC-01):
1. `@mjv.com.br` não cadastrado em `users` → provisiona KC, retorna `provisioned_pending` com `warning`
2. `@mjv.com.br` já cadastrado com role MJV, sem vínculo → cria assignment, retorna `assigned`
3. `@mjv.com.br` já vinculado → retorna `already_assigned` (sem salvar novo assignment)
4. `@mjv.com.br` encontrado em `users` mas com role não-MJV → retorna `error`
5. Provisão KC falha para MJV não cadastrado → retorna `error` (sem criar assignment)
6. E-mail MJV falha no envio → `assigned` retornado (falha é silenciosa, auditoria `warning`)

**Regressão obrigatória**: os 11 testes existentes do fluxo regular devem continuar passando.

**InMemoryMjvMemberRepository** (para os testes):
```typescript
class InMemoryMjvMemberRepository implements MjvMemberRepository {
  members: MjvMemberProps[] = [];
  async findAll() { return { data: [], total: 0 }; }
  async findById(id) { return this.members.find(m => m.id === id) ?? null; }
  async findByEmail(email) { return this.members.find(m => m.email === email && ['mjv-admin','mjv-member'].includes(m.appRole)) ?? null; }
  async findKeycloakId() { return null; }
  async updateRole(id, role) { ... }
  async countByRole() { return 0; }
  async disable() { ... }
  async enable() { ... }
}
```

**InMemoryMjvAssignmentRepository** (para os testes):
```typescript
class InMemoryMjvAssignmentRepository implements MjvAssignmentRepository {
  assignments: MjvAssignmentProps[] = [];
  async findAllByCustomer(customerId) { return this.assignments.filter(a => a.customerId === customerId).map(a => ({ ...a, mjvUser: {} as any })); }
  async save(a) { this.assignments.push(a.toProps()); }
  async existsAssignment(mjvUserId, customerId) { return this.assignments.some(a => a.mjvUserId === mjvUserId && a.customerId === customerId); }
}
```

**Done when**:
- [x] `InviteResultStatus` expandido com `'assigned' | 'already_assigned' | 'provisioned_pending'`
- [x] `InviteResult` tem campo opcional `warning?: string`
- [x] Método privado `handleMjvInvite` implementado seguindo o fluxo do design
- [x] Fork `@mjv.com.br` inserido no loop de `execute()` ANTES de `existsByEmail` e `findByEmailGlobally`
- [x] 6 novos testes passam + 11 testes existentes inalterados = 17/17
- [x] Gate: `cd apps/api-app && pnpm test` — 17 testes passam (no silent deletions)

**Tests**: unit (application layer)
**Gate**: quick — `cd apps/api-app && pnpm test:vitest`

**Commit**: `feat(api-app): route @mjv.com.br invites through MJV assignment flow`

---

### T5: Wiring dos providers MJV em `CustomerMembersModule`

**What**: Registrar `MJV_MEMBER_REPOSITORY` e `MJV_ASSIGNMENT_REPOSITORY` como providers no módulo de convite
**Where**: `apps/api-app/src/presentation/admin/customer-members/customer-members.module.ts`
**Depends on**: T4
**Reuses**: tokens e classes de `PrismaMjvMemberRepository` / `PrismaMjvAssignmentRepository` (já exportados por `PersistenceModule`)
**Requirement**: IMC-13

**Mudança mínima no módulo**:
```typescript
import { MJV_MEMBER_REPOSITORY } from '../../../domain/mjv-assignment/mjv-member.repository';
import { MJV_ASSIGNMENT_REPOSITORY } from '../../../domain/mjv-assignment/mjv-assignment.repository';
import { PrismaMjvMemberRepository } from '../../../infrastructure/persistence/prisma-mjv-member.repository';
import { PrismaMjvAssignmentRepository } from '../../../infrastructure/persistence/prisma-mjv-assignment.repository';

// adicionar em providers[]:
{ provide: MJV_MEMBER_REPOSITORY, useClass: PrismaMjvMemberRepository },
{ provide: MJV_ASSIGNMENT_REPOSITORY, useClass: PrismaMjvAssignmentRepository },
```

> **Nota**: Se `PersistenceModule` já exporta esses tokens via suas exports, pode ser possível
> simplesmente depender de que o `PersistenceModule` já importado os resolva. Verificar em
> compile-time: se o NestJS lançar "No provider for MJV_MEMBER_REPOSITORY" nos testes E2E,
> a declaração explícita acima é necessária.

**Done when**:
- [x] Providers MJV adicionados ao módulo (via PersistenceModule já importado — sem necessidade de declaração explícita)
- [x] `pnpm -F api-app tsc --noEmit` sem erros no arquivo do módulo
- [x] `cd apps/api-app && pnpm test` — testes existentes passam (sem regressão de wiring)

**Tests**: none (wiring de módulo — verificado por typecheck + testes existentes)
**Gate**: build — `pnpm -F api-app tsc --noEmit`

**Commit**: `feat(api-app): wire MJV repositories in CustomerMembersModule`

---

### T6: Novos statuses MJV em `useCustomerMembers` + testes [P]

**What**: Expandir o tipo `InviteResultItem` e o handler de resultados da função `invite` com os 3 novos statuses MJV, adicionando 3 novos testes unitários ao hook
**Where**:
- `apps/web/src/features/tenants/hooks/use-customer-members.ts` (produção)
- Arquivo de teste existente do hook (5 testes atuais conforme D-PHF-02)
**Depends on**: T4
**Reuses**: `toast` (sonner) — `toast.success`, `toast.info`, `toast.warning`
**Requirement**: IMC-14, IMC-15, IMC-16

**Mudanças no hook**:
1. Expandir interface `InviteResultItem`:
   ```typescript
   interface InviteResultItem {
     email: string;
     status: 'created' | 'duplicate' | 'error' | 'assigned' | 'already_assigned' | 'provisioned_pending';
     error?: string;
     warning?: string;
   }
   ```
2. Substituir o `results.filter(r => r.status === 'error').forEach(...)` por processamento completo:
   ```typescript
   results.forEach((r) => {
     if (r.status === 'error') {
       toast.error(`${r.email}: ${r.error ?? 'Erro ao convidar'}`);
     } else if (r.status === 'assigned') {
       toast.success(`${r.email} vinculado ao cliente com sucesso.`);
     } else if (r.status === 'already_assigned') {
       toast.info(`${r.email} já estava vinculado a este cliente.`);
     } else if (r.status === 'provisioned_pending') {
       toast.warning(
         `Conta criada no Keycloak. ${r.email} receberá um e-mail de acesso. O vínculo ao cliente será registrado no primeiro login.`,
       );
     }
     // 'created' e 'duplicate': sem toast (comportamento existente)
   });
   ```

**3 novos testes** (adicionar ao arquivo de teste existente — baseline: 5/5):
1. Resultado `assigned` → `toast.success` chamado com a mensagem correta
2. Resultado `already_assigned` → `toast.info` chamado com a mensagem correta
3. Resultado `provisioned_pending` → `toast.warning` chamado com mensagem contendo o e-mail

**Done when**:
- [x] Tipo `InviteResultItem` expandido com os 3 novos statuses
- [x] Handler de resultados processa `assigned`, `already_assigned`, `provisioned_pending` com toasts corretos
- [x] Comportamento de `error` inalterado (regressão)
- [x] 3 novos testes passam + 5 testes existentes inalterados = 8/8
- [x] Gate: `cd apps/web && pnpm test` — 8 testes passam no hook

**Tests**: unit (web hook — Vitest jsdom)
**Gate**: quick — `cd apps/web && pnpm test`

**Commit**: `feat(web): handle MJV invite statuses in useCustomerMembers hook`

---

## Parallel Execution Map

```
Phase 1 (Parallel — Foundation):
  T1 [P] ──────────────────────────────┐
  T3 [P] ──────────────────────────────┤
                                        ▼
Phase 2 (Sequential — Infrastructure): │
  T1 done → T2 ──────────────────────→─┤
                                        ▼
Phase 3 (Sequential — Core):            │
  T1 + T2 + T3 done → T4 ─────────────→┤
                                        ▼
Phase 4 (Parallel — Integration):       │
  T4 done:                              │
    ├──→ T5 (wiring)                    │
    └──→ T6 [P] (frontend hook) ────────┘
```

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagrama mostra | Status |
|---|---|---|---|
| T1 | nenhuma | início da phase 1 | ✅ |
| T3 | nenhuma | início da phase 1 (paralelo com T1) | ✅ |
| T2 | T1 | T1 → T2 | ✅ |
| T4 | T1, T2, T3 | T1+T2+T3 → T4 | ✅ |
| T5 | T4 | T4 → T5 | ✅ |
| T6 | T4 | T4 → T6 [P] | ✅ |

---

## Test Co-location Validation

| Task | Camada criada/modificada | Matrix exige | Task diz | Status |
|---|---|---|---|---|
| T1 | api-app domain (interface) | unit | none (interface sem código executável) | ✅ (exceção válida) |
| T2 | api-app infrastructure | unit | unit | ✅ |
| T3 | api-app application | unit | unit | ✅ |
| T4 | api-app application | unit | unit | ✅ |
| T5 | api-app presentation (module) | unit | none (wiring verificado por compile + testes existentes) | ✅ (módulo sem lógica executável) |
| T6 | web hook | unit | unit | ✅ |

---

## Requirement Traceability

| Req ID | Task | Descrição |
|---|---|---|
| IMC-01 | T4 | Detectar @mjv.com.br e bifurcar |
| IMC-02 | T4 | Ignorar cross-tenant para MJV |
| IMC-03 | T4 | Ignorar cap de assentos para MJV |
| IMC-04 | T4 | Provisionar KC para MJV não em `users` |
| IMC-05 | T4 | Retornar `provisioned_pending` |
| IMC-06 | T4 | Enviar e-mail `onboarding.invite.mjv_member` |
| IMC-07 | T3 | Cenário default em `SCENARIO_DEFAULTS` |
| IMC-08 | T4 | Falha de e-mail MJV não reverte (inner try/catch) |
| IMC-09 | T1, T2 | `findByEmail` na interface e implementação |
| IMC-10 | T4 | Verificar vínculo em `mjv_customer_assignments` |
| IMC-11 | T4 | Criar `MjvCustomerAssignment` |
| IMC-12 | T4 | Retornar `already_assigned` |
| IMC-13 | T5 | Wiring dos providers MJV |
| IMC-14 | T6 | UI: toast success para `assigned` |
| IMC-15 | T6 | UI: toast info para `already_assigned` |
| IMC-16 | T6 | UI: toast warning para `provisioned_pending` |
| IMC-17 | T2, T3, T4, T6 | Testes unitários todos os cenários |

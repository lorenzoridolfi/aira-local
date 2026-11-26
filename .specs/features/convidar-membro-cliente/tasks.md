# Convidar Membro do Cliente — Tasks

**Design**: `.specs/features/convidar-membro-cliente/design.md`
**Status**: Done

---

## Execution Plan

```
Phase 1 (Parallel — sem dependências):
  T1 [P] ──────────────────────────────┐
  T2 [P] ──────────────────────────────┤
  T4 [P] ──────────────────────────────┤
  T8 [P] ──────────────────────────────┤
                                        ↓
Phase 2 (Parallel — depende de T1):    ↓
  T3 [P] ──── (depende T1) ────────────┤
                                        ↓
Phase 3 (Sequential — núcleo):         ↓
  T5 ──── (depende T1,T2,T3,T4) ───────┤
                                        ↓
Phase 4 (Parallel — depende de T5):    ↓
  T6 [P] ──── (depende T5) ───────────→ Done
  T7 [P] ──── (depende T5) ───────────→ Done
```

---

## Task Breakdown

### T1 — Domain: entity setter + erro de domínio + interface de repo [P]

**What**: Adicionar `assignKeycloakId()` à entidade `CustomerMember`, criar `SeatLimitExceededError` e adicionar `countActiveByTenant()` à interface `CustomerMemberRepository`.
**Where**:
- `apps/api-app/src/domain/customer-member/customer-member.entity.ts`
- `apps/api-app/src/domain/customer-member/customer-member.errors.ts`
- `apps/api-app/src/domain/customer-member/customer-member.repository.ts`
**Depends on**: None
**Reuses**: Padrão dos setters existentes (`updateRole`, `disable`, `enable`); padrão de `DomainError` do mesmo arquivo de erros.
**Requirement**: CMC-03, CMC-04, CMC-01 (base)

**Done when**:
- [x] `CustomerMember.assignKeycloakId(id: string): void` — seta `props.keycloakId` e atualiza `updatedAt`
- [x] `SeatLimitExceededError` com `code = 'SEATS_LIMIT_EXCEEDED'` e `httpStatus = 422`
- [x] `countActiveByTenant(tenantId: string): Promise<number>` adicionado à interface `CustomerMemberRepository`
- [x] Spec `customer-member.entity.spec.ts` atualizado com 2 novos testes: `assignKeycloakId seta o id` e `assignKeycloakId atualiza updatedAt`
- [x] Gate: `cd apps/api-app && pnpm test:vitest --reporter=verbose 2>&1 | tail -5` — todos os testes passam (baseline 11 + 2 novos = 13 no arquivo da entidade)

**Tests**: unit (Vitest)
**Gate**: quick — `cd apps/api-app && pnpm test:vitest`

**Commit**: `feat(api-app): domain — assignKeycloakId, SeatLimitExceededError, countActiveByTenant interface`

---

### T2 — Email scenario default `onboarding.invite.customer_member` [P]

**What**: Adicionar o cenário de e-mail de convite de membro no `SCENARIO_DEFAULTS`, com template HTML pt-BR (e variantes en/es).
**Where**: `apps/api-app/src/application/email-template/scenario-defaults.ts`
**Depends on**: None
**Reuses**: Estrutura e HTML do cenário `onboarding.invite.customer_admin` (mesmo visual, copy adaptado para membro).
**Requirement**: CMC-06, CMC-07

**Variáveis do template**: `{{nome_convidado}}`, `{{nome_cliente}}`, `{{senha_temporaria}}`, `{{link_redefinir_senha}}`

**Done when**:
- [x] `SCENARIO_DEFAULTS['onboarding.invite.customer_member']` existe com locales `pt-BR`, `en`, `es`
- [x] Template `pt-BR` contém as 4 variáveis entre `{{ }}` no `bodyHtml`
- [x] `subject` e `ctaLabel` preenchidos nos 3 locales
- [x] TypeScript compila sem erros (`pnpm -F api-app typecheck` ou `tsc --noEmit`)

**Tests**: none (arquivo de dados, sem lógica)
**Gate**: build — `cd apps/api-app && npx tsc --noEmit`

**Commit**: `feat(api-app): adiciona cenário de email onboarding.invite.customer_member`

---

### T3 — Prisma: implementar `countActiveByTenant` no repositório [P]

**What**: Implementar o método `countActiveByTenant(tenantId)` no `PrismaCustomerMemberRepository`, contando users com `status in ['active', 'pending']`.
**Where**: `apps/api-app/src/infrastructure/persistence/prisma-customer-member.repository.ts`
**Depends on**: T1 (interface definida em T1)
**Reuses**: Padrão das queries existentes no mesmo arquivo (`findAllByTenant` usa `prisma.user.findMany`).
**Requirement**: CMC-02 (infra)

**Done when**:
- [x] `countActiveByTenant(tenantId: string): Promise<number>` implementado
- [x] Query: `this.prisma.user.count({ where: { tenantId, status: { in: ['active', 'pending'] } } })`
- [x] Implementação satisfaz a interface de T1 (sem erros de TypeScript)
- [x] Gate: `cd apps/api-app && npx tsc --noEmit` limpo

**Tests**: none (Prisma impl — padrão do projeto; coberto via use case tests em T5)
**Gate**: build — `cd apps/api-app && npx tsc --noEmit`

**Commit**: `feat(api-app): implementa countActiveByTenant no PrismaCustomerMemberRepository`

---

### T4 — Prisma: estender `findById` com join ao plano [P]

**What**: Estender `PrismaCustomerRepository.findById` para incluir `plan.seats` no `findUnique` e mapear `seatsLimit` no `CustomerAccount.reconstitute`.
**Where**: `apps/api-app/src/infrastructure/persistence/prisma-customer.repository.ts`
**Depends on**: None
**Reuses**: O mesmo include/map já feito em `findAll` no mesmo arquivo.
**Requirement**: CMC-01 (infra — dados de seats disponíveis para o use case)

**Done when**:
- [x] `findById` usa `include: { plan: { select: { seats: true } } }`
- [x] `CustomerAccount.reconstitute` recebe `seatsLimit: row.plan?.seats ?? null`
- [x] Todos os callers existentes de `findById` continuam compilando (campo é opcional na entidade)
- [x] Gate: `cd apps/api-app && npx tsc --noEmit` limpo

**Tests**: none (Prisma impl — padrão do projeto)
**Gate**: build — `cd apps/api-app && npx tsc --noEmit`

**Commit**: `feat(api-app): findById do CustomerAccount inclui seatsLimit do plano`

---

### T5 — Use case: reescrever `InviteCustomerMembersUseCase` + testes unitários

**What**: Reescrever o método `execute()` do `InviteCustomerMembersUseCase` para incluir: validação de cap de assentos, provisionamento Keycloak, envio de e-mail e auditoria. Atualizar a spec de unit tests.
**Where**:
- `apps/api-app/src/application/customer-member/invite-customer-members.usecase.ts`
- `apps/api-app/src/application/customer-member/__tests__/invite-customer-members.usecase.spec.ts`
**Depends on**: T1 (erro + interface), T2 (scenarioId para GetMessageUseCase), T3 (countActiveByTenant), T4 (seatsLimit em findById)
**Reuses**: Padrão de `CreateCustomerUseCase` para auditoria e e-mail (D-CWE-01); `InternalAudit.create()` pattern.
**Requirement**: CMC-01, CMC-02, CMC-03, CMC-04, CMC-05, CMC-06, CMC-08, CMC-09, CMC-10

**Interface do input atualizada**:
```typescript
export interface InviteCustomerMembersInput {
  customerId: string;
  members: InviteItem[];
  callerRole: string;
  actorName?: string;  // novo
}
```

**Novas dependências injetadas** (ainda não wired no módulo — T6):
```typescript
@Inject(USER_PROVISION_PORT)       private readonly authProvision: IUserProvisionPort
@Inject(MAILER_SERVICE)            private readonly mailer: IMailerService
@Inject(INTERNAL_AUDIT_REPOSITORY) private readonly auditRepo: InternalAuditRepository
private readonly getMessage: GetMessageUseCase
```

**Lógica do execute() (fluxo por item)**:
1. `customerRepo.findById(customerId)` → 404 se null
2. `memberRepo.countActiveByTenant(customerId)` → count
3. Se `seatsLimit != null` E `count + members.length > seatsLimit` → throw `SeatLimitExceededError`
4. Para cada item:
   - `existsByEmail` → `{ status: 'duplicate' }`
   - `authProvision.provisionAdminUser(email, name, 'customer-member')` → `{ keycloakId, tempPassword, resetLink }`
   - `CustomerMember.create({...})` → `member.assignKeycloakId(keycloakId)` → `memberRepo.save(member)`
   - `auditRepo.save(InternalAudit 'Membro convidado')`
   - `getMessage({ scenarioId: 'onboarding.invite.customer_member', locale: 'pt-BR' })` → template
   - Substituir variáveis → `mailer.sendWelcomeEmail(...)` → `auditRepo.save('E-mail enviado')`
   - Em falha de e-mail: `auditRepo.save('Falha no envio de convite', severity: 'error')` — membro permanece

**Done when**:
- [x] `SeatLimitExceededError` lançado quando `count + batchSize > seatsLimit` (e `seatsLimit != null`)
- [x] `keycloakId` salvo no membro via `assignKeycloakId`
- [x] Template buscado de `getMessage` e variáveis `{{...}}` substituídas antes do envio
- [x] Dois eventos de auditoria salvos por convite bem-sucedido (criação + e-mail)
- [x] Falha no e-mail não reverte criação do membro
- [x] Spec `invite-customer-members.usecase.spec.ts` cobre: sucesso completo, duplicado, cap excedido (`seatsLimit`), falha de provisionamento KC, falha de e-mail, `seatsLimit=null` (sem cap)
- [x] Gate: `cd apps/api-app && pnpm test:vitest` — 11/11 testes passando no arquivo da use case

**Tests**: unit (Vitest)
**Gate**: quick — `cd apps/api-app && pnpm test:vitest`

**Commit**: `feat(api-app): InviteCustomerMembersUseCase — Keycloak, email, auditoria e cap de assentos`

---

### T6 — Module: wiring do `CustomerMembersModule` [P]

**What**: Atualizar `CustomerMembersModule` para importar `MailerModule` e fornecer `GetMessageUseCase`, `AuthProvisionClient` (via `USER_PROVISION_PORT`) e expor `INTERNAL_AUDIT_REPOSITORY` (já exportado por `PersistenceModule`).
**Where**: `apps/api-app/src/presentation/admin/customer-members/customer-members.module.ts`
**Depends on**: T5 (use case que consome as deps)
**Reuses**: Exatamente o mesmo padrão do `CustomersModule` (`customers.module.ts`) — copiar os imports relevantes.
**Requirement**: CMC-11

**Done when**:
- [x] `imports: [PersistenceModule, MailerModule]`
- [x] `providers` inclui: `GetMessageUseCase`, `{ provide: USER_PROVISION_PORT, useClass: AuthProvisionClient }`
- [x] `AuthProvisionClient` importado de `infrastructure/auth/auth-provision.client.ts`
- [x] NestJS DI resolve sem erros (gate: build)
- [x] Gate: `cd apps/api-app && npx tsc --noEmit` limpo

**Tests**: none (wiring — sem lógica própria)
**Gate**: build — `cd apps/api-app && npx tsc --noEmit`

**Commit**: `feat(api-app): CustomerMembersModule — injeta Mailer, GetMessage e AuthProvision`

---

### T7 — Controller: propagar `actorName` para o use case [P]

**What**: Atualizar `CustomerMembersController.invite()` para extrair `req.user?.name` e passá-lo ao use case como `actorName`.
**Where**:
- `apps/api-app/src/presentation/admin/customer-members/customer-members.controller.ts`
- `apps/api-app/src/presentation/admin/customer-members/__tests__/customer-members.controller.spec.ts`
**Depends on**: T5 (input do use case tem o novo campo `actorName`)
**Reuses**: Padrão idêntico de `CustomersController` (D-ALC-01) — `req.user?.name`.
**Requirement**: CMC-09 (ator na auditoria)

**Done when**:
- [x] `const actorName = (req as Request & { user?: { name?: string } }).user?.name` extraído
- [x] `inviteMembers.execute({ ..., actorName })` passando o campo
- [x] Spec do controller atualizada (baseline 11 testes + 1 novo: `deve passar actorName ao use case`)
- [x] Gate: `cd apps/api-app && pnpm test:vitest` — 12/12 testes passando no arquivo do controller

**Tests**: unit (Vitest)
**Gate**: quick — `cd apps/api-app && pnpm test:vitest`

**Commit**: `feat(api-app): CustomerMembersController propaga actorName para InviteUseCase`

---

### T8 — Frontend: desabilitar botão Convidar quando assentos esgotados [P]

**What**: Adicionar verificação de `seatsFull` no `ClienteMembersDrillIn` para propagar `inviteDisabledReason` quando `memberCount >= seatsLimit`.
**Where**: `apps/web/src/features/settings/components/ClienteMembersDrillIn.tsx`
**Depends on**: None
**Reuses**: `hideSeatsCap`, `tenant.seats_limit`, `customerMembers` já disponíveis no componente; padrão de `inviteDisabledReason` já implementado para status `'pausado'`.
**Requirement**: CMC-01

**Done when**:
- [x] `seatsFull` computado: `!hideSeatsCap && tenant.seats_limit != null && customerMembers.length >= tenant.seats_limit`
- [x] `inviteDisabledReason` inclui: `seatsFull ? \`Limite de ${tenant.seats_limit} assentos atingido\` : undefined` (mantendo o check de status pausado com precedência)
- [x] Quando `seats_limit = null` (sem plano), botão NÃO é bloqueado por essa lógica
- [x] `pnpm -F web typecheck` limpo

**Tests**: none (feature-level component — sem cobertura de teste por convenção do projeto, ver TESTING.md)
**Gate**: build — `cd apps/web && pnpm typecheck`

**Commit**: `feat(web): ClienteMembersDrillIn desabilita convite quando assentos esgotados`

---

## Parallel Execution Map

```
Phase 1 (simultâneo — sem deps):
  T1 [P]: domain (entity + error + repo interface)
  T2 [P]: email scenario defaults
  T4 [P]: prisma findById com plan join
  T8 [P]: frontend seats cap

Phase 2 (simultâneo — após T1):
  T3 [P]: prisma countActiveByTenant

Phase 3 (sequencial — após T1, T2, T3, T4):
  T5: use case rewrite + unit tests  ← núcleo da feature

Phase 4 (simultâneo — após T5):
  T6 [P]: module wiring
  T7 [P]: controller actorName
```

---

## Task Granularity Check

| Task | Escopo | Status |
|---|---|---|
| T1: domain setter + error + interface | 3 arquivos domain coesos (1 mudança por arquivo) | ✅ Granular |
| T2: scenario-defaults | 1 arquivo de dados | ✅ Granular |
| T3: countActiveByTenant Prisma | 1 método em 1 arquivo | ✅ Granular |
| T4: findById com plan join | 1 query change em 1 arquivo | ✅ Granular |
| T5: use case + testes | 1 use case + spec co-localizada | ✅ Granular |
| T6: module wiring | 1 arquivo de módulo | ✅ Granular |
| T7: controller actorName + teste | 1 linha no controller + spec | ✅ Granular |
| T8: frontend seats cap | 1 componente | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (definição) | Diagrama mostra | Status |
|---|---|---|---|
| T1 | None | Fase 1, sem entrada | ✅ Match |
| T2 | None | Fase 1, sem entrada | ✅ Match |
| T3 | T1 | Fase 2, seta de T1 | ✅ Match |
| T4 | None | Fase 1, sem entrada | ✅ Match |
| T5 | T1, T2, T3, T4 | Fase 3, setas de T1+T2+T3+T4 | ✅ Match |
| T6 | T5 | Fase 4, seta de T5 | ✅ Match |
| T7 | T5 | Fase 4, seta de T5 | ✅ Match |
| T8 | None | Fase 1, sem entrada | ✅ Match |

---

## Test Co-location Validation

| Task | Camada criada/modificada | Matrix requer | Task define | Status |
|---|---|---|---|---|
| T1 | api-app domain | unit (Vitest) | unit | ✅ OK |
| T2 | application data (constante) | none (sem lógica) | none | ✅ OK |
| T3 | api-app infrastructure (Prisma) | unit | none* | ✅ OK* |
| T4 | api-app infrastructure (Prisma) | unit | none* | ✅ OK* |
| T5 | api-app application (use case) | unit (Vitest) | unit | ✅ OK |
| T6 | api-app presentation (module) | none | none | ✅ OK |
| T7 | api-app presentation (controller) | unit (Vitest) | unit | ✅ OK |
| T8 | web component | unit (jsdom) | none** | ✅ OK** |

> \* Prisma repos não têm unit tests individuais por convenção neste projeto (cobertos via use case tests em T5 com in-memory repo). Ver TESTING.md maturity: "infrastructure: Bom — AWS adapters mocked; repos via use cases."
>
> \*\* Feature-level components web não têm testes por convenção do projeto. Ver TESTING.md: "web: Baixo-Médio — hooks e primitivos cobertos; páginas/features sem cobertura."

---

## Requirement Traceability (atualizada)

| Req ID | Requisito | Task | Status |
|---|---|---|---|
| CMC-01 | UI bloqueia quando `memberCount >= seatsLimit` | T8 | ✅ Done |
| CMC-02 | Backend valida cap | T3 + T4 + T5 | ✅ Done |
| CMC-03 | Provisionar Keycloak via api-auth | T5 | ✅ Done |
| CMC-04 | Salvar `keycloakId` no banco | T1 + T5 | ✅ Done |
| CMC-05 | Erro para e-mail duplicado | T5 | ✅ Done |
| CMC-06 | Buscar template do banco | T5 | ✅ Done |
| CMC-07 | Adicionar scenario default | T2 | ✅ Done |
| CMC-08 | Enviar e-mail com variáveis | T5 | ✅ Done |
| CMC-09 | Auditoria: criação do membro | T5 + T7 | ✅ Done |
| CMC-10 | Auditoria: envio de e-mail | T5 | ✅ Done |
| CMC-11 | Module wiring | T6 | ✅ Done |
| CMC-12 | Frontend reload via invalidate() | — (já implementado) | ✅ Done |

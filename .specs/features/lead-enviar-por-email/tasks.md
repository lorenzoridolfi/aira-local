# Tasks — Enviar por email (captura de lead)

Ordem: T1 → T2 → T3 → T4 (backend) e T5 → T6 (front). T5 pode correr em paralelo ao
backend `[P]` — o contrato do endpoint já está congelado na spec.

---

## T1 — Modelo `Lead` no Prisma + migration

> ✅ **Concluída** — `prisma validate` + `prisma generate` OK; migration `20260821113652_add_leads`.

**Onde:** `apps/api-app/prisma/schema.prisma`,
`apps/api-app/prisma/migrations/<timestamp>_add_leads/migration.sql`
**Depende de:** —
**Reusa:** padrão de `ChatSession` (migration `20260708000000_add_chat_sessions_and_messages`):
`@db.Uuid`, `@map` snake_case, `@db.Timestamptz()`, `@@map`, FK para `tenants`.
**O quê:**
- `model Lead` com os campos de RD-01; relação `tenant Tenant @relation(...)` e o
  contra-lado `leads Lead[]` em `model Tenant`.
- `@@index([tenantId, createdAt])`, `@@index([sessionId])`, `@@map("leads")`.
- Migration SQL escrita à mão no padrão das existentes (CreateTable + CreateIndex +
  AddForeignKey), com `DEFAULT uuid_generate_v4()`.
**Done when:** `pnpm --filter api-app exec prisma migrate diff --from-migrations
prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url ...`
não acusa drift; `prisma generate` produz `prisma.lead`.
**Testes:** nenhum (schema).
**Gate:** `cd apps/api-app && pnpm exec prisma validate && pnpm exec prisma generate`

---

## T2 — Domínio `Lead`

> ✅ **Concluída** — 9 testes verdes.

**Onde:** `apps/api-app/src/domain/lead/` — `lead.entity.ts`, `lead.errors.ts`,
`lead.repository.ts`, `index.ts`, `__tests__/lead.entity.spec.ts`
**Depende de:** —
**Reusa:** `domain/plan/plan.entity.ts` (private constructor + `create`/`reconstitute`/
`toProps`, `crypto.randomUUID()`), `domain/errors/domain-error.ts`.
**O quê:**
- `LeadProps` com os 8 campos de RD-01.
- `Lead.create({ tenantId, name, email, sessionId, sourceType?, createdBySub? })`:
  trim do nome, trim+lowercase do email (RB-06), `sourceType` default `'quali-research'`.
- Erros: `LeadNameRequiredError` (`LEAD_NAME_REQUIRED`, 422),
  `LeadInvalidEmailError` (`LEAD_INVALID_EMAIL`, 422),
  `LeadSessionRequiredError` (`LEAD_SESSION_REQUIRED`, 422) — todos estendendo `DomainError`.
- `LeadRepository { save(lead: Lead): Promise<void> }` + `LEAD_REPOSITORY = Symbol(...)`.
**Done when:** CA-05 provado.
**Testes:** `lead.entity.spec.ts` — `rejeita nome vazio`, `rejeita email inválido`,
`rejeita sessionId vazio`, `normaliza email para lowercase`, `assume sourceType
quali-research por padrão`.
**Gate:** `cd apps/api-app && pnpm test src/domain/lead`

---

## T3 — Use case + repositório Prisma

> ✅ **Concluída** — 2 testes verdes.

**Onde:** `apps/api-app/src/application/lead/create-lead.usecase.ts`, `index.ts`,
`__tests__/create-lead.usecase.spec.ts`;
`apps/api-app/src/infrastructure/persistence/prisma-lead.repository.ts`;
registro em `infrastructure/persistence/persistence.module.ts`
**Depende de:** T1, T2
**Reusa:** `application/plan/create-plan.usecase.ts` (`@Inject(TOKEN)`, `execute` →
`{ id }`), `infrastructure/persistence/prisma-plan.repository.ts`.
**O quê:**
- `CreateLeadUseCase.execute(input): Promise<{ id: string }>` — monta a entidade e salva.
- `PrismaLeadRepository.save()` com `prisma.lead.create({ data })`.
- Provider `{ provide: LEAD_REPOSITORY, useClass: PrismaLeadRepository }` no
  `PersistenceModule` (e no `exports`, seguindo o padrão do arquivo).
**Done when:** CA-04 provado.
**Testes:** `create-lead.usecase.spec.ts` com repo em memória —
`persiste o lead e devolve o id`, `propaga erro de domínio sem persistir`.
**Gate:** `cd apps/api-app && pnpm test src/application/lead`

---

## T4 — Controller `POST /leads` + módulo

> ✅ **Concluída** — 10 testes verdes; suíte api-app 152 arq/1349 testes, tudo verde.

**Onde:** `apps/api-app/src/presentation/leads/leads.controller.ts`,
`dto/create-lead.dto.ts`, `leads.module.ts`, `__tests__/leads.controller.spec.ts`;
registro em `apps/api-app/src/app.module.ts`
**Depende de:** T3
**Reusa:** `presentation/workspaces/workspaces.controller.ts` (`@UseGuards(RolesGuard)`,
`@Roles(...)`, `safeParse` do Zod → `DomainError`), `presentation/admin/plans/plans.module.ts`,
`presentation/chat/chat.controller.ts` (headers `x-tenant-id` / `x-user-sub`).
**O quê:**
- `CreateLeadSchema` (Zod): `name` string min 1, `email` string email, `sessionId`
  string min 1, `sourceType` enum opcional. **Sem** `tenantId` no schema (RB-03).
- `@Controller('leads')`, `@Post()`, `@HttpCode(201)`, roles de RB-05.
- `LeadsModule` importando `PersistenceModule`, declarado em `app.module.ts`.
**Done when:** CA-06 provado; `POST /app/leads` responde 201 ponta a ponta.
**Testes:** `leads.controller.spec.ts` — `cria lead e devolve 201 com id`,
`ignora tenantId enviado no corpo`, `rejeita corpo inválido com 422`.
**Gate:** `cd apps/api-app && pnpm test src/presentation/leads && pnpm typecheck`

---

## T5 `[P]` — Modal + client HTTP no web

> ✅ **Concluída** — 9 testes verdes.

**Onde:** `apps/web/src/features/research/components/SendByEmailModal.tsx` (+ `.test.tsx`),
`apps/web/src/features/research/services/leads-api.ts` (+ `.test.ts`)
**Depende de:** — (contrato congelado na spec; paralelizável com T1–T4)
**Reusa:** `features/workspaces/components/RenameSessionDialog.tsx` (`ResponsiveDialog*`,
estado `isLoading`, footer Cancelar/confirmar), `lib/api.ts` (`apiFetch`, `ApiError`),
`sonner` (`toast`), `@aira/ui/components/input`, `label`.
**O quê:**
- `criarLead({ name, email, sessionId, sourceType }, token)` → `apiFetch<{ id: string }>('/app/leads', { method: 'POST', body: JSON.stringify(...), token })`.
- Modal com labels **Nome** e **Email**, validação de RF-04, submit → `criarLead`,
  sucesso → `toast.success` + fecha + limpa (RF-05), erro → `toast.error` genérico e
  modal aberto (RF-06).
**Done when:** CA-02 e CA-03 provados.
**Testes:** `SendByEmailModal.test.tsx` — `abre com os campos nome e email`,
`mantém Enviar desabilitado com email inválido`, `envia sessionId vindo da rota`,
`fecha e limpa após sucesso`, `mantém aberto e avisa em caso de erro`.
**Gate:** `cd apps/web && pnpm test src/features/research`

---

## T6 — Trocar a ação primária da tela de research

> ✅ **Concluída** — suíte research 20 arq/177 testes verdes; `tsc` do web em ZERO erros.

**Onde:** `apps/web/src/features/research/components/ResearchHeaderActions.tsx` (+ novo
`.test.tsx`), `apps/web/src/features/research/ResearchView.tsx`,
`apps/web/src/features/research/ResearchView.test.tsx`
**Depende de:** T5
**Reusa:** o próprio arquivo — `ResearchSendToWorkspaceDropdown` vira
`ResearchSendByEmailButton` mantendo as variantes `header` / `bottomBar` (RF-07).
**O quê:**
- Substituir o `DropdownMenu` por `Button` + estado `open` do modal; ícone `Mail`
  (lucide) no lugar de `Box`; texto "Enviar por email" (RF-01).
- Nova prop `sessionId?: string`; botão `disabled` quando ausente (RF-08).
- `ResearchView.tsx`: passar `sessionId={entrevistaId}` nos dois pontos de uso
  (linha ~391 header e ~569 CTA mobile) e **remover o que ficou órfão** — prop
  `workspaces`, `useWorkspaces`, `sortMjvFirst`, `WorkspaceIcon`, `useNavigate`,
  imports de `Workspace`/`ScrollArea` se não restar uso.
- `ResearchView.test.tsx`: o `vi.mock` de `use-workspaces` (linhas 28-30) sai junto se o
  hook deixar de ser usado.
**Done when:** CA-01 provado; `grep -rn "Enviar a um Espaço" apps/web/src` não retorna nada.
**Testes:** `ResearchHeaderActions.test.tsx` — `renderiza o botão "Enviar por email"`,
`não renderiza mais o dropdown de Espaços`, `abre o modal ao clicar`,
`fica desabilitado sem sessionId`.
**Gate:** `cd apps/web && pnpm test src/features/research && pnpm typecheck`

---

## Verificação final

1. `cd apps/api-app && pnpm test && pnpm typecheck`
2. `cd apps/web && pnpm test src/features/research && pnpm typecheck`
3. Manual: subir api-app + gateway + web, abrir `/quali/<id>/research`, enviar o modal,
   conferir a linha em `select * from leads order by created_at desc limit 1`.

**Baseline conhecida (não confundir com regressão):** o gate do `apps/web` já oscila com
4–6 falhas por timeout de 5s, e `pnpm typecheck` do monorepo não está verde em `develop`.
Medir o baseline antes de creditar qualquer falha a esta feature.


---

## Resultado da execução (21/08)

| Gate | Resultado |
|---|---|
| `apps/api-app` — `pnpm test` | **152 arquivos / 1349 testes, 0 falhas** (era 149/1328 antes) |
| `apps/api-app` — `pnpm typecheck` | 146 erros, **nenhum** em arquivo desta feature (baseline vermelha pré-existente) |
| `apps/web` — `pnpm typecheck` | **0 erros** |
| `apps/web` — `pnpm test src/features/research` | **20 arquivos / 177 testes, 0 falhas** |
| `apps/web` — `pnpm test` (completo) | 3 a 6 falhas **oscilantes**, todas pré-existentes: `KnowledgeExplorer.test.tsx` (timeout de 15s) e `SquadSessionCard.test.tsx`. Nenhum dos dois importa `features/research` ou `use-workspaces`; `SquadSessionCard` falha isolado do mesmo jeito. |

**Não executado:** `pnpm lint` do web (eslint quebrado no workspace, pré-existente) e a
verificação manual ponta a ponta — exige api-app + gateway + RDS de dev no ar e a
migration aplicada (`prisma migrate deploy`).

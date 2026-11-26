# Listar Usuários Internos MJV — Tasks

**Design**: `.specs/features/listar-internos-mjv/design.md`
**Spec**: `.specs/features/listar-internos-mjv/spec.md`
**Status**: ✅ DONE — 11/11 tarefas (T1–T11). api-auth 47, web 189, escopo api-app 39 testes verdes. (Falhas pré-existentes em document/vectors são alheias à feature.)

> **Achados da Fase 1 (ajustam fases seguintes):**
> 1. **Runner do api-app é vitest** (não Jest — TESTING.md desatualizada). `pnpm --filter api-app test` roda `vitest run`. Specs unitárias usam `import { describe, it, expect, vi } from 'vitest'`. Gate "quick" do api-app = `pnpm --filter api-app test` (vitest).
> 2. **Efeito transitivo de T2**: `MjvAssignmentWithMember` reusa `MjvMemberProps`, então adicionar `lastAccessAt` quebra o mapper `prisma-mjv-assignment.repository.ts` e fixtures de specs do módulo mjv-assignment. **Absorvido em T3** (ver escopo ampliado).
> 3. **DB local disponível**: migração aplicável via `prisma migrate dev`; coluna criada como `TIMESTAMP(3)` (nullable).
>
> **🐞 Fix pós-entrega (500 no endpoint)**: a migração de T1 foi criada com `--create-only` e aplicada só no DB de teste — **nunca no runtime `aira`**. App consultava `users.last_access_at` inexistente → 500. Resolvido com `prisma migrate deploy` no `aira`. **Lição**: `--create-only` NÃO aplica; rodar `migrate deploy` (ou `migrate dev`) no banco de runtime ao adicionar coluna.

---

## Execution Plan

### Phase 1: Foundation (Parallel — sem dependências entre si)

```
┌→ T1 (schema + migração last_access_at)
├→ T2 (domain: MjvMemberProps + interface paginada)
└→ T5 (DTO Zod ListInternalMembersSchema)
```

### Phase 2: Core Implementation (Parallel)

```
T1,T2 ──→ T3 (PrismaMjvMemberRepository.findAll paginado)
T2    ──→ T4 (ListMjvMembersUseCase: map role + envelope)
T1    ──→ T7 (UserRepository.upsert grava last_access_at)
```

### Phase 3: Endpoint (Sequential)

```
T3,T4,T5 ──→ T6 (controller: rota internal-members + wiring + integração)
```

### Phase 4: Frontend + verificações (Parallel)

```
T6 ──→ T8 (hook useInternalMembers)
T6 ──→ T10 (verificar gateway + ausência de outros consumidores)
```

### Phase 5: UI (Sequential)

```
T8 ──→ T9 (MembersList/SettingsView: paginação + busca/role server-side + remove mock)
```

---

## Task Breakdown

### T1: Adicionar coluna `last_access_at` ao modelo `User` + migração [P] — ✅ Complete

**What**: Acrescentar `lastAccessAt DateTime? @map("last_access_at")` ao model `User` e gerar a migração Prisma.
**Where**: `apps/api-app/prisma/schema.prisma` (model `User`) + `apps/api-app/prisma/migrations/<novo>/migration.sql`
**Depends on**: None
**Reuses**: convenção `@map(snake_case)` já usada no model `User`
**Requirement**: INTMJV-11

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Campo `lastAccessAt DateTime?` presente no model `User`
- [ ] Migração criada (`prisma migrate dev --create-only` ou equivalente) adicionando `last_access_at` nullable
- [ ] `pnpm --filter api-app prisma generate` roda sem erro
- [ ] Gate check passes: `pnpm --filter api-app typecheck`

**Tests**: none (schema/migração)
**Gate**: build

**Commit**: `feat(api-app): adiciona coluna last_access_at ao modelo User`

---

### T2: Estender domínio — `MjvMemberProps` + interface paginada do repositório [P] — ✅ Complete

**What**: Adicionar `lastAccessAt: Date | null` em `MjvMemberProps`; alterar `MjvMemberRepository.findAll` para receber filtro e retornar paginado.
**Where**: `apps/api-app/src/domain/mjv-assignment/mjv-member.types.ts`, `apps/api-app/src/domain/mjv-assignment/mjv-member.repository.ts`
**Depends on**: None
**Reuses**: forma `PaginatedResult<T>` do domínio `system-error`
**Requirement**: INTMJV-09, INTMJV-01, INTMJV-04, INTMJV-05

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `MjvMemberProps` inclui `lastAccessAt: Date | null`
- [ ] `ListInternalMembersFilter { page; limit; search?; appRole? }` e `PaginatedMjvMembers { data; total }` definidos
- [ ] `findAll(filter: ListInternalMembersFilter): Promise<PaginatedMjvMembers>`; `findById` inalterado
- [ ] Gate check passes: `pnpm --filter api-app typecheck`

**Tests**: none (apenas tipos/interfaces)
**Gate**: build

**Commit**: `refactor(api-app): contrato paginado p/ MjvMemberRepository + lastAccessAt`

---

### T3: Implementar `PrismaMjvMemberRepository.findAll` paginado/filtrado — ✅ Complete (11 testes)

**What**: Reescrever `findAll` com where (appRole + busca case-insensitive) + `skip`/`take` + `count` em paralelo, mapeando `lastAccessAt`. **+ absorver o efeito transitivo de T2** (manter o módulo mjv-assignment compilando/verde).
**Where**: `apps/api-app/src/infrastructure/persistence/prisma-mjv-member.repository.ts` **(principal)** + colateral de T2: `infrastructure/persistence/prisma-mjv-assignment.repository.ts` (mapper `mjvUser`) e fixtures `application/mjv-assignment/__tests__/add-mjv-member-to-customer.usecase.spec.ts`, `application/mjv-assignment/__tests__/list-mjv-members-by-customer.usecase.spec.ts`, `domain/mjv-assignment/__tests__/mjv-assignment.entity.spec.ts`
**Depends on**: T1, T2
**Reuses**: padrão skip/take+count de `infrastructure/persistence/prisma-document.repository.ts:50–66`
**Requirement**: INTMJV-01, INTMJV-02, INTMJV-04, INTMJV-06, INTMJV-09

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `where.appRole` = `filter.appRole` quando informado, senão `{ in: MJV_ROLES }`
- [ ] `where.name = { contains: search, mode: 'insensitive' }` quando `search` presente
- [ ] `findMany` (orderBy name asc, skip, take) e `count` rodam com o mesmo `where`
- [ ] Retorna `{ data, total }` com `lastAccessAt: r.lastAccessAt ?? null`
- [ ] Mantém consulta **sem** `withTenant` (cross-tenant, igual ao atual)
- [ ] **Colateral T2**: `prisma-mjv-assignment.repository.ts` mapper `mjvUser` inclui `lastAccessAt: r.mjvUser.lastAccessAt ?? null`
- [ ] **Colateral T2**: fixtures `MjvMemberProps` nas 3 specs do módulo recebem `lastAccessAt: null` (mínimo para compilar)
- [ ] Teste unit cobre: filtro por appRole, busca insensitive, paginação (skip/take), mapeamento de lastAccessAt
- [ ] Gate check passes: `pnpm --filter api-app test` (vitest)
- [ ] Test count: todos os testes do arquivo passam (sem deleções silenciosas)

**Tests**: unit vitest (mock de `PrismaService`)
**Gate**: quick

**Commit**: `feat(api-app): findAll paginado/filtrado de internos MJV`

---

### T4: `ListMjvMembersUseCase` — mapear role + montar envelope — ✅ Complete (5 testes)

**What**: Use case passa a receber `{page,limit,search?,role?}`, mapeia `admin→mjv-admin`/`member→mjv-member`, retorna `{data,total,page,limit}`.
**Where**: `apps/api-app/src/application/mjv-assignment/list-mjv-members.usecase.ts`
**Depends on**: T2
**Reuses**: envelope de `application/system-error/list-system-errors.usecase.ts`
**Requirement**: INTMJV-03, INTMJV-05, INTMJV-06

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Input `{page,limit,search?,role?:'admin'|'member'}`; output `{data,total,page,limit}`
- [ ] `role` mapeado: admin→`mjv-admin`, member→`mjv-member`, ausente→`undefined`
- [ ] Repassa `search` e `appRole` ao `repo.findAll`; devolve `page`/`limit` no envelope
- [ ] Teste unit (in-memory repo) cobre: mapeamento de role, ausência de role, envelope correto, repasse de search
- [ ] Gate check passes: `pnpm --filter api-app test`
- [ ] Test count: todos os testes do arquivo passam (sem deleções silenciosas)

**Tests**: unit (in-memory repository)
**Gate**: quick

**Commit**: `feat(api-app): use case de listagem paginada de internos MJV`

---

### T5: DTO `ListInternalMembersSchema` (Zod) [P] — ✅ Complete (8 testes vitest)

**What**: Criar schema de query: `page`/`limit` (espelha system-errors) + `search?` + `role: enum['admin','member']?`.
**Where**: `apps/api-app/src/presentation/admin/mjv-assignments/dto/list-internal-members.dto.ts`
**Depends on**: None
**Reuses**: `presentation/admin/system-errors/dto/list-system-errors.dto.ts`
**Requirement**: INTMJV-01, INTMJV-04, INTMJV-05

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `page` (int min1 default1), `limit` (int min1 max100 default10) via `z.coerce`
- [ ] `search: z.string().trim().min(1).optional()`
- [ ] `role: z.enum(['admin','member']).optional()`
- [ ] Teste unit: defaults aplicados, `limit>100` rejeita, `role` inválido rejeita, `search` trim
- [ ] Gate check passes: `pnpm --filter api-app test`
- [ ] Test count: todos os testes do arquivo passam (sem deleções silenciosas)

**Tests**: unit
**Gate**: quick

**Commit**: `feat(api-app): DTO de query p/ listagem de internos`

---

### T6: Controller — rota `internal-members` + wiring + integração — ✅ Complete (14 unit + 5 integração)

**What**: Renomear `@Get('mjv-members')` → `@Get('internal-members')`, parsear `@Query()` com `ListInternalMembersSchema` e chamar o use case; manter guard.
**Where**: `apps/api-app/src/presentation/admin/mjv-assignments/mjv-assignments.controller.ts`
**Depends on**: T3, T4, T5
**Reuses**: padrão `@Query()`+Zod+`ValidationError` de `system-errors.controller.ts:14–22`; `RolesGuard`/`@Roles('mjv-admin')` já no controller
**Requirement**: INTMJV-02, INTMJV-03, INTMJV-10, INTMJV-09

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Rota é `GET /admin/members/internals` (antiga `mjv-members` removida)
- [ ] `safeParse` falho → `ValidationError` (400)
- [ ] Chama `listAll.execute(parsed.data)` e retorna o envelope
- [ ] Teste integração (supertest): 200 com envelope `{data,total,page,limit}`; 403 sem `mjv-admin`; 400 com `role` inválido; paginação (limit=10) respeitada
- [ ] Gate check passes: `pnpm --filter api-app test:integration`
- [ ] Test count: todos os testes da suíte passam (sem deleções silenciosas)

**Tests**: integration (supertest)
**Gate**: full

**Commit**: `feat(api-app): endpoint GET /admin/members/internals paginado`

---

### T7: `UserRepository.upsert` grava `last_access_at` a cada login — ✅ Complete (2 testes) ⚠️ ver achado de auth

**What**: Setar `lastAccessAt: new Date()` no `create` e adicionar `update` do timestamp no branch de usuário existente (hoje retorna sem atualizar).
**Where**: `apps/api-app/src/infrastructure/prisma/user.repository.ts`
**Depends on**: T1
**Reuses**: estrutura `withTenant`/`tx` existente no `upsert`
**Requirement**: INTMJV-12

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Branch `create` inclui `lastAccessAt: new Date()`
- [ ] Branch `existing` executa `tx.user.update({ where:{id}, data:{ lastAccessAt: new Date() } })` antes de retornar
- [ ] Confirmado que `POST /internal/users/provision` (ProvisionUserUseCase) é chamado em **todo** login (Google + demais fluxos); registrar achado no SUMMARY
- [ ] Teste unit (mock prisma/tx): create seta timestamp; existing dispara update
- [ ] Gate check passes: `pnpm --filter api-app test`
- [ ] Test count: todos os testes do arquivo passam (sem deleções silenciosas)

**Tests**: unit (mock de `PrismaService`/tx)
**Gate**: quick

**Commit**: `feat(api-app): registra last_access_at do usuário a cada login`

---

### T8: Hook `useInternalMembers` (evolução de `useMjvMembers`) [P] — ✅ Complete (5 testes)

**What**: Renomear hook/arquivo; novo path `/app/admin/members/internals`; aceitar `{page,limit,search,role}`; consumir envelope; mapear `lastAccessAt→last_access_at`.
**Where**: `apps/web/src/features/admin/hooks/use-mjv-members.ts` → `use-internal-members.ts`
**Depends on**: T6
**Reuses**: `apiFetch`, `useAuth`, tipo `Member`
**Requirement**: INTMJV-07, INTMJV-10

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Hook monta querystring com `page`/`limit`/`search`/`role` e chama `/app/admin/members/internals`
- [ ] Tipa resposta `{data:MjvMemberDto[];total;page;limit}`; DTO ganha `lastAccessAt`
- [ ] Map → `last_access_at: dto.lastAccessAt ?? null`
- [ ] Expõe `total`, `page`, `setPage`, `search`, `setSearch`, `role`, `setRole`, `loading`
- [ ] Referências antigas (`useMjvMembers`/path antigo) atualizadas
- [ ] Teste unit (vitest): querystring correta, mapeamento do envelope e de lastAccessAt
- [ ] Gate check passes: `pnpm --filter web test`
- [ ] Test count: todos os testes do arquivo passam (sem deleções silenciosas)

**Tests**: unit (vitest/jsdom)
**Gate**: quick

**Commit**: `feat(web): hook useInternalMembers consumindo endpoint paginado`

---

### T9: UI — paginação + busca/role server-side + remoção do mock — ✅ Complete (wrapper InternalMembersDrillIn, 7 testes; suíte web 189 verde)

**What**: Ligar busca (debounce) e seletor de role ao hook (server-side), adicionar controles de página e remover uso do mock de internos nessa tela.
**Where**: `apps/web/src/features/settings/components/MembersList.tsx`, `apps/web/src/features/settings/SettingsView.tsx`
**Depends on**: T8
**Reuses**: componentes existentes da tela (`MembersList`), padrões de input/select da UI
**Requirement**: INTMJV-08, INTMJV-07

**Tools**:
- MCP: NONE
- Skill: `aira-ux-writing` (revisar microcopy de busca/paginação/empty state, PT-BR sentence case)

**Done when**:
- [ ] Input de busca (com debounce) e seletor de role acionam o hook; lista reflete resultados do backend
- [ ] Controles de página (anterior/próxima) baseados em `total`/`limit` (10/página)
- [ ] Mock de internos (`permissions-mock-data.ts`) não é mais usado por essa tela
- [ ] Coluna "último acesso" exibe `last_access_at` (ou estado vazio quando null)
- [ ] Teste unit (vitest/jsdom): render de controles de paginação + atualização ao mudar página/busca/role
- [ ] Gate check passes: `pnpm --filter web test`
- [ ] Test count: todos os testes do arquivo passam (sem deleções silenciosas)

**Tests**: unit (vitest/jsdom)
**Gate**: quick

**Commit**: `feat(web): tela de internos paginada com busca/role no backend`

---

### T10: Verificar gateway + ausência de outros consumidores do path antigo [P] — ✅ Complete (gateway genérico, sem mudança; e2e admin-guards corrigido p/ internal-members)

**What**: Confirmar que o api-gateway faz proxy genérico (sem allowlist citando `mjv-members`) e que nenhum outro código/teste consome `/admin/mjv-members`.
**Where**: `apps/api-gateway/src/routes/*` (inspeção) + busca no repo
**Depends on**: T6
**Reuses**: configuração de proxy existente do gateway
**Requirement**: INTMJV-10

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Confirmado proxy genérico OU ajustada a rota do gateway se houver allowlist explícita
- [ ] `grep` por `mjv-members` no repo não retorna consumidores ativos remanescentes (fora de docs/.specs)
- [ ] Gate check passes: `pnpm --filter api-gateway typecheck` (se houver mudança) ou nenhuma mudança necessária
- [ ] Achado registrado no SUMMARY

**Tests**: none (verificação/config)
**Gate**: build

**Commit**: `chore(api-gateway): valida proxy do endpoint internal-members` (somente se houver mudança)

---

## Parallel Execution Map

```
Phase 1 (Parallel):
  ├── T1 [P]  (schema + migração)
  ├── T2 [P]  (domínio: tipos + interface)
  └── T5 [P]  (DTO Zod)

Phase 2 (Parallel) — após T1,T2:
  ├── T3      (prisma repo)         deps T1,T2
  ├── T4      (use case)            deps T2
  └── T7 [P]  (last_access upsert)  deps T1

Phase 3 (Sequential):
  T6  (controller)                  deps T3,T4,T5

Phase 4 (Parallel) — após T6:
  ├── T8 [P]  (hook)
  └── T10 [P] (gateway/consumers)

Phase 5 (Sequential):
  T9  (UI)                          deps T8
```

**Nota de parallel-safety**: T6 usa testes de integração (single-fork, 30s) e fica sozinho na sua fase. Demais `[P]` são unit (parallel-safe) ou apps distintos (api-app vs web vs gateway).

---

## Validação pré-aprovação

### Check 1 — Granularidade

| Task | Escopo | Status |
| ---- | ------ | ------ |
| T1 | 1 campo schema + 1 migração | ✅ Granular |
| T2 | 2 arquivos de tipo/interface coesos | ✅ Granular |
| T3 | 1 método de 1 repositório | ✅ Granular |
| T4 | 1 use case | ✅ Granular |
| T5 | 1 DTO | ✅ Granular |
| T6 | 1 endpoint (1 método controller) | ✅ Granular |
| T7 | 1 método (upsert) | ✅ Granular |
| T8 | 1 hook | ✅ Granular |
| T9 | UI da tela de internos (2 arquivos coesos) | ⚠️ OK (coeso — paginação+busca da mesma tela) |
| T10 | verificação/config | ✅ Granular |

### Check 2 — Diagram ↔ Definition Cross-Check

| Task | Depends on (corpo) | Diagrama mostra | Status |
| ---- | ------------------ | --------------- | ------ |
| T1 | None | (raiz) | ✅ Match |
| T2 | None | (raiz) | ✅ Match |
| T5 | None | (raiz) | ✅ Match |
| T3 | T1, T2 | T1,T2→T3 | ✅ Match |
| T4 | T2 | T2→T4 | ✅ Match |
| T7 | T1 | T1→T7 | ✅ Match |
| T6 | T3, T4, T5 | T3,T4,T5→T6 | ✅ Match |
| T8 | T6 | T6→T8 | ✅ Match |
| T10 | T6 | T6→T10 | ✅ Match |
| T9 | T8 | T8→T9 | ✅ Match |

`[P]` no mesmo fase não dependem entre si: Phase1 (T1,T2,T5) independentes ✅; Phase2 (T3,T4,T7) — T3 e T4 não dependem um do outro, T7 idem ✅; Phase4 (T8,T10) independentes ✅.

### Check 3 — Test Co-location

| Task | Camada criada/modificada | Maturidade exige (TESTING.md) | Task diz | Status |
| ---- | ------------------------ | ----------------------------- | -------- | ------ |
| T1 | prisma schema/migração | none | none | ✅ OK |
| T2 | domain (só tipos/interface) | none | none | ✅ OK |
| T3 | infrastructure (repo) | unit (mock) | unit | ✅ OK |
| T4 | application (use case) | unit | unit | ✅ OK |
| T5 | presentation (DTO) | unit | unit | ✅ OK |
| T6 | presentation (controller) | integration | integration | ✅ OK |
| T7 | infrastructure (repo) | unit (mock) | unit | ✅ OK |
| T8 | web (hook) | unit | unit | ✅ OK |
| T9 | web (componentes) | unit | unit | ✅ OK |
| T10 | gateway (config/verif.) | none | none | ✅ OK |

Todas as checagens ✅ — nenhum item bloqueante.

---

## Requirement Coverage

| Requirement | Tasks |
| ----------- | ----- |
| INTMJV-01 (paginação 10) | T2, T3, T4, T5, T6 |
| INTMJV-02 (filtro appRole + guard) | T3, T6 |
| INTMJV-03 (envelope + campos) | T4, T6 |
| INTMJV-04 (busca por nome) | T2, T3, T4, T5 |
| INTMJV-05 (filtro role admin/member) | T2, T4, T5 |
| INTMJV-06 (search + role combinados) | T3, T4 |
| INTMJV-07 (hook consome envelope) | T8, T9 |
| INTMJV-08 (remoção do mock) | T9 |
| INTMJV-09 (last_access_at no contrato) | T2, T3, T4, T6 |
| INTMJV-10 (rename endpoint) | T6, T8, T10 |
| INTMJV-11 (coluna + migração) | T1 |
| INTMJV-12 (gravar last_access no login) | T7 |

**Cobertura:** 12/12 requisitos mapeados a tarefas ✅

---

### T11: Ligar `provision` no fluxo Google SSO redirect (api-auth) — descoberta em T7 — ✅ Complete (47 testes api-auth)

**What**: Chamar `appProvision.provisionUser(...)` no `GoogleSsoCallbackUseCase` (espelhando o One Tap), para que o `upsert`/`last_access_at` ocorra também no login via redirect Google.
**Where**: `apps/api-auth/src/application/use-cases/google-sso-callback.use-case.ts` (+ spec) + verificar wiring de `APP_PROVISION_PORT` no módulo
**Depends on**: T7
**Reuses**: padrão de `google-verify.use-case.ts:38-46` (try/catch → erro de provisionamento) + `app-provision.client.ts`
**Requirement**: INTMJV-12

**Decisão de escopo**: **NÃO** ligar no `email-password-login.use-case.ts` — esse fluxo rejeita emails @mjv.com.br (internos não entram por senha) e `provision` defaultaria `appRole='mjv-member'`, arriscando mis-provisão de clientes. Cobertura para internos = dois caminhos Google (One Tap já + SSO redirect agora).

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `GoogleSsoCallbackUseCase` injeta `APP_PROVISION_PORT` e chama `provisionUser({ keycloakId: claims.sub, email: claims.email, name: claims.name })` após `ensureUserRole`, em try/catch (→ `UserProvisioningError`)
- [ ] Wiring do provider confirmado no módulo do api-auth
- [ ] Teste unit (vitest) cobre: provisionUser é chamado com os claims no callback bem-sucedido
- [ ] Gate check passes: `pnpm --filter api-auth test`
- [ ] Test count: todos os testes da suíte passam (sem deleções silenciosas)

**Tests**: unit (vitest)
**Gate**: quick

**Commit**: `feat(api-auth): provisiona usuário no login Google SSO redirect`

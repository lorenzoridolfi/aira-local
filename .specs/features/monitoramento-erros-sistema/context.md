# Context — decisões de gray areas (Monitoramento de erros de sistema)

Decisões capturadas do usuário durante a fase Specify (2026-06-03).

## 1. Convenção de rota + paginação

**Decisão:** Espelhar a feature irmã `monitoramento-atividades-recentes` (audit-events) — **conforme o código que de fato foi implementado** (não o design original).

- **Rota:** `GET /admin/system-errors` (paralela a `GET /admin/audit-events`).
- **Query params:** `page` (default 1), `limit` (default 10, teto 100).
- **Resposta:** `{ data, total, page, limit }` (envelope idêntico ao audit-events shippado).
- `totalPages` é **derivado no frontend** (`Math.ceil(total/limit)`), não vem na resposta.

**Por quê:** É literalmente "o outro feed" da mesma tela de monitoramento — mesmo padrão de
feed mockado no backend. A spec de `monitoramento-atividades-recentes` já listou "Erros de
sistema" como Out of Scope, então esta é a continuação natural. Máxima consistência: mesmo
shape de envelope, mesmos defaults, mesma validação Zod (422) e mesmo `RolesGuard`/`@Roles('mjv-admin')`.

> **Correção importante (descoberta na exploração do código):** o *design* de audit-events
> propunha `page`/`pageSize` → `{ items, page, pageSize, total, totalPages }`. Mas o **código que
> realmente shippou** (branch atual `feat/audit-events-paginated`) registrou uma `SPEC_DEVIATION` e
> adotou `page`/**`limit`** → **`{ data, total, page, limit }`** para alinhar com a feature
> `tenant-usage` no **mesmo screen** (`UsageTable`). Verificado em:
> `apps/api-app/src/presentation/admin/audit-events/dto/list-audit-events.dto.ts`,
> `application/audit-event/list-audit-events.usecase.ts`,
> `domain/audit-event/audit-event.repository.ts`.
> Para consistência **real** no mesmo screen, esta feature segue o código shippado (`page`/`limit`/`{data,total,page,limit}`),
> **não** o preview desatualizado mostrado na pergunta da fase Specify.

## 2. Escopo

**Decisão:** Backend + frontend.

- **P1 (backend):** endpoint paginado servindo os erros mockados no backend.
- **P2 (frontend):** conectar `FullListDrawer > JobsList` e `JobsFeed` ao endpoint, removendo o
  consumo de `MOCK_FAILING_JOBS` no caminho da lista (mock local sai do caminho da lista).

**Por quê:** Mesmo escopo da feature irmã de audit-events; entrega a substituição efetiva do mock na UI.

## 3. Origem dos dados (real vs mock)

**Decisão:** **Todos os campos mockados no backend.** O `schema.prisma` **não tem** model de
job/erro/falha (models existentes confirmados: Tenant, User, Workspace, WorkspaceMember, Upload,
UploadPart, Document, Plan, MjvCustomerAssignment, EmailScenario, EmailMessage). Não há origem
persistida nem para `job_type`/`error_message`/`failed_at` nem para o vínculo de tenant
(o mock usa ids fabricados como `tenant-itau`, não UUIDs reais de `Tenant`).

**Por quê:** Atende "Caso não encontre algum dado no prisma, deixe-o mockado." Como nenhum campo
tem origem, o mock é integral, isolado num único ponto (`// @mock — substituir por Prisma quando
o model de jobs/erros existir`), paginado em memória. Contrato idêntico ao de uma futura
implementação Prisma.

## Referências de código (descobertas na exploração)

- Tipo do item de erro: `apps/web/src/mocks/dashboard-mock-data.ts:48-55` (`FailingJobGlobal`).
- Mock atual (14 itens): `apps/web/src/mocks/dashboard-mock-data.ts:129-144` (`MOCK_FAILING_JOBS`).
- Hook: `apps/web/src/features/admin/hooks/use-dashboard.ts:55-61` (`useFailingJobs(limit?)` → `useMockResource`).
- Preview (3 itens): `apps/web/src/features/settings/components/uso-global/feeds/JobsFeed.tsx:20-54`.
- Lista completa (drawer): `apps/web/src/features/settings/components/uso-global/FullListDrawer.tsx` → `JobsList()` (118-142).
- **Feature irmã a espelhar:** `.specs/features/monitoramento-atividades-recentes/{spec,design,tasks}.md`
  (rota `/admin/audit-events`, mock isolado no backend, paginação em memória, frontend P2).
- Padrão de controller admin + guard: `apps/api-app/src/presentation/admin/...`, `common/guards/roles.guard.ts`, `common/roles.ts`.

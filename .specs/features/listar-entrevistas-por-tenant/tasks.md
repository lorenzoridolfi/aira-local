# Tasks — Listar entrevistas por tenant

Ordem: backend (modelo→migração→resolver→criação→listagem→teste), gateway, front.

## T1 — Coluna `tenant_id` no modelo Entrevista  [R1]
- **Where:** `apps/api-personas-sinteticas-quali/models.py` (classe `Entrevista`)
- **Done when:** `tenant_id: Mapped[Optional[str]]` String(36), nullable, index
- **Depends on:** —

## T2 — Migração alembic add tenant_id + backfill  [R1]
- **Where:** `alembic/versions/<nova>_add_tenant_id_to_entrevistas.py`
- **Reuses:** padrão de `b2c3d4e5f6a7_add_user_id_to_data_entities.py`
- **Done when:** `down_revision='c3d4e5f6a7b8'`; add_column + `UPDATE … SET tenant_id='0000…' WHERE tenant_id IS NULL` + create_index; downgrade inverso; `alembic upgrade head` aplica sem erro
- **Depends on:** T1

## T3 — Funções cross-schema (public.users / mjv_customer_assignments)  [R6, R7]
- **Where:** `apps/api-personas-sinteticas-quali/db.py`
- **Done when:** `get_tenant_for_user(sub)` (SELECT em `public.users` por `keycloak_id`) e `mjv_assigned(sub, customer_id)` (EXISTS em `public.mjv_customer_assignments` JOIN `public.users`), via `text()`; tolerantes a ausência
- **Depends on:** —

## T4 — Dependency `get_resolved_tenant_id`  [R6, R7]
- **Where:** `apps/api-personas-sinteticas-quali/auth_dependency.py`
- **Reuses:** T3, header `x-app-roles`/`x-user-sub`/`x-customer-id`
- **Done when:** MJV (`mjv-*`) → `x-customer-id` validado (400 sem header, 403 se não atribuído); tenant (`customer-*`) → `public.users.tenant_id`; fallback `0000…`. `get_current_user_id` intacto
- **Depends on:** T3

## T5 — Carimbar tenant_id na criação  [R1]
- **Where:** `routes/entrevistas.py` (iniciar + v2), `services/entrevista.py`, `db.py::criar_entrevista`
- **Reuses:** T4
- **Done when:** rotas de iniciar injetam `get_resolved_tenant_id`; `criar_entrevista` aceita e grava `tenant_id`
- **Depends on:** T1, T4

## T6 — `GET /entrevistas` filtra por tenant resolvido  [R2]
- **Where:** `routes/entrevistas.py::listar_entrevistas`, `services/entrevista.py::listar_entrevistas`, `db.py::listar_entrevistas`
- **Reuses:** T4
- **Done when:** rota usa `get_resolved_tenant_id`; `db.listar_entrevistas` filtra `WHERE tenant_id == :tenant`
- **Depends on:** T1, T4

## T7 — Testes backend (resolução + isolamento)  [R2, R6, R7]
- **Where:** `apps/api-personas-sinteticas-quali/tests/`
- **Reuses:** padrão pytest existente (`tests/`, `pytest.ini`)
- **Done when:** cobre (a) tenant user → tenant_id de `public.users`; (b) MJV com `x-customer-id` válido vs 403/400; (c) isolamento entre 2 tenants na listagem
- **Gate:** `pytest` do serviço passa
- **Depends on:** T5, T6

## T8 — Gateway encaminha `x-customer-id`  [R8]
- **Where:** `apps/api-gateway/src/plugins/tenant-context.ts` (+ teste se houver)
- **Done when:** `x-customer-id` do cliente é preservado/encaminhado ao upstream personas; não derivado do JWT; demais headers inalterados
- **Gate:** testes do gateway passam
- **Depends on:** —

## T9 — Serviço front `fetchEntrevistas` (+ x-customer-id)  [R3, R8]
- **Where:** `apps/web/src/features/research/services/entrevistas-api.ts` (novo)
- **Reuses:** `apiFetch` (`@/lib/api`), padrão de `personas-api.ts`
- **Done when:** `fetchEntrevistas(token, customerId?)` → `GET /personas/entrevistas` com header `x-customer-id` quando informado; tipo `EntrevistaDTO`
- **Depends on:** —

## T10 — Wire HomeQualiView ao endpoint real  [R3, R4, R8]
- **Where:** `apps/web/src/features/synthetic-users/components/HomeQualiView.tsx`
- **Reuses:** `useAuth` (token), `useTenant` (currentTenantId), map → `QualiCardData`
- **Done when:** remove `MOCK_RESEARCHES`; carrega via `fetchEntrevistas(token, currentTenantId)`; loading/empty/erro tratados; busca opera sobre dados reais
- **Depends on:** T9

## T11 — Teste front HomeQualiView  [R3, R4]
- **Where:** colocate test do componente (vitest — ver memória do projeto)
- **Done when:** mocka `fetchEntrevistas`, valida render da lista + empty-state
- **Gate:** suíte web (vitest) do escopo passa
- **Depends on:** T10

## Gate final
- Backend: `pytest` verde; `alembic upgrade head` ok.
- Gateway: testes verdes.
- Front: vitest do escopo verde; tela lista entrevistas reais do tenant resolvido.

# Design — Listar entrevistas por tenant

> Decisões consolidadas em `context.md`.

## Fluxo alvo

```
Web (HomeQualiView)
  └─ apiFetch GET /personas/entrevistas  (+ header x-customer-id = currentTenantId)
        └─ Gateway (injeta x-user-sub, x-app-roles do JWT; encaminha x-customer-id)
              └─ api-personas-sinteticas-quali GET /entrevistas
                    └─ resolve_tenant_id(x-user-sub, x-app-roles, x-customer-id):
                         • customer-*               → public.users.tenant_id (keycloak_id = sub)
                         • mjv-admin + x-customer-id → o customer (cross-tenant; SEM validar atribuição)
                         • mjv-member + x-customer-id → validado em mjv_customer_assignments (403 se não atribuído)
                         • mjv-* sem seleção        → customer mais recente em mjv_customer_assignments
                         • sem match                → 0000… (fallback dev)
                    └─ db.listar_entrevistas(tenant_id)  ── WHERE tenant_id = :tenant
```

## Backend — `api-personas-sinteticas-quali`

### 1. Modelo (`models.py`)
Adicionar a `Entrevista`:
```python
tenant_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
```

### 2. Migração alembic (espelha `b2c3d4e5f6a7_add_user_id_to_data_entities.py`)
Nova revisão `down_revision = 'c3d4e5f6a7b8'`:
```python
DEV_TENANT = '00000000-0000-0000-0000-000000000000'
op.add_column('entrevistas', sa.Column('tenant_id', sa.String(36), nullable=True), schema='personas')
# backfill: entrevistas existentes vão para o tenant default de dev
op.execute(f"UPDATE personas.entrevistas SET tenant_id = '{DEV_TENANT}' WHERE tenant_id IS NULL")
op.create_index('ix_entrevistas_tenant_id', 'entrevistas', ['tenant_id'], schema='personas')
```
`downgrade` faz o inverso (drop index + drop column).

### 3. Resolução de tenant cross-schema (`tenant_resolver.py` novo + `auth_dependency.py`)
DEV_TENANT = `00000000-0000-0000-0000-000000000000`.

Leitura read-only do schema `public` pela mesma engine (SQLAlchemy `text()`), sem
modelar as tabelas do api-app:
```python
# db.py (novas funções read-only ao schema public)
def get_tenant_for_user(keycloak_sub: str) -> Optional[str]:
    # SELECT tenant_id, id FROM public.users WHERE keycloak_id = :sub
def mjv_assigned(keycloak_sub: str, customer_id: str) -> bool:
    # EXISTS: public.mjv_customer_assignments j JOIN public.users u
    #         WHERE u.keycloak_id = :sub AND j.mjv_user_id = u.id AND j.customer_id = :customer
```
```python
# auth_dependency.py
def get_resolved_tenant_id(request: Request) -> str:
    sub   = request.headers.get("x-user-sub")  # 401 se ausente
    roles = (request.headers.get("x-app-roles") or "").split(",")
    is_mjv = any(r.strip() in ("mjv-admin", "mjv-member") for r in roles)
    if is_mjv:
        customer = request.headers.get("x-customer-id")
        if customer:
            if "mjv-admin" in roles:
                return customer  # cross-tenant total: honra sem validar atribuição
            if not db.mjv_assigned(sub, customer):
                raise HTTPException(403, "MJV user não atribuído a este customer")
            return customer
        # sem seleção: customer mais recente das assignments (graceful, sem 400)
        return db.get_default_customer_for_mjv(sub) or DEV_TENANT
    tenant = db.get_tenant_for_user(sub) if sub else None
    return tenant or DEV_TENANT
```
> `get_current_user_id` permanece intacto (autoria/personas continuam por `user_id`).

### 4. Criação carimba tenant
- `routes/entrevistas.py`: `iniciar_entrevista` e `iniciar_entrevista_v2` recebem
  `tenant_id: str = Depends(get_resolved_tenant_id)` e repassam ao service.
- `services/entrevista.py`: `iniciar_entrevista(...)` e `iniciar_entrevista_v2_stream(...)`
  recebem `tenant_id` e passam a `db.criar_entrevista(..., tenant_id=tenant_id)`.
- `db.criar_entrevista(...)`: novo kwarg `tenant_id=None`, gravado no `Entrevista(...)`.

### 5. Listagem por tenant
- `routes/entrevistas.py::listar_entrevistas`: dependency `tenant_id = Depends(get_resolved_tenant_id)`.
- `services/entrevista.py::listar_entrevistas(tenant_id)` → `db.listar_entrevistas(tenant_id)`.
- `db.listar_entrevistas(tenant_id)`: `WHERE Entrevista.tenant_id == tenant_id`.

> **Nota de não-regressão:** os GETs por `entrevista_id` (`/progresso`, `/resultados`,
> `/pdf`, `DELETE`) continuam filtrando por `user_id`. Migração para tenant fica como
> follow-up (fora do escopo desta entrega).

## Gateway — `api-personas-sinteticas-quali` upstream
- `plugins/tenant-context.ts` hoje remove headers de entrada e re-deriva do JWT.
  Garantir que **`x-customer-id` do cliente seja preservado/encaminhado** ao upstream
  (não é derivado do JWT; vem do `TenantProvider`). Validar que o plugin não o apaga;
  se houver allowlist de headers, incluir `x-customer-id`.
- Não alterar o bypass de `x-tenant-id` (resolução agora é no serviço de personas).

## Frontend — `apps/web`

### 6. Enviar `x-customer-id`
- `lib/api.ts` (`apiFetch`) ou a chamada específica de entrevistas inclui
  `x-customer-id: currentTenantId` quando `useTenant().currentTenantId` existir.
  Preferência: setar só na chamada de entrevistas para não impactar outras rotas.

### 7. Serviço de API
Novo `features/research/services/entrevistas-api.ts` (ou extensão de `personas-api.ts`):
```ts
interface EntrevistaDTO { id: string; nome: string; status: string; criado_em: string; total_personas: number; processadas: number; }
fetchEntrevistas(token, customerId?) => apiFetch<EntrevistaDTO[]>(`/personas/entrevistas`,
  { token, headers: customerId ? { 'x-customer-id': customerId } : undefined })
```

### 8. Mapeamento → `QualiCardData`
```ts
{ id, title: nome, generated_at: criado_em, participants: total_personas }
```
(O tipo `QualiCardData` vive em `features/research/components/QualiCard.tsx`.)

### 9. `HomeQualiView`
- Remover `MOCK_RESEARCHES`; usar hook (`useEffect` + token do AuthProvider +
  `currentTenantId` do `useTenant`) que chama `fetchEntrevistas`, com `isLoading`/`error`/dados.
- Manter o filtro de busca por texto sobre os dados reais.
- Repassar `isLoading` real ao `SyntheticUsersGrid` e empty-state quando vazio.

## Riscos

- **Entrevistas legadas sem tenant** somem da lista; backfill para `0000…` cobre.
- Mudar a dependency de `listar_entrevistas` de user→tenant altera contrato; cobrir por teste.
- **Cross-schema coupling:** personas passa a depender do schema `public` (api-app).
  Mitigar com SQL `text()` mínimo e tolerância a ausência (fallback `0000…`).
- **Gateway pode apagar `x-customer-id`** no `tenant-context` — verificar e encaminhar.

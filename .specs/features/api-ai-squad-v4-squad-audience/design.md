# Design — audiência do squad (N:N)

Spec: `spec.md` (AUD-01..13, D-1..D-10).

## Modelo de dados (`ai_crew`)

```
squad(id, slug UNIQUE, published_version_id, created_at, created_by,
      archived_at, archived_by, all_clients bool=false, personalizar bool=false)   -- sem tenant_id
squad_tenant(squad_id FK squad ON DELETE CASCADE, tenant_id text, created_at, created_by,
             PK(squad_id, tenant_id))  + ix_squad_tenant_tenant_id(tenant_id)
```

Visibilidade de um squad para o tenant `t` (D-10):
`archived_at IS NULL AND (all_clients OR EXISTS(squad_tenant WHERE squad_id = squad.id AND tenant_id = t))`.
"MJV sem cliente" (`Principal.unscoped`) pula o segundo termo.

## Migração `v4_0004_squad_audience` (Alembic da v4)

Upgrade, em ordem e numa transação:
1. `CREATE TABLE squad_tenant` + índice; `ADD COLUMN all_clients`, `personalizar`.
2. Colisões (D-3): `UPDATE squad SET slug = slug || '-' || left(tenant_id, 8)` onde
   `tenant_id IS NOT NULL` e existe um squad compartilhado com o mesmo slug. Se o slug novo
   também colidir, aborta com mensagem que lista os slugs.
3. `INSERT INTO squad_tenant(squad_id, tenant_id, created_at, created_by) SELECT id, tenant_id,
   now(), created_by FROM squad WHERE tenant_id IS NOT NULL`.
4. `DROP INDEX uq_squad_slug_compartilhado, uq_squad_slug_do_tenant, ix_ai_crew_squad_tenant_id`;
   `DROP COLUMN squad.tenant_id`; `ADD CONSTRAINT uq_squad_slug UNIQUE(slug)`.

Cada passo é idempotente (`IF EXISTS`/`IF NOT EXISTS`), porque bancos antigos podem não ter
tudo. O downgrade faz o caminho inverso (AUD-04): não desfaz as renomeações e perde `all_clients`
e `personalizar`.

`squad_tenant` entra em `OWN_TABLES`. `squad` continua fora do metadata da v4, então o
autogenerate segue cego para ela, como já é hoje.

## Camadas

### Shared
- `Principal` ganha `unscoped: bool = False`. O `JwtRequestAuthenticator` liga o campo quando
  o papel é cross-tenant (`mjv-admin`) **e** não há `x-customer-id`.
- Função de domínio pura `squad_visible(all_clients, tenant_ids, tenant_id, unscoped) -> bool`
  (admin/domain/audience.py) + entidade `SquadAudience(tenant_ids: frozenset, all_clients,
  personalizar)`.

### Admin (`app/modules/admin`)
- `tables.py`: `squad` deixa de usar `_identity` com `tenant_id` (identidade sem a coluna +
  `all_clients`/`personalizar`). Nova tabela `squad_tenant`.
- `common.py`: `in_library`/`visible_from` devolvem `true()` quando a identidade não tem
  `tenant_id` (só squad). Com isso `reader`/`identities`/`workflow_versions` ficam sem escopo
  para squads sem precisar de um `if kind` em cada lugar.
- `identities.create`: para squad, não grava `tenant_id`. Se `scope.tenant_id`, insere
  `squad_tenant(squad_id, scope.tenant_id)` (AUD-12). `IdentityRow.tenant_id` vira `None` para
  squad.
- `references.resolve` de um corpo de squad usa `LibraryScope.shared()` (D-9).
- Novo port `SquadAudienceRepository` na UoW do admin: `map()`, `get(slug)`,
  `replace(slug, tenant_ids, all_clients, by)`, `set_personalizar(slug, ligado)`. Adapter SQL em
  `persistence/audience.py`.
- Casos de uso `GetAudienceMap`, `ReplaceSquadAudience`, `SetSquadPersonalizar`
  (`use_cases/audience.py`): validam com `tenantIds` sem vazios nem duplicados (dedupe), 404
  para slug inexistente ou arquivado, e invalidam o cache do catálogo pelo slug (o mesmo hook
  do `admin_bridge`, que já é global por slug).
- `catalog.py` (`squads(...)`): filtra com a visibilidade (D-10) e remove a precedência do
  tenant. `ListCatalogSquads` passa `principal.tenant_id` e `principal.unscoped`.
- HTTP `compat/audience_router.py` (prefixo `/squad/catalog`):
  - `GET /audience`: qualquer papel `mjv-*` (403 para os demais);
  - `PUT /squads/{slug}/audience`: `MjvAdmin`;
  - `PUT /squads/{slug}/personalizar`: `MjvAdmin`.
  Corpo camelCase e resposta `{tenantIds, allClients, personalizar}`.

### Orchestration
- `ai_crew_models.SquadRow`: sem `tenant_id`; com `all_clients`/`personalizar`. Novo
  `SquadTenantRow`.
- `workflow_projection`: para squads, `visible_to` vira **só `archived_at IS NULL`**. A
  resolução por slug é única (D-8) e as leituras de run não reavaliam a audiência (AUD-11).
  Experts e métodos continuam com o `visible_to` atual.
- Novo port `SquadAudienceGate.can_run(slug, tenant_id, unscoped) -> bool | None` (`None` =
  squad inexistente). `StartRunUseCase` consulta o gate antes de `get_active`: `False` →
  `ForbiddenError("squad_indisponivel_para_o_cliente")` → 403 (AUD-10).
- `triage_candidates.for_tenant(tenant_id, unscoped)`: publicados, ativos e visíveis (D-10).
- `session_catalog`/`deliverable_catalog`: trocar o `visible_to(SquadRow, tenant)` pelo filtro de
  "ativo", já que o run existente não é reavaliado.

### Front (`apps/web`)
- `use-squad-audience.ts`: `useFetch('/squad/catalog/audience')` só quando `useIsMJV()`. O mapa
  vem do estado. Depois de um `PUT` bem-sucedido, grava a resposta no mapa.

## Riscos
- Os squads compartilhados viram Interno (D-2): os clientes deixam de ver e de executar os 3
  publicados até a associação. Isso é intencional, mas precisa estar no release note.
- A migração no RDS dev/homolog renomeia slugs de tenant. Runs antigos referenciam
  `workflow_id` (o id), não o slug, então continuam legíveis.

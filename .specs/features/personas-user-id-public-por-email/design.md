# Associar entidades de personas ao usuário de `public` (por email) — Design

**Spec**: `.specs/features/personas-user-id-public-por-email/spec.md`
**Context**: `.specs/features/personas-user-id-public-por-email/context.md`
**Status**: Draft

---

## Achados da verificação no RDS dev (read-only, 2026-07-04)

- Tenant `00000000-…-000000000000` **NÃO existe** em `public.tenants`. Tenants reais: `mjv.com.br` (`9fbac780…`, 4 users), `MJV Technology & Innovation` (`…0001`, 1 user), `UAT Cliente Teste` (`dcd8469b…`, 0 users).
- `public.users` no tenant `0000*` = **0 linhas** → inserir órfão lá violaria a FK `users.tenant_id → tenants`.
- Cada email aparece em **exatamente 1 tenant** em `public.users` → **email é único globalmente hoje**; match por email só é determinístico.
- Todos os **donos reais de dados** já existem em `public.users` por email: diogo.miranda (19 grupos, tenant `…0001`), lucas.henriques (11, `9fbac780`), julia.cunha (7, `9fbac780`).
- Lixo de teste a deletar: `personas.users` de email `''` e `test@test.com` (sem match em public), e **2 personas com `user_id='u1'`** (nem existe em `personas.users`).
- Volumes: `personas.users`=8, `grupos_persona`=37, `personas`=126, `entrevistas`=39, `preview_personas`=0.

**Consequência de design:** como a decisão é **não criar** em public (erro 401 se faltar) e todos os donos reais já existem, **a migration não insere nada em `public.users`** → o risco do FK do tenant `0000*` desaparece.

---

## Decisões travadas (context.md + respostas)

1. `user_id` das entidades passa a conter **`public.users.id`**, casado por **email só** (`lower(email)` = `lower(email)`), sem filtro de tenant.
2. Runtime: resolver `public.users.id` por email do header; **se não existir → 401** (sem criação). api-app é quem provisiona usuário no login.
3. Adicionar coluna **`tenant_id`** (String(36), convenção solta, **sem FK**) a `GrupoPersona`, `Persona`, `PreviewPersona`; valor **constante `00000000-0000-0000-0000-000000000000`** (= `DEFAULT_DEV_TENANT_ID`). `Entrevista` **já tem** `tenant_id` e **fica como está** (populado por `get_resolved_tenant_id`; não regride a feature de entrevistas por tenant).
4. Remover a tabela/model `personas.users` e o store de usuário local. Auth desta API sai de cena (headers do gateway seguem como fonte de identidade).
5. Lixo de teste: **deletar** as linhas de entidades cujo dono não resolve para `public.users`.

---

## Architecture Overview

```mermaid
graph TD
    GW[API Gateway] -->|x-user-sub, x-user-email| DEP[auth_dependency.get_current_user_id]
    DEP -->|SELECT id WHERE email| PUB[(public.users - somente leitura)]
    DEP -->|nao achou| E401[HTTP 401]
    DEP -->|public.users.id| ROUTES[routes/*]
    ROUTES --> DB[db.py CRUD]
    DB -->|user_id = public.users.id / tenant_id = 0000*| PERS[(personas.grupos_persona / personas / entrevistas / preview_personas)]
    MIG[Alembic migration nova] -->|delete lixo + remap user_id + add tenant_id + drop users| PERS
    MIG -.->|read-only join por email| PUB
```

Fluxo: identidade continua vindo dos headers do gateway; a **resolução de `user_id`** muda de `personas.users` (lookup+upsert) para `public.users` (lookup por email, sem escrita). As entidades gravam `user_id`=id público e `tenant_id`=constante dev. Uma migration remapeia o histórico e remove a tabela local.

---

## Code Reuse Analysis

| Componente | Local | Como usar |
|---|---|---|
| Leitura cross-schema de `public.*` por SQL cru | `db.py:1391-1449` (`get_tenant_for_user` etc.) | Mesmo padrão (`text()`, tolerante a falha) para o novo `get_public_user_id_by_email` |
| Cache `sub→id` (TTLCache + lock) | `auth_dependency.py:18-40` | Reusar; passar a chavear por **email** (ou manter sub como chave, valor = id público) |
| Constante do tenant dev | `auth_dependency.py:78` `DEFAULT_DEV_TENANT_ID` | Reusar como valor da nova coluna `tenant_id` |
| Padrão de migration com `schema="personas"` | `alembic/versions/*.py` (ex. `e5f6a7b8c9d0`) | Mesmo estilo; ops sempre com `schema="personas"`, `public` só em SQL cru |
| `get_session()` | `database.py:48-59` | Reuso nas funções db |

**Integração:** `public.users` permanece **somente leitura** (SELECT). Nenhuma DDL/estrutura de `public` é tocada; `prisma migrate status` do api-app segue "up to date".

### CONCERNS.md
`env.py` usa `include_schemas=True` **sem** `include_object` → um `--autogenerate` ingênuo enxerga `public` e acusaria drift. **Mitigação:** a migration é **escrita à mão** (não autogenerate), com SQL totalmente qualificado.

---

## Components

### `db.get_public_user_id_by_email` (novo)
- **Purpose**: resolver o `public.users.id` a partir do email (match global, case-insensitive).
- **Location**: `apps/api-personas-sinteticas-quali/db.py`
- **Interface**: `get_public_user_id_by_email(email: str) -> Optional[str]`
  - SQL: `SELECT id FROM public.users WHERE lower(email) = lower(:email) LIMIT 1`
  - Retorna `None` se vazio/ausente; propaga `OperationalError` para o caller tratar 503.
- **Dependencies**: `get_session`, `text`. **Reuses**: padrão de `get_tenant_for_user`.

### `auth_dependency.get_current_user_id` (alterado)
- **Purpose**: resolver o `user_id` do request como `public.users.id`.
- **Location**: `auth_dependency.py:55-74`
- **Novo comportamento**:
  1. lê `email` de `current_user.email` (header `x-user-email`); se vazio → `HTTPException(401, "Email do usuário ausente")`.
  2. cache por email; se hit, retorna.
  3. `db.get_public_user_id_by_email(email)`; `OperationalError` → 503.
  4. se `None` → `HTTPException(401, "Usuário não encontrado")` (**sem upsert**).
  5. cacheia e retorna.
- **Reuses**: TTLCache/lock existentes. **Remove**: dependência de `db.get_user_by_sub`/`db.upsert_user`.

### `models.py` (alterado)
- Adiciona `tenant_id: Mapped[str] = mapped_column(String(36), nullable=False, server_default=DEV_TENANT_ID, index=True)` a `GrupoPersona`, `Persona`, `PreviewPersona`.
- Remove `class User`.

### `db.py` CRUD (alterado)
- `criar_grupo`, `criar_persona`, `inserir_persona`, e o insert de `PreviewPersona` (`db.py:1250`): setar `tenant_id = DEV_TENANT_ID` (constante). (server_default cobre inserts crus; explícito no ORM.)
- **Remove**: `_user_to_dict`, `upsert_user`, `get_user_by_email`, `upsert_credentials_user`, `get_user_by_sub`, e `User` do import de `models`.

### Migration Alembic (novo, head após `i9d0e1f2a3b4`)
Nome: `..._associate_personas_to_public_users.py`. **Transacional, escrita à mão.** Ordem do `upgrade`:
1. **Delete lixo** — para `grupos_persona`, `personas`, `entrevistas`, `preview_personas`:
   `DELETE FROM personas.<t> e WHERE e.user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM personas.users pu JOIN public.users p ON lower(p.email)=lower(pu.email) WHERE pu.id = e.user_id)` — remove rows que não mapeiam (dangling `u1`, `test@test.com`, `''`).
2. **Remap** — `UPDATE personas.<t> e SET user_id = p.id FROM personas.users pu JOIN public.users p ON lower(p.email)=lower(pu.email) WHERE pu.id = e.user_id` (4 tabelas).
3. **Add column** `tenant_id` em `grupos_persona`, `personas`, `preview_personas` (`String(36)`, `server_default=DEV_TENANT_ID`, `nullable=False`) + índice `ix_personas_<t>_tenant_id`. (`entrevistas` já tem.)
4. **Drop table** `personas.users`.
- `downgrade`: recria a tabela `personas.users` (estrutura), remove as colunas `tenant_id` das 3 tabelas e os índices. **Nota:** o remap de `user_id` e o delete de lixo **não são reversíveis** (ids públicos e linhas apagadas) — documentar como migração de dados unidirecional.

### Limpeza
- Remover `scripts/seed_user.py` (semeava usuário local em `personas.users`).
- Atualizar/remover testes que dependem de `personas.users`/`User`/`upsert_user`/`get_user_by_sub`: `tests/conftest.py`, `tests/test_auth.py`, `tests/test_db.py`, `tests/test_isolation.py`, `tests/test_entrevista_iniciar_v2.py`, `tests/test_entrevista_rotas_edicao.py`, `tests/test_questionario_route.py`, `tests/test_tenant_resolver.py` (checar cada). Estratégia: os testes passam a semear linhas em `public.users` (schema de teste) e o auth resolve por email; onde o teste criava `personas.users`, criar `public.users` equivalente.

---

## Data Models

### Coluna nova (3 entidades)
```python
tenant_id: Mapped[str] = mapped_column(
    String(36), nullable=False, server_default="00000000-0000-0000-0000-000000000000", index=True
)
```
- **Relationship**: convenção solta (sem FK), igual a `user_id`. Sempre `0000*` em dev.

### Resolução de identidade (runtime)
```
x-user-email  ─►  public.users(email)  ─►  public.users.id  ─►  user_id gravado
(ausente/none) ─►  HTTP 401
```

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto |
|---|---|---|
| `x-user-email` ausente/vazio | `HTTPException(401)` | 401 claro; nada gravado |
| Email sem linha em `public.users` | `HTTPException(401)` (sem criar) | 401; api-app deve provisionar antes |
| `OperationalError` (RDS/VPN) | `HTTPException(503)` (padrão atual) | 503 temporário |
| Migration: linha não mapeável | Deletada (decisão Q3) | lixo removido |
| Migration: falha no meio | Transação → rollback | sem estado parcial |
| Dois requests, mesmo email | Só leitura em public (sem escrita) | sem corrida |

---

## Tech Decisions

| Decisão | Escolha | Racional |
|---|---|---|
| Chave de match | email só (case-insensitive), sem tenant | tenant `0000*` inexistente; email único global hoje; resolve todos os donos reais |
| Criar em public se faltar? | Não — 401 | Decisão do usuário; evita inventar tenant/app_role; sem risco de FK |
| Valor de `tenant_id` | constante `0000*` | Decisão do usuário; scaffold multi-tenant com default dev |
| `Entrevista.tenant_id` | inalterado | já existe + resolver + feature dependente; fora de escopo |
| FK formal `user_id→public.users` | não | codebase sem FKs; convenção solta mantida (spec `PUB-08`) |
| Migration | escrita à mão | `env.py` sem `include_object` faria autogenerate ver `public` |
| Inserção em public na migration | nenhuma | donos reais já existem; simplifica e evita FK do tenant |

---

## Riscos residuais

- **Dependência de `x-user-email` confiável**: a resolução agora exige email no header. Se o gateway não enviar email consistente, usuários dariam 401. Verificar contrato do gateway (`x-user-email`) antes do deploy. (Runtime; não bloqueia dev/testes.)
- **Emails que colidirem entre tenants no futuro**: hoje únicos; se um dia o mesmo email existir em 2 tenants, `LIMIT 1` fica não-determinístico. Aceito para dev; registrar como dívida.
- **Migration roda também em homolog/prod** quando aplicada lá: o delete/remap é data-driven (deleta só o que não mapeia), mas o comportamento depende dos dados de cada ambiente. Escopo atual = dev.

# Associar entidades de personas ao usuário de `public` (por email) — Tasks

**Design**: `.specs/features/personas-user-id-public-por-email/design.md`
**Status**: ✅ Done — T1–T6 verdes local; T7 aplicado no RDS dev 2026-07-04 (`alembic current`=`j0e1f2a3b4c5`; 200 remaps, 2 lixo deletado, `personas.users` dropada, public intacto/Prisma up-to-date). Commit pendente.

> Baseline final: **430 passed, 2 failed pré-existentes** (`test_config::boto3_regiao`, `test_db::test_listar_grupos`), 22 skipped. A recriação do schema `personas` no conftest (T3) eliminou ~24 falhas antigas do Concern #14.

App: `apps/api-personas-sinteticas-quali` · Test runner: **pytest** (venv `.venv`, py3.13) · Baseline: ~350 testes, **26 falhas de DB pré-existentes** (Concern #14 — não contam como regressão).

Constante: `DEV_TENANT_ID = "00000000-0000-0000-0000-000000000000"`.

## Gate Check Commands

| Gate | Comando | Sucesso |
|---|---|---|
| quick | `cd apps/api-personas-sinteticas-quali && .venv/bin/python -m pytest tests/<arquivo> -q` | arquivo-alvo verde |
| full | `cd apps/api-personas-sinteticas-quali && .venv/bin/python -m pytest -q` | sem falhas **novas** além das 26 conhecidas |
| migração | `.venv/bin/python -m alembic upgrade head` (banco de teste/scratch) + script de verificação | `alembic current` = nova head; contagens conferem |

---

## Execution Plan

### Phase 1 — Fundação (sequencial; arquivos compartilhados)
```
T1 → T2
```
### Phase 2 — Núcleo (sequencial; compartilham db.py/auth)
```
T2 → T3 → T4
```
### Phase 3 — Migração + limpeza (sequencial)
```
T1 ─┐
T4 ─┴→ T5 → T6 → T7(apply, requer aprovação)
```

> Sem tasks `[P]`: quase todas tocam `models.py`, `db.py`, `conftest.py` ou os mesmos arquivos de teste — paralelizar arriscaria conflitos (ver memória `feedback_parallel_agents_git_stash`).

---

## Task Breakdown

### T1: Adicionar `tenant_id` (constante dev) às 3 entidades + constante
**What**: Em `models.py`, criar `DEV_TENANT_ID` e adicionar `tenant_id: Mapped[str]` (String(36), `server_default=DEV_TENANT_ID`, `nullable=False`, `index=True`) a `GrupoPersona`, `Persona`, `PreviewPersona`. **Não** remover `User` ainda. `Entrevista` fica como está.
**Where**: `apps/api-personas-sinteticas-quali/models.py`
**Depends on**: None
**Reuses**: `DEFAULT_DEV_TENANT_ID` (`auth_dependency.py:78`) como valor
**Requirement**: PUB-04 (parcial), decisão tenant `0000*`
**Done when**:
- [ ] `tenant_id` presente nas 3 classes com default `0000*`
- [ ] `Entrevista` inalterada; `User` ainda presente (removido em T5)
- [ ] Import do model não quebra: `.venv/bin/python -c "import models"`
- [ ] Gate quick: `pytest tests/test_db.py -q` sem falhas novas
**Tests**: unit · **Gate**: quick

---

### T2: Resolver `public.users.id` por email + gravar `tenant_id` no CRUD
**What**: Em `db.py`: (a) adicionar `get_public_user_id_by_email(email) -> Optional[str]` (SQL cru read-only: `SELECT id FROM public.users WHERE lower(email)=lower(:email) LIMIT 1`, padrão de `get_tenant_for_user`); (b) setar `tenant_id=DEV_TENANT_ID` em `criar_grupo`, `criar_persona`, `inserir_persona` e no insert de `PreviewPersona` (`db.py:1250`).
**Where**: `apps/api-personas-sinteticas-quali/db.py`
**Depends on**: T1
**Reuses**: `get_session`, `text`, `get_tenant_for_user` (padrão)
**Requirement**: PUB-01, PUB-04
**Done when**:
- [ ] `get_public_user_id_by_email` retorna id p/ email existente, `None` p/ inexistente/vazio
- [ ] Novos grupos/personas/preview gravam `tenant_id=0000*`
- [ ] Teste unit de `get_public_user_id_by_email` (email hit/miss) em `tests/test_db.py`
- [ ] Gate quick: `pytest tests/test_db.py -q` sem falhas novas
**Tests**: unit · **Gate**: quick

---

### T3: Infra de teste — tabela `public.users` no banco de teste
**What**: Em `tests/conftest.py`, criar (no setup do banco isolado) um `public.users` mínimo (`id`, `email`, `name`, `tenant_id`, `app_role`, `keycloak_id`, `status`) e um helper `seed_public_user(email, ...)`. Necessário porque a resolução agora lê `public.users` (hoje os testes só criavam `personas.users`).
**Where**: `apps/api-personas-sinteticas-quali/tests/conftest.py`
**Depends on**: T2
**Reuses**: fixtures `isolated_db`/`client` existentes; `CREATE SCHEMA` já usado no conftest
**Requirement**: PUB-01 (test infra)
**Done when**:
- [ ] `public.users` criada no schema de teste; helper `seed_public_user` disponível
- [ ] Coleta do pytest não quebra: `pytest --collect-only -q`
- [ ] Gate quick: `pytest tests/test_db.py -q` sem falhas novas
**Tests**: none (infra) · **Gate**: quick

---

### T4: `get_current_user_id` resolve por email (401 se ausente/inexistente)
**What**: Em `auth_dependency.py`, reescrever `get_current_user_id`: usar `current_user.email`; vazio → `HTTPException(401)`; `db.get_public_user_id_by_email(email)` (`OperationalError`→503); `None`→`HTTPException(401)` (sem upsert); cache por email. Remover uso de `db.get_user_by_sub`/`db.upsert_user`. Atualizar `tests/test_auth.py` para semear `public.users` (via T3) e cobrir: hit, email ausente→401, sem match→401.
**Where**: `apps/api-personas-sinteticas-quali/auth_dependency.py`, `tests/test_auth.py`
**Depends on**: T2, T3
**Reuses**: TTLCache/lock (`auth_dependency.py:18-40`)
**Requirement**: PUB-01, PUB-05
**Done when**:
- [ ] Resolução por email; 401 em email ausente e em sem-match; 503 em `OperationalError`
- [ ] Nenhuma escrita em `personas.users` no fluxo de auth
- [ ] `tests/test_auth.py` cobre os 3 casos; sem `personas.users`
- [ ] Gate quick: `pytest tests/test_auth.py -q` verde
**Tests**: unit · **Gate**: quick

---

### T5: Remover `User`, store local e `seed_user.py`
**What**: Remover `class User` (`models.py`); remover `_user_to_dict`, `upsert_user`, `get_user_by_email`, `upsert_credentials_user`, `get_user_by_sub` e o `User` do import de `models` (`db.py`); remover `scripts/seed_user.py`. Atualizar/remover testes que usavam `personas.users`/`User`: `tests/test_db.py` (testes de user), `tests/test_isolation.py`, `tests/test_entrevista_iniciar_v2.py`, `tests/test_entrevista_rotas_edicao.py`, `tests/test_questionario_route.py`, `tests/test_tenant_resolver.py`, `tests/conftest.py` (seed que criava `personas.users`).
**Where**: `models.py`, `db.py`, `scripts/seed_user.py` (del), `tests/*`
**Depends on**: T4
**Reuses**: `seed_public_user` (T3) onde os testes precisavam de um usuário
**Requirement**: PUB-11, PUB-12
**Done when**:
- [ ] `grep -rn "class User\|get_user_by_sub\|upsert_user\|personas.users" *.py routes/ tests/` sem ocorrências de runtime
- [ ] `import models` e `import db` funcionam
- [ ] Gate full: `pytest -q` sem falhas **novas** além das 26 conhecidas
**Tests**: unit/integration · **Gate**: full

---

### T6: Migration Alembic (delete lixo + remap + add colunas + drop `users`)
**What**: Nova revisão (down_revision = `i9d0e1f2a3b4`), **escrita à mão**, transacional. `upgrade`: (1) DELETE das linhas das 4 tabelas cujo `user_id` não mapeia por email (`NOT EXISTS (… personas.users JOIN public.users ON lower(email))`); (2) UPDATE `user_id = public.users.id` via join por email nas 4 tabelas; (3) `add_column tenant_id` (String(36), `server_default=DEV_TENANT_ID`, `nullable=False`) + índice em `grupos_persona`/`personas`/`preview_personas`; (4) `drop_table users` (schema personas). `downgrade`: recria `personas.users` (estrutura) + dropa colunas/índices `tenant_id` (remap/delete **não** reversíveis — documentar no docstring).
**Where**: `apps/api-personas-sinteticas-quali/alembic/versions/<nova>.py`
**Depends on**: T1, T5
**Reuses**: estilo de `alembic/versions/e5f6a7b8c9d0_*.py`; SQL de `public` só via `op.execute(text(...))`
**Requirement**: PUB-06, PUB-07(N/A—sem criação), PUB-09, PUB-10, decisão lixo=delete
**Done when**:
- [ ] `alembic upgrade head` roda transacional em banco scratch; `alembic current` = nova head
- [ ] Após upgrade: `personas.users` não existe; 3 tabelas têm `tenant_id` default `0000*`
- [ ] `alembic downgrade -1` recria `users` e remove colunas sem erro
- [ ] `compare_metadata` de `personas` não acusa `users` nem as colunas
**Tests**: none (migração) · **Gate**: migração

---

### T7: Aplicar a migration no RDS dev + verificar (REQUER APROVAÇÃO)
**What**: Aplicar `alembic upgrade head` no RDS dev (`airadb`), com VPN/SSO, e rodar o script de verificação read-only (remap OK, `personas.users` removida, contagens, `prisma migrate status` do api-app segue "up to date").
**Where**: RDS dev (dado) — **não** altera código
**Depends on**: T6
**Reuses**: `dburl.txt`/secret `dev/aira/app`; scripts de verificação do scratchpad
**Requirement**: PUB-03, PUB-10
**Done when**:
- [ ] `alembic current` na RDS = nova head
- [ ] Nenhum `user_id` órfão nas 4 tabelas; `personas.users` inexistente
- [ ] `public.users`/estrutura de `public` intactas; api-app `prisma migrate status` = "up to date"
**Tests**: none · **Gate**: migração
> ⚠️ Mutação em banco dev **compartilhado**. Só executar após **aprovação explícita** do usuário (backup/ciência). Transacional.

**Commit** (por task): `feat(personas): associa entidades ao usuário de public por email` / `refactor(personas): remove tabela users local` / `chore(personas): migration remap user_id + drop personas.users`

---

## Validação pré-aprovação

### Check 1 — Granularidade
| Task | Escopo | Status |
|---|---|---|
| T1 | 1 arquivo (models) — 3 colunas coesas | ✅ |
| T2 | 1 arquivo (db) — 1 função + setter coeso | ✅ |
| T3 | 1 arquivo (conftest) — infra de teste | ✅ |
| T4 | 1 função (auth) + seu teste | ✅ |
| T5 | remoção coesa (1 conceito: user store) | ✅ |
| T6 | 1 migration | ✅ |
| T7 | 1 apply | ✅ |

### Check 2 — Diagrama × Depends on
| Task | Depends (corpo) | Diagrama | Status |
|---|---|---|---|
| T1 | None | raiz | ✅ |
| T2 | T1 | T1→T2 | ✅ |
| T3 | T2 | T2→T3 | ✅ |
| T4 | T2, T3 | T3→T4 (T2 via T3) | ✅ |
| T5 | T4 | T4→T5 | ✅ |
| T6 | T1, T5 | T1,T4→T5→T6 | ✅ |
| T7 | T6 | T6→T7 | ✅ |

### Check 3 — Co-locação de testes (matriz: api-personas = unit/pytest)
| Task | Camada | Matriz exige | Task diz | Status |
|---|---|---|---|---|
| T1 | model | unit | unit | ✅ |
| T2 | db/service | unit | unit | ✅ |
| T3 | test infra | none | none | ✅ |
| T4 | auth dep | unit | unit | ✅ |
| T5 | model/db/test | unit+full | unit/integration | ✅ |
| T6 | migração | none | none | ✅ |
| T7 | apply (dado) | none | none | ✅ |

Todos ✅ — pronto para aprovação.

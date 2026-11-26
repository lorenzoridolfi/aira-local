# Identidade via JWT no api-personas — Tasks

**Design**: `design.md` · **Decisões**: `context.md` · **Spec**: `spec.md`
**Status**: T0–T7 concluídos (ver `SUMMARY.md`); T8 e T9 pendentes
**Serviço**: `apps/api-personas-sinteticas-quali` (todos os caminhos abaixo são relativos a ele)

## Gates (de `.specs/codebase/TESTING.md` + `pyproject.toml`)

```bash
# quick  — sem banco (unit + e2e com dublês)
cd apps/api-personas-sinteticas-quali && .venv/bin/pytest -q tests/unit tests/e2e
# full   — suíte inteira (integration exige Postgres; há falhas pré-existentes — ver T0)
cd apps/api-personas-sinteticas-quali && .venv/bin/pytest -q
```

---

## ⚠ Pré-condição bloqueante

A working tree tem alterações **não commitadas** nos arquivos-alvo (`auth.py`,
`grupos_stream_service.py`, `tests/e2e/test_auth.py`) e ainda em `api-ai-squad/src/{models,tenant}.py`.
Elas removem o `DEFAULT_DEV_TENANT_ID` e adicionam depuração — são **parte do mesmo problema**,
feitas fora desta spec. **T0 resolve isso antes de qualquer edição.** A branch atual é `homolog`.

---

## Execution Plan

### Fase 1 — Base (sequencial)
```
T0
```

### Fase 2 — Seam de auth (T1→T2 no mesmo arquivo; T3 e T7 em paralelo)
```
        ┌→ T1 → T2 ─┐
T0 ─────┼→ T3 ──────┼──→ T4 → T5 → T6
        └→ T7 ──────┴──→ T8
```

### Fase 3 — Entrega
```
T6, T8 → T9
```

---

## Task Breakdown

### ✅ T0: Fixar o ponto de partida (working tree + baseline)

**What**: Decidir o destino das alterações não commitadas nos arquivos-alvo e registrar o número
exato de testes passando/falhando **antes** de qualquer edição.
**Where**: repositório (branch), `apps/api-personas-sinteticas-quali`
**Depends on**: None
**Requirement**: pré-condição de `IDJWT-01..07`

**Done when**:
- [ ] Branch de feature criada a partir de `develop` (não trabalhar em `homolog`)
- [ ] As alterações pendentes foram commitadas, guardadas ou incorporadas — decisão registrada em
      `context.md`; **nenhuma** delas perdida em silêncio
- [ ] `git status --short` conhecido e registrado antes/depois
- [ ] Baseline registrado: saída de `quick` e de `full` (N passed / M failed, com os nomes das
      falhas pré-existentes)

**Tests**: none (medição)
**Gate**: full (só para medir)

---

### ✅ T1: `get_current_user_id` lê `x-user-sub` (fim do lookup por e-mail)

**What**: A dependência passa a devolver o `x-user-sub` (que já é `public.users.id`); some o
`TTLCache`, o lock, `clear_user_id_cache` e o import de `cachetools`.
**Where**: `src/personas_sinteticas_quali/adapters/http/auth.py`
**Depends on**: T0
**Reuses**: contrato de headers do gateway (`api-gateway/src/plugins/tenant-context.ts`)
**Requirement**: IDJWT-03, IDJWT-04

**Done when**:
- [ ] `x-user-sub` ausente/vazio ⇒ 401; presente ⇒ devolvido como `user_id`
- [ ] Nenhuma chamada a `directory` na função
- [ ] Teste que **falha** se o dublê de diretório for tocado no caminho (o `FakeDirectory` de
      `tests/e2e/test_auth.py` já conta chamadas via `_hit`)
- [ ] Testes do cache/e-mail removidos ou reescritos — sem deleção silenciosa: cada teste
      removido justificado no commit
- [ ] Gate `quick` passa

**Tests**: e2e
**Gate**: quick
**Commit**: `refactor(api-personas): user_id vem do x-user-sub, sem lookup por e-mail`

---

### ✅ T2: `_resolve_tenant_id` híbrido (JWT para não-MJV, 401 sem tenant)

**What**: Ramo não-MJV passa a usar `x-tenant-id`; ausência de tenant vira 401; o fallback
`DEFAULT_DEV_TENANT_ID` deixa de existir.
**Where**: `src/personas_sinteticas_quali/adapters/http/auth.py`
**Depends on**: T1
**Reuses**: ramo MJV existente (roles, `x-customer-id`, 403 de member não atribuído)
**Requirement**: IDJWT-01, IDJWT-02, IDJWT-05

**Done when**:
- [ ] Não-MJV com `x-tenant-id` ⇒ esse tenant, **zero** chamadas ao diretório (afirmado por teste)
- [ ] Não-MJV sem `x-tenant-id` ⇒ 401
- [ ] Não-MJV **com** `x-customer-id` forjado ⇒ header ignorado
- [ ] `mjv-admin` com customer ⇒ customer; `mjv-member` não atribuído ⇒ 403; MJV sem customer e
      sem default ⇒ 401
- [ ] `OperationalError` ⇒ 503 com `MSG_SERVICO_INDISPONIVEL` (preservado)
- [ ] Gate `quick` passa

**Tests**: e2e
**Gate**: quick
**Commit**: `feat(api-personas): tenant do JWT para não-MJV, 401 sem identidade`

---

### ✅ T3: Corrigir os `JOIN` de MJV em `user_directory` [P]

**What**: `mjv_atribuido` e `customer_default_mjv` passam a casar por `mjv_user_id = :sub`
(o `sub` é `public.users.id`), em vez de `u.keycloak_id = :sub`, que nunca casa.
**Where**: `src/personas_sinteticas_quali/adapters/persistence/user_directory.py`
**Depends on**: T0
**Requirement**: IDJWT-05

**Done when**:
- [ ] Os dois métodos casam por id do usuário; `sub` não-UUID não derruba a query (erro tratado)
- [ ] Teste de integração cobre atribuído / não atribuído / default por `assigned_at`
- [ ] Semântica preservada: falha/ausência ⇒ `False`/`None` (não propaga)
- [ ] Gate `full` passa (sem regressão frente ao baseline de T0)

**Tests**: integration
**Gate**: full
**Commit**: `fix(api-personas): resolução MJV casa por public.users.id, não keycloak_id`

---

### ✅ T4: Remover o código morto do diretório de usuários

**What**: Remover `tenant_do_usuario` (SQL provadamente errado) e `user_id_por_email` do adapter,
do port e dos dublês de teste.
**Where**: `.../persistence/user_directory.py`, `src/personas_sinteticas_quali/ports/repositories.py`,
`tests/unit/test_ports.py`, `tests/integration/test_repositories.py`, `tests/e2e/test_auth.py`
**Depends on**: T1, T2, T3
**Requirement**: IDJWT-07

**Done when**:
- [ ] `grep -rn "tenant_do_usuario\|user_id_por_email" src tests` não retorna nada
- [ ] Nenhum outro chamador quebrou (`uow.users` continua satisfazendo o port)
- [ ] Gate `full` passa

**Tests**: integration
**Gate**: full
**Commit**: `refactor(api-personas): remove resolução por keycloak_id/e-mail sem chamador`

---

### ✅ T5: SSE de grupos — tenant obrigatório, sem `print` e sem `raise` de string

**What**: `emitir`/`validar`/`stream_eventos` deixam de aceitar `tenant` opcional; ticket sem
`tenant` ⇒ `TicketInvalido` (401); saem os dois `print` e o `raise "Tenant nao informado"`.
**Where**: `src/personas_sinteticas_quali/application/grupos_stream_service.py`,
`.../adapters/http/routes/personas_grupos_stream.py`
**Depends on**: T2
**Reuses**: `TicketInvalido` + handler 401 já existentes
**Requirement**: IDJWT-01, IDJWT-07

**Done when**:
- [ ] Ticket sem `tenant` ⇒ 401 (não `TypeError`, não 500)
- [ ] Chave e TTL de `sse_ticket_used:{jti}` **inalterados** (tickets em voo no deploy)
- [ ] Canal continua `personas_grupos:{user_id}` com o mesmo id do `publicar_mudanca`
- [ ] Nenhum `print` no módulo
- [ ] Gate `quick` passa

**Tests**: e2e
**Gate**: quick
**Commit**: `fix(api-personas): tenant obrigatório no ticket e no stream de grupos`

---

### ✅ T6: Remover a instrumentação temporária de performance [P]

**What**: Tirar o bloco de `time.perf_counter` + log ad-hoc de `get_resolved_tenant_id` (marcado
no código como temporário).
**Where**: `src/personas_sinteticas_quali/adapters/http/auth.py`
**Depends on**: T2
**Requirement**: IDJWT-07

**Done when**:
- [ ] `get_resolved_tenant_id` é a camada fina sobre `_resolve_tenant_id`, sem `import` local
- [ ] Gate `quick` passa

**Tests**: none
**Gate**: quick
**Commit**: `chore(api-personas): remove instrumentação temporária de perf em auth`

---

### ✅ T7: Migration de backfill de `tenant_id` [P]

**What**: Revisão Alembic (após `m3f4a5b6c7d8`) que preenche `tenant_id` a partir de
`public.users.tenant_id` do dono, só nas linhas ainda em `00000000-…-000000000000`, e **loga a
contagem de órfãs** por tabela.
**Where**: `alembic/versions/<nova_revisao>_backfill_tenant_id_from_public_users.py`
**Depends on**: T0
**Reuses**: padrão de `j0e1f2a3b4c5_associate_personas_to_public_users.py`
**Requirement**: IDJWT-06

**Done when**:
- [ ] 4 tabelas cobertas: `grupos_persona`, `personas`, `entrevistas`, `preview_personas`
- [ ] Só toca linhas em `0000…`; linhas com tenant real ficam intactas
- [ ] Órfãs (dono ausente de `public.users`) contadas e registradas no log — não falha em silêncio
- [ ] `downgrade` é no-op **documentado** (reverter perderia informação)
- [ ] `tests/integration/test_migrations.py` continua verde (upgrade até head)
- [ ] Gate `full` passa

**Tests**: integration
**Gate**: full
**Commit**: `feat(api-personas): migration de backfill de tenant_id a partir de public.users`

---

### ⏳ T8: Aplicar o backfill em dev e conferir as contagens

**What**: Rodar a migration no RDS dev (VPN + SSO `aws_aira_plataform`, `DATABASE_URL` do secret) e
comparar as contagens por tenant antes × depois.
**Where**: RDS dev (schema `personas`)
**Depends on**: T7
**Requirement**: IDJWT-06

**Done when**:
- [ ] `alembic current` = head
- [ ] Contagem por `tenant_id` registrada antes e depois, por tabela
- [ ] Total de linhas **inalterado** (backfill não apaga nem duplica)
- [ ] Número de órfãs remanescentes registrado (e, se > 0, decisão explícita sobre elas)

**Tests**: none (verificação por consulta)
**Gate**: none

---

### ⏳ T9: Validar a visualização de grupos ponta a ponta

**What**: Exercitar a tela de grupos (REST + SSE) com um usuário de tenant e conferir que a lista
aparece com o tenant real, e que a ausência de identidade dá 401.
**Where**: `apps/web` (tela de grupos) contra o api-personas de dev
**Depends on**: T6, T8
**Requirement**: IDJWT-01, IDJWT-02

**Done when**:
- [ ] Lista de grupos carrega pelo SSE com os grupos do tenant do usuário
- [ ] Criar um grupo e vê-lo aparecer (o push por `user_id` continua pareado)
- [ ] Request sem `x-user-sub`/`x-tenant-id` (curl direto ao serviço) ⇒ 401
- [ ] `full` gate final sem regressão frente ao baseline de T0

**Tests**: none (UAT)
**Gate**: full

---

## Check 1 — Granularidade

| Task | Entregável único? | Arquivo(s) | ✅ |
|---|---|---|---|
| T0 | ponto de partida (branch + baseline) | — | ✅ |
| T1 | uma função (`get_current_user_id`) | auth.py | ✅ |
| T2 | uma função (`_resolve_tenant_id`) | auth.py | ✅ |
| T3 | dois SQL do mesmo adapter | user_directory.py | ✅ |
| T4 | remoção de 2 métodos + port/dublês | 5 arquivos, uma remoção | ✅ |
| T5 | um fluxo (ticket→stream) | 2 arquivos do mesmo fluxo | ✅ |
| T6 | um bloco | auth.py | ✅ |
| T7 | uma migration | 1 arquivo | ✅ |
| T8 | uma aplicação | RDS dev | ✅ |
| T9 | uma validação | — | ✅ |

## Check 2 — Diagrama × `Depends on`

| Task | Diagrama | Campo | ✅ |
|---|---|---|---|
| T1 | T0 → T1 | T0 | ✅ |
| T2 | T1 → T2 | T1 | ✅ |
| T3 | T0 → T3 | T0 | ✅ |
| T4 | T2,T3 → T4 | T1, T2, T3 | ✅ |
| T5 | T4 → T5 (após T2) | T2 | ✅ |
| T6 | T5 → T6 (paralelo a T5) | T2 | ✅ |
| T7 | T0 → T7 | T0 | ✅ |
| T8 | T7 → T8 | T7 | ✅ |
| T9 | T6,T8 → T9 | T6, T8 | ✅ |

## Check 3 — Co-locação de testes (TESTING.md)

| Task | Camada | Tipo exigido | No `Done when`? | ✅ |
|---|---|---|---|---|
| T1 | adapters/http | e2e (dublês) | sim | ✅ |
| T2 | adapters/http | e2e | sim | ✅ |
| T3 | persistence (SQL real) | integration | sim | ✅ |
| T4 | port + adapter | integration | sim | ✅ |
| T5 | application + rota | e2e | sim | ✅ |
| T6 | adapters/http (remoção) | none | gate quick | ✅ |
| T7 | alembic | integration (`test_migrations`) | sim | ✅ |
| T8/T9 | operação/UAT | none | verificação por consulta/tela | ✅ |

## Ferramentas por task

Nenhum MCP é necessário. Skills sugeridas: `dev-guided` (T1–T7), `codenavi` se algum ponto do
serviço precisar ser mapeado. **Confirmar antes da execução.**

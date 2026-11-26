# Sessões do AI Squad vinculadas ao tenant — Tasks

**Spec**: `.specs/features/squad-sessoes-por-tenant/spec.md`
**Design**: `.specs/features/squad-sessoes-por-tenant/design.md`
**Contexto**: `.specs/features/squad-sessoes-por-tenant/context.md` (C-1..C-5 travadas)
**Status**: Draft

---

## Comandos de gate (medidos neste checkout, não copiados)

| Nível | Comando | Baseline esperado |
|---|---|---|
| **quick** (api-ai-squad) | `pnpm --filter api-ai-squad test` | `ruff check src` limpo **+** `771 passed, 169 skipped` (medido 2026-08-04 — reconfirmar na T1) |
| **full** (api-ai-squad, `-m pg`) | `AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test .venv/Scripts/python -m pytest -m pg -q` | **7 falhas** em `test_api_flow.py` (`KeyError: 'session_id'`) — gate = mesmo conjunto de IDs, não zero |
| **quick** (web) | `cd apps/web && npx vitest run --testTimeout=30000` | `256 arquivos / 2886 testes` verde (o `pnpm test` do web tem timeout de 5 s e falha 4-6 testes em máquina carregada — `L-WEBGATE`) |

⚠ Três armadilhas que valem para TODA task deste plano:

1. **`pnpm --filter api-ai-squad test` roda `ruff check src` ANTES da suíte e REPROVA** (`scripts/test.mjs:21-27`). Código novo que viole o `select` do `ruff.toml` faz o gate falhar sem a suíte rodar.
2. **`AWS_SECRET_ARN=` e `AWS_SECRET_NAME=` vazias são obrigatórias no `-m pg`** — sem elas o secret vence a `AI_SQUAD_TEST_DB` e a suíte aponta para o **RDS de dev**, onde o fixture faria `DROP SCHEMA`. O `guard_not_rds` falha em vez de destruir, mas o gate só roda de verdade com as duas vazias.
3. **Nunca dois `-m pg` em paralelo** — derrubam o schema um do outro. É por isso que nenhuma task com teste `-m pg` leva `[P]`.

---

## Execution Plan

### Fase 0 — Linha de base (sequencial)

```
T1
```

### Fase 1 — Fundação: borda e persistência (sequencial)

Três das quatro têm teste `-m pg`, que não é paralelo-seguro. Sequencial por imposição da suíte, não do código.

```
T1 → T2 → T3 → T4 → T5
```

### Fase 2 — Rotas (sequencial)

```
T5 → T6 → T7
```

### Fase 3 — Suíte existente e front (paralelo)

```
        ┌→ T8  [P]  (python: gate default)
T6,T7 ──┤
        └→ T10 [P]  (web: outro app, outro runner)
```

### Fase 4 — Fechamento de cada gate (paralelo)

```
T8  → T9   (-m pg, sem [P])
T10 → T11  [P]
```

### Fase 5 — P3, UAT e registro (sequencial)

```
T9 → T12 → T14 → T13
```

### Ferramentas — decisão do usuário (2026-08-17)

- **Implementação (T2-T7, T12): nenhuma skill.** Executar direto pelo `tasks.md` — cada task já
  traz What/Where/Reuses/Done when/Gate. Todos os campos `Tools` deste arquivo dizem
  `MCP: NONE · Skill: NONE`, e é deliberado.
- **Validação: UAT interativa com playwright** (T14). Os gates automatizados de cada task
  continuam valendo — não são alternativa à UAT, são pré-requisito dela.
- `security-review` **não** foi selecionado. Se a MR for tocada por revisor externo, vale
  reofertar: a feature É uma correção de isolamento multi-tenant.

---

## Task Breakdown

### T1: Criar o venv e fixar a linha de base dos dois gates

**What**: provar, ANTES de tocar código, quais são os números de partida — e reconfirmar a medição M-1 na versão de FastAPI que o serviço pina.
**Where**: nenhum arquivo de produto (`apps/api-ai-squad/.venv/` + anotação em `design.md` §Pesquisa)
**Depends on**: None
**Reuses**: `scripts/test.mjs` (já faz `ensureVenv()`), `conftest.py::prepared_db`
**Requirement**: pré-requisito de SQTEN-13

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `.venv` existe com `fastapi==0.140.2` (`.venv/Scripts/python -m pip show fastapi`)
- [ ] Gate quick rodado e o número **anotado** — se divergir de `771 passed, 169 skipped`, o número medido passa a ser a baseline e `TESTING.md` é corrigido na T13
- [ ] Gate full rodado e a lista de `FAILED` salva em `$CLAUDE_JOB_DIR/tmp/baseline-pg.txt` (é a referência de comparação de T3..T12)
- [ ] **M-1 reconfirmada** no venv real: o script de `$CLAUDE_JOB_DIR/tmp/ordem_dep_vs_body.py` roda e a dependency 401 continua vencendo o 422
- [ ] Se M-1 divergir → **PARAR** e reportar: a T8 muda de forma

**Tests**: none (é medição, não código)
**Gate**: quick + full

**Verify**:
```bash
pnpm --filter api-ai-squad test
cd apps/api-ai-squad && AWS_SECRET_ARN= AWS_SECRET_NAME= \
  AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test \
  .venv/Scripts/python -m pytest -m pg -q 2>&1 | grep '^FAILED' | sed 's/ - .*//' | sort \
  > "$CLAUDE_JOB_DIR/tmp/baseline-pg.txt"
```

---

### T2: `src/tenant.py` — Protocol + dependency de tenant efetivo

**What**: a máquina de decisão do tenant (401/403/503/dev-fallback) num módulo novo, com o Protocol que o adapter da T3 vai implementar.
**Where**: `apps/api-ai-squad/src/tenant.py` (novo) · `apps/api-ai-squad/tests/test_tenant_resolucao.py` (novo)
**Depends on**: T1
**Reuses**: `api-personas.../adapters/http/auth.py:111-166` (porte achatado) · `ports/repositories.py:219` (o Protocol) · `routes/catalog.py:117-120` (precedente de 401 por `x-user-sub` **neste** serviço) · `api-personas.../tests/e2e/test_auth.py` (o `FakeDirectory` + `dependency_overrides`, sem PG)
**Requirement**: SQTEN-03 (Protocol), SQTEN-04, SQTEN-07, SQTEN-11

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `UserDirectory` (Protocol) com os 3 métodos do design — **sem** `user_id_por_email` (C-1: não há consumidor)
- [ ] `get_user_directory()` existe como composition seam (é o que os testes substituem)
- [ ] `get_resolved_tenant_id(request, directory)` cobre os 5 ramos do design
- [ ] `DEFAULT_DEV_TENANT_ID = "00000000-0000-0000-0000-000000000000"` declarado aqui, com comentário apontando para a cópia em `models.py` (T4) — duplicação deliberada, como no personas
- [ ] 8 testes novos, todos **sem banco**: sem `x-user-sub`→401 · mjv-admin com `x-customer-id`→honra sem validar · mjv-member atribuído→honra · mjv-member não atribuído→403 · MJV sem `x-customer-id`→default · usuário de tenant→`tenant_do_usuario` · **sub não resolvido→tenant de dev (C-5)** · `OperationalError`→503 com mensagem opaca
- [ ] O teste do 503 afirma que a mensagem **não** contém `public`, `users`, `SELECT` nem `crew`
- [ ] Gate quick passa: `pnpm --filter api-ai-squad test`
- [ ] Contagem: baseline da T1 **+8**, zero falhas

**Tests**: unit
**Gate**: quick

**Verify**: `.venv/Scripts/python -m pytest tests/test_tenant_resolucao.py -q` → `8 passed`

**Commit**: `feat(ai-squad): resolucao de tenant efetivo na borda (401/403/503)`

---

### T3: `src/user_directory.py` — adapter cross-schema `public.*`

**What**: as 3 consultas em `public.users`/`public.mjv_customer_assignments` que a T2 consome, + os dublês dessas tabelas na fixture `-m pg`.
**Where**: `apps/api-ai-squad/src/user_directory.py` (novo) · `apps/api-ai-squad/conftest.py` (fixture `public_doubles`) · `apps/api-ai-squad/tests/test_pg_user_directory.py` (novo)
**Depends on**: T1, T2
**Reuses**: `api-personas.../adapters/persistence/user_directory.py:26-114` (SQL literal, **inclusive o `CAST(:customer AS uuid)`**) · `db.read` (`src/db.py:95` — traz o `asyncio.shield`) · `api-personas.../tests/integration/conftest.py:23-37` (o `_PUBLIC_DDL`, molde exato dos dublês)
**Requirement**: SQTEN-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `SQLAlchemyUserDirectory` implementa o Protocol da T2 usando **`db.read`**, não um sessionmaker próprio
- [ ] Os 3 métodos **toleram** falha devolvendo `None`/`False` e logam — quem decide o 503 é a T2. Divergir aqui trocaria 503 por 500
- [ ] `mjv_atribuido` mantém o `CAST(:customer AS uuid)`: sem ele um `customer_id` malformado vira erro de tipo do Postgres em vez de `False`
- [ ] Fixture `public_doubles` cria `public.users(id, email, keycloak_id, tenant_id)` e `public.mjv_customer_assignments(id, mjv_user_id, customer_id, assigned_at)` — ⚠ o Alembic deste serviço **só** versiona o `crew`; sem os dublês não há onde consultar
- [ ] 6 testes `-m pg`: tenant encontrado · tenant ausente→None · atribuição existe→True · não existe→False · `customer_id` malformado→False (não exceção) · default pega o `assigned_at` mais recente
- [ ] Gate full: mesma lista de `FAILED` da `baseline-pg.txt` da T1, **+6 passed**

**Tests**: integration
**Gate**: full

**Verify**:
```bash
AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=… .venv/Scripts/python -m pytest -m pg -q 2>&1 \
  | grep '^FAILED' | sed 's/ - .*//' | sort > /tmp/agora.txt
diff "$CLAUDE_JOB_DIR/tmp/baseline-pg.txt" /tmp/agora.txt   # tem de sair VAZIO
```

**Commit**: `feat(ai-squad): adapter de diretorio de usuarios (public.*) para resolucao de tenant`

---

### T4: `sessions.tenant_id` — coluna, 5ª migration e backfill pelo default

**What**: a coluna onde o vínculo mora, com o `server_default` que É o backfill (C-2).
**Where**: `apps/api-ai-squad/src/models.py` (modifica `SessionORM`) · `apps/api-ai-squad/alembic/versions/e5f6a7b8c9d0_sessions_tenant_id.py` (novo) · `apps/api-ai-squad/tests/test_corpus_models.py` (+metadata) · `apps/api-ai-squad/tests/test_pg_tenant_migration.py` (novo)
**Depends on**: T1
**Reuses**: `alembic/versions/c3d4e5f6a7b8_sessions_models_effective.py` (molde exato — é a migration que adiciona **uma coluna** em `sessions`, incluindo o fail-loud de `CREW_DB_SCHEMA`)
**Requirement**: SQTEN-01

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `SessionORM.tenant_id`: `Text`, `nullable=False`, `server_default=DEFAULT_DEV_TENANT_ID`, `index=True`
- [ ] `DEFAULT_DEV_TENANT_ID` declarado em `models.py` com comentário apontando a cópia da T2 — `models.py` **não** importa `tenant.py` (puxaria `db`/`config` para dentro do `alembic/env.py`)
- [ ] Migration com `down_revision = 'd4e5f6a7b8c9'` e o mesmo fail-loud de `CREW_DB_SCHEMA` das outras 4
- [ ] `downgrade()` remove índice e coluna, sem tocar nas demais
- [ ] `artifacts` e `chat` **não** ganham coluna (design §componente 3)
- [ ] Teste de metadata (gate default): a coluna existe, é `NOT NULL` e tem índice
- [ ] Teste `-m pg`: insere uma sessão **sem** `tenant_id` ANTES do upgrade → depois do upgrade a linha está com o tenant de dev (é a prova do backfill de C-2); e `downgrade` volta ao estado anterior
- [ ] Gate quick verde (metadata) e gate full com a `baseline-pg.txt` intacta

**Tests**: integration
**Gate**: full

**Commit**: `feat(ai-squad): coluna tenant_id em sessions com backfill no server_default`

---

### T5: `store.py` — o predicado de tenant e a separação segura/insegura

**What**: dividir `get_session` em versão escopada e versão explicitamente sem escopo, e pôr o `WHERE tenant_id` nos 10 acessos que o design lista.
**Where**: `apps/api-ai-squad/src/store.py` · `apps/api-ai-squad/tests/test_pg_store_tenant.py` (novo) · ajustes em `tests/test_store_fetchers.py` se as assinaturas mudarem
**Depends on**: T4
**Reuses**: as próprias funções (só ganham predicado) · `db.read`/`db.write` inalterados
**Requirement**: SQTEN-02, SQTEN-05, SQTEN-09

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `get_session_sem_escopo(sid)` — antiga `get_session`, com docstring: *"NÃO autoriza; só para contexto já autorizado por ticket (SSE) ou pela admissão (worker)"*
- [ ] `get_session(sid, tenant_id)` — nome curto fica com a versão **segura** (esquecer o tenant dá `TypeError`, não vazamento)
- [ ] Ganham `tenant_id`: `create_session`, `list_sessions`, `rename_session`, `delete_session`, `set_hitl`, `get_resume_info`, `get_chat`, `find_alive_by_client_key`
- [ ] **NÃO** ganham (worker, por `sid`, já autorizado): `set_status`, `set_readout`, `set_deliverable`, `set_gate`, `clear_gate`, `add_adjustment`, `add_artifact`, `add_chat`, `get_hitl`, `fetch_adjustments`, `reconcile_interrupted`
- [ ] `rename_session`/`delete_session`/`set_hitl` devolvem `False` quando o tenant não casa (a rota traduz em 404)
- [ ] `SessionResult` e os dicts de `list_sessions` **não** ganham campo — contrato de resposta inalterado
- [ ] 9 testes `-m pg` com **duas** sessões de tenants distintos: cada função escopada só alcança a própria
- [ ] 1 teste afirma que `find_alive_by_client_key` com `client_key` IDÊNTICO e tenants distintos devolve `None` para o segundo (é o SQTEN-09, o vetor ativo)
- [ ] Gate full com a `baseline-pg.txt` intacta

**Tests**: integration
**Gate**: full

**Commit**: `feat(ai-squad): store escopa sessoes por tenant e separa leitura sem escopo`

---

### T6: Rotas v1 de sessão — dependency, 404 e as duas ordens que importam

**What**: ligar a dependency nas 9 rotas da v1 e traduzir "não é do meu tenant" em 404.
**Where**: `apps/api-ai-squad/src/routes/sessions.py` · `apps/api-ai-squad/tests/test_routes_sessions_tenant.py` (novo — **não existe** `test_routes_sessions.py` hoje)
**Depends on**: T2, T3, T5
**Reuses**: `SESSAO_NAO_ENCONTRADA` (`routes/sessions.py:69` — os 8 pontos não podem divergir) · `routes/catalog.py:117` (padrão de dependency de header)
**Requirement**: SQTEN-06, SQTEN-07, SQTEN-08

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `Depends(get_resolved_tenant_id)` em: `POST /sessions`, `GET /sessions`, `GET /sessions/{sid}`, `PATCH /sessions/{sid}`, `PATCH /sessions/{sid}/hitl`, `DELETE /sessions/{sid}`, `POST /sessions/{sid}/approve`, `POST /sessions/{sid}/chat`, `GET /sessions/{sid}/chat`, `POST /sessions/{sid}/stream/ticket`
- [ ] `GET /sessions/{sid}/stream` **inalterada** (ticket-only) — e um teste afirma que ela continua **não** exigindo header
- [ ] `GET /sessions/{sid}/chat` passa a checar tenant — **hoje esta rota não checa nada**
- [ ] **Ordem 1**: em `approve`, o 404 de tenant sai ANTES de `_session_gate.try_acquire()`. Teste: pedido de outro tenant → 404 **e** `_session_gate._sem._value` inalterado (padrão de `test_create_contract.py::_vagas`)
- [ ] **Ordem 2**: `POST /chat` é rota `def` síncrona — confirmar por teste que a dependency `async` resolve sem bater na guarda anti-deadlock de `db.py:206-216`
- [ ] Testes de 401/403 sem banco (com `dependency_overrides` do directory) + testes `-m pg` de 404 cruzado nas 10 rotas
- [ ] Gate full com a `baseline-pg.txt` intacta

**Tests**: integration
**Gate**: full

**Commit**: `feat(ai-squad): rotas v1 de sessao escopadas por tenant (404 cruzado, 401 sem identidade)`

---

### T7: Rotas v2 de sessão — criação e ticket

**What**: o mesmo na v2, que grava nas mesmas tabelas.
**Where**: `apps/api-ai-squad/src/v2/routes/sessions.py` · `apps/api-ai-squad/tests/v2/test_v2_tenant.py` (novo)
**Depends on**: T2, T3, T5
**Reuses**: exatamente a T6 (a v2 importa a infra da v1 e não a altera — `v2/routes/sessions.py:52-59`)
**Requirement**: SQTEN-02, SQTEN-06, SQTEN-07, SQTEN-09

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `Depends(get_resolved_tenant_id)` em `POST /v2/sessions` e `POST /v2/sessions/{sid}/stream/ticket`
- [ ] `GET /v2/sessions/{sid}/stream` **inalterada** (ticket-only), com teste
- [ ] O `client_key` da v2 também é escopado (mesma chamada de store da T5)
- [ ] Teste: sessão criada pela v2 por um tenant é 404 para o outro nas rotas de leitura **da v1** (é o que prova que a tabela compartilhada não abre brecha)
- [ ] Gate full com a `baseline-pg.txt` intacta

**Tests**: integration
**Gate**: full

**Commit**: `feat(ai-squad): rotas v2 de sessao escopadas por tenant`

---

### T8: Fixture opt-in de identidade + os 8 arquivos do gate default [P]

**What**: devolver o gate default a zero falhas sem editar 40 chamadas, e sem desligar o gate de segurança.
**Where**: `apps/api-ai-squad/conftest.py` (fixture `identidade_de_teste`) · `test_create_contract.py`, `test_nao_vaza_llm.py`, `test_stream_ticket.py`, `v2/test_boot.py`, `v2/test_contrato.py`, `v2/test_sem_gate.py`, `v2/test_cobertura_do_catalogo.py`
**Depends on**: T6, T7
**Reuses**: `api-personas.../tests/e2e/test_auth.py:56` (`dependency_overrides` como seam)
**Requirement**: SQTEN-13

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Fixture `identidade_de_teste` faz `main.app.dependency_overrides[tenant.get_resolved_tenant_id] = lambda: "tenant-de-teste"` e **limpa no teardown**
- [ ] A fixture é **opt-in, NUNCA `autouse`** — um override global desligaria o gate na suíte inteira e os testes de 401 da T2/T6 passariam sem provar nada. Um comentário no `conftest.py` registra esse porquê
- [ ] Os 8 arquivos adotam a fixture; **nenhuma** das 40 chamadas muda de URL ou de corpo
- [ ] `test_create_contract.py` volta a afirmar 422/422/404 (com identidade), e **ganha** um caso novo: as mesmas 3 requisições **sem** a fixture dão 401 — é a asserção que M-1 tornou necessária
- [ ] Gate quick: baseline da T1 + os testes novos, **zero falhas**
- [ ] Nenhum teste foi apagado ou marcado `skip` para o gate ficar verde (conferir a contagem, não só o "0 failed")

**Tests**: unit
**Gate**: quick

**Commit**: `test(ai-squad): fixture opt-in de identidade e adequacao do gate default`

---

### T9: Os 3 arquivos do `-m pg` voltam ao baseline

**What**: `test_api_flow.py` (46 chamadas), `test_create_idempotency.py` (10) e `test_pg_corpus_runtime.py` (1) passam a exercitar identidade.
**Where**: os 3 arquivos citados
**Depends on**: T8 (usam a fixture criada lá)
**Reuses**: a fixture da T8
**Requirement**: SQTEN-13

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Os 3 adotam a fixture; nenhuma chamada muda de URL ou corpo
- [ ] `test_create_idempotency.py` **ganha** o caso de C-3/SQTEN-09: mesmo `client_key`, dois tenants → dois `session_id` distintos
- [ ] Gate full: `diff` contra `baseline-pg.txt` **vazio** — as 7 falhas conhecidas seguem sendo as mesmas 7, e nenhuma nova
- [ ] Se alguma das 7 passar a **passar**, registrar (é ganho colateral, não regressão) e atualizar a baseline na T13

**Tests**: integration
**Gate**: full

**Commit**: `test(ai-squad): suite -m pg exercita identidade e cobre colisao de client_key entre tenants`

---

### T10: `squad-engine.ts` — `x-customer-id` no cliente [P]

**What**: o front passa o cliente selecionado, para a troca de customer do usuário MJV valer no AI Squad.
**Where**: `apps/web/src/features/aira-squad/lib/squad-engine.ts` · `apps/web/src/features/aira-squad/lib/squad-engine.rotas.test.ts` (estende)
**Depends on**: T6, T7
**Reuses**: `features/research/services/entrevistas-api.ts:73-78` (`tenantHeaders()`, copiar) · `lib/api.ts` `apiFetch` (já aceita `headers`)
**Requirement**: SQTEN-10

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Helper `tenantHeaders(customerId)` em `squad-engine.ts`, no mesmo formato de `entrevistas-api.ts`
- [ ] As funções de sessão ganham `customerId?: string | null` **opcional** (não quebra chamador existente)
- [ ] `x-customer-id` presente quando há customer; **ausente** quando não há (dois testes)
- [ ] `streamSquadSession` **não** muda: `EventSource` não envia header e não precisa (ticket)
- [ ] Gate quick do web verde: `npx vitest run --testTimeout=30000`
- [ ] `pnpm --filter web typecheck` com 0 erros

**Tests**: unit
**Gate**: quick

**Commit**: `feat(web): squad-engine envia x-customer-id do tenant selecionado`

---

### T11: Chamadores do front passam o `currentTenantId` [P]

**What**: ligar o `TenantProvider` às chamadas da T10.
**Where**: `apps/web/src/features/aira-squad/` — `CanvasView`, `SquadSessionsActivity` e os hooks de sessão que chamam `squad-engine`
**Depends on**: T10
**Reuses**: `useTenant()` / `currentTenantId` do `TenantProvider`, como as pesquisas Quali já fazem
**Requirement**: SQTEN-10

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Todo chamador de função de sessão do `squad-engine` passa o `currentTenantId`
- [ ] ⚠ Componentes que passam a consultar `useTenant()` **quebram testes existentes** que não montavam o provider (`TESTING.md`, seção Frontend) — os testes afetados montam o provider real ou mockam o módulo
- [ ] Gate quick do web verde: `npx vitest run --testTimeout=30000`, contagem ≥ 2886

**Tests**: unit
**Gate**: quick

**Commit**: `feat(web): telas do aira-squad propagam o customer selecionado`

---

### T12: `tenant_id` no registro de execução (P3)

**What**: o histórico de execução passa a dizer de qual cliente é a sessão.
**Where**: `apps/api-ai-squad/src/run_trace.py` · `apps/api-ai-squad/src/routes/sessions.py` (`_run_session` recebe o tenant) · `apps/api-ai-squad/tests/test_trace_no_leak.py` (estende)
**Depends on**: T9
**Reuses**: `RunTrace` (`src/run_trace.py`) · `test_trace_no_leak.py` (a suíte que já afirma o que o trace NÃO pode conter)
**Requirement**: SQTEN-12

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `RunTrace` carrega `tenant_id`, recebido da rota (a thread não tem `Request`)
- [ ] Teste: o JSON do trace tem o `tenant_id` e **não** tem nome de cliente, email nem o texto do desafio
- [ ] Gate quick verde

**Tests**: unit
**Gate**: quick

**Commit**: `feat(ai-squad): tenant_id no registro de execucao da sessao`

---

### T14: UAT interativa — dois tenants e a troca de customer do MJV

**What**: provar na tela o que os gates provam no `WHERE` — que um cliente não vê a sessão do outro, e que o seletor de customer do usuário MJV agora vale no AI Squad.
**Where**: nenhum arquivo de produto · roteiro e evidências em `.specs/features/squad-sessoes-por-tenant/uat.md` (novo)
**Depends on**: T11, T12
**Reuses**: MCP `playwright` · `docker-compose.yml` da raiz (Postgres/Redis) · `pnpm --filter api-ai-squad dev` (porta **5803** em local, ver `D-SQD-01`)
**Requirement**: verificação de SQTEN-06, SQTEN-09, SQTEN-10

**Tools**: MCP: `playwright` · Skill: NONE

**Pré-requisitos (se algum faltar, a task para e reporta — não improvisa)**:
- Postgres + Redis de pé; schema `crew` migrado (`scripts/migrate.sh`)
- `api-ai-squad` (5803), `api-gateway`, `api-auth` e `web` rodando
- Duas contas em tenants distintos **e** uma conta `mjv-admin` com ≥2 customers atribuídos
- Provider de LLM com crédito (ou `CREW_LLM_PROVIDER=stub`, que basta para o isolamento)

**Done when**:
- [ ] **C1 — isolamento na tela**: tenant A cria uma sessão; tenant B abre a biblioteca e **não** a vê na lista de atividades
- [ ] **C2 — deep-link cruzado**: tenant B abre a URL da sessão de A e recebe o estado de "não encontrada" (não um 403, não um erro cru)
- [ ] **C3 — colisão de `client_key`**: A e B rodam o **mesmo time com o mesmo texto de desafio**; cada um fica com a sua sessão (`session_id` distintos na aba de rede)
- [ ] **C4 — seletor MJV**: `mjv-admin` troca de customer e a lista de sessões muda com ele; o `x-customer-id` aparece na requisição (aba de rede)
- [ ] **C5 — SSE não regrediu**: uma sessão nova transmite fases ao vivo com F5 no meio (o catch-up funciona) — é o caminho que a feature deliberadamente NÃO tocou
- [ ] `uat.md` com os 5 cenários, o resultado de cada um e screenshot do que falhou (se falhar)
- [ ] Falha em qualquer cenário → **não** marcar a feature como pronta; reportar o cenário e o comportamento observado

**Tests**: e2e (manual assistido)
**Gate**: none (os gates automatizados já correram em T1-T12)

---

### T13: Registrar a decisão e corrigir a documentação medida

**What**: fechar o ciclo — decisão no STATE.md e os números/rituais que esta feature mudou.
**Where**: `.specs/project/STATE.md` · `apps/api-ai-squad/README.md` · `.specs/codebase/TESTING.md` · `.specs/codebase/ARCHITECTURE.md`
**Depends on**: T11, T12, T14
**Reuses**: formato das decisões `D-*` do `STATE.md`
**Requirement**: encerramento (SQTEN-01..13)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Decisão `D-SQTEN-01` no `STATE.md`: o quê, por quê, as 5 decisões de contexto, e a **pendência de C-5** (tenants não resolvidos compartilham o balde de dev)
- [ ] `TESTING.md`: linha nova no Test Coverage Matrix para a borda de auth do `api-ai-squad` (o gap que este plano encontrou), + baseline dos dois gates conforme medido na T1/T9
- [ ] `README.md` do serviço: a seção de rotas passa a dizer que as de sessão exigem identidade e são escopadas por tenant
- [ ] `ARCHITECTURE.md` §Multi-Tenancy: incluir o `api-ai-squad`, que hoje não aparece lá
- [ ] Nenhuma afirmação nova sem medição por trás

**Tests**: none
**Gate**: none

**Commit**: `docs(ai-squad): registra decisao de escopo por tenant nas sessoes e corrige baselines`

---

## Pre-approval Check 1 — Granularidade

| Task | Escopo | Status |
|---|---|---|
| T1 | 1 medição (venv + 2 gates + 1 reconfirmação) | ✅ Granular |
| T2 | 1 módulo novo (`tenant.py`) | ✅ Granular |
| T3 | 1 módulo novo (`user_directory.py`) + sua fixture | ✅ Granular (fixture é pré-requisito do próprio teste) |
| T4 | 1 coluna + 1 migration | ✅ Granular |
| T5 | 1 arquivo (`store.py`) | ✅ Granular |
| T6 | 1 arquivo (`routes/sessions.py`) | ✅ Granular |
| T7 | 1 arquivo (`v2/routes/sessions.py`) | ✅ Granular |
| T8 | 1 fixture + adoção em 7 arquivos de teste | ⚠️ OK — deliverable único ("gate default volta a zero"); dividir criaria tasks que deixam o gate vermelho no meio |
| T9 | 3 arquivos de teste | ⚠️ OK — mesmo argumento, gate `-m pg` |
| T10 | 1 arquivo (`squad-engine.ts`) | ✅ Granular |
| T11 | Chamadores do front | ⚠️ OK — cosmética de propagação; a asserção é uma só (gate do web verde) |
| T12 | 1 campo no trace | ✅ Granular |
| T14 | 5 cenários de UAT, 1 roteiro | ⚠️ OK — sem código; os 5 cenários são uma verificação só ("a feature funciona na tela") |
| T13 | 4 documentos | ⚠️ OK — sem código, deliverable único |

Nenhuma ❌.

## Pre-approval Check 2 — Diagrama × definição

| Task | `Depends on` (corpo) | Diagrama mostra | Status |
|---|---|---|---|
| T1 | None | raiz da Fase 0 | ✅ |
| T2 | T1 | `T1 → T2` | ✅ |
| T3 | T1, T2 | `T2 → T3` (T1 transitivo por T2) | ✅ |
| T4 | T1 | `T3 → T4` na cadeia sequencial da Fase 1 — T4 **não** depende de T2/T3, a ordem é imposta pela suíte `-m pg` (nota na Fase 1) | ✅ |
| T5 | T4 | `T4 → T5` | ✅ |
| T6 | T2, T3, T5 | `T5 → T6` (T2/T3 transitivos pela Fase 1) | ✅ |
| T7 | T2, T3, T5 | `T6 → T7` — ordem imposta pela suíte, não por dependência de código | ✅ |
| T8 | T6, T7 | `T6,T7 → T8 [P]` | ✅ |
| T9 | T8 | `T8 → T9` | ✅ |
| T10 | T6, T7 | `T6,T7 → T10 [P]` | ✅ |
| T11 | T10 | `T10 → T11 [P]` | ✅ |
| T12 | T9 | `T9 → T12` | ✅ |
| T14 | T11, T12 | `T12 → T14` (T11 converge da Fase 4) | ✅ |
| T13 | T11, T12, T14 | `T14 → T13` | ✅ |

T8 e T10 são `[P]` e **não** dependem uma da outra (Python × web, arquivos disjuntos, runners distintos). T9 não leva `[P]` porque é `-m pg` (Parallel-Safe: **No** em `TESTING.md`).

## Pre-approval Check 3 — Co-locação de testes

| Task | Camada tocada | Matriz exige | Task diz | Status |
|---|---|---|---|---|
| T1 | nenhuma (medição) | — | none | ✅ |
| T2 | borda de auth — **camada NOVA, ausente da matriz** | precedente do personas (`tests/e2e/test_auth.py`, sem PG) → unit | unit | ✅ (gap da matriz fechado na T13) |
| T3 | adapter de persistência cross-schema | `-m pg` (as tabelas não existem sem os dublês) → integration | integration | ✅ |
| T4 | `src/models.py` + migrations | unit (metadata) **+** integration (`migrations` → `-m pg`); vale o maior | integration | ✅ |
| T5 | store | unit (`test_store_fetchers.py`) + integration (`test_pg_store.py`); vale o maior | integration | ✅ |
| T6 | `api-ai-squad rotas` | unit (TestClient) — mas o isolamento cruzado exige 2 tenants no banco; vale o maior | integration | ✅ |
| T7 | `api-ai-squad rotas` | idem T6 | integration | ✅ |
| T8 | testes do gate default | unit | unit | ✅ |
| T9 | testes `-m pg` | integration | integration | ✅ |
| T10 | `web hooks/services` | unit (Vitest) | unit | ✅ |
| T11 | `web components` | unit (Vitest jsdom) | unit | ✅ |
| T12 | `src/run_trace.py` | unit (`test_trace_no_leak.py` é gate default) | unit | ✅ |
| T14 | nenhuma (verificação de tela) | matriz registra **`E2E cross-service: 0 — Ausente`**; a UAT é assistida, não automatizada | e2e (manual assistido) | ✅ |
| T13 | documentação | none | none | ✅ |

Nenhuma ❌ VIOLATION. Nenhum `Tests: none` justificado por "coberto em outra task".

⚠ T14 **não substitui** teste automatizado de nenhuma task: os cenários C1-C4 já são afirmados por
teste em T5/T6/T7/T9/T10. A UAT existe porque `TESTING.md` registra **zero** suítes
cross-service — é o único lugar onde gateway + serviço + front são exercitados juntos.

---

## Rastreabilidade — requisito → task

| Requisito | Task(s) |
|---|---|
| SQTEN-01 | T4 |
| SQTEN-02 | T5, T6, T7 |
| SQTEN-03 | T2 (Protocol), T3 (adapter) |
| SQTEN-04 | T2 |
| SQTEN-05 | T5 |
| SQTEN-06 | T6, T7 · verificado em T14 (C1, C2) |
| SQTEN-07 | T2, T6, T7 |
| SQTEN-08 | T6, T7 |
| SQTEN-09 | T5, T7, T9 · verificado em T14 (C3) |
| SQTEN-10 | T10, T11 · verificado em T14 (C4) |
| SQTEN-11 | T2 |
| SQTEN-12 | T12 |
| SQTEN-13 | T8, T9 |

**13 requisitos · 13 mapeados · 0 órfãos · 14 tasks.**

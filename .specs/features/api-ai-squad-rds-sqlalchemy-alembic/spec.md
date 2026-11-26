# Spec — api-ai-squad: SQLite → RDS (SQLAlchemy async + Alembic)

**Feature:** trocar a persistência do `api-ai-squad` (protótipo "Crew Engine", layout
flat) de **SQLite** (`store.py` sobre `sqlite3`) para **PostgreSQL/RDS**, adotando
**SQLAlchemy (ORM, async/asyncpg)** e **Alembic (migrações)** — o mesmo par de
ferramentas usado na `myapp` e no `api-ai-squad-legacy`.

**Escopo:** `apps/api-ai-squad/` apenas. Não toca o front, o gateway, o
`-legacy`, nem outros serviços.

**Referências de padrão no monorepo:**
- `apps/api-ai-squad-legacy/` — MESMO serviço antes do rewrite flat; já tem Alembic
  (schema dedicado `ai_squad`, `alembic_version` próprio), SQLAlchemy async
  (asyncpg) + engine em `lru_cache`, e `DATABASE_URL` **exclusivamente** do AWS
  Secret Manager. É a referência mais fiel — várias peças são portadas quase 1:1.
- `apps/myapp/` — referência hexagonal de SQLAlchemy async (engine/sessionmaker,
  `pool_pre_ping`, `expire_on_commit=False`).

---

## Contexto / estado atual (fatos verificados)

- **F1** — `store.py` é 100% **síncrono** (`sqlite3`, uma conexão por operação,
  `threading.Lock` de escrita). Expõe ~25 funções: `init_db`, `reconcile_interrupted`,
  `create_session`, `find_alive_by_client_key`, `get_resume_info`, `set_status`,
  `set_gate`, `clear_gate`, `get_hitl`, `set_hitl`, `add_adjustment`,
  `get_adjustments`, `set_readout`, `set_deliverable`, `rename_session`,
  `delete_session`, `add_artifact`, `get_session`, `list_sessions`, `add_chat`,
  `get_chat`.
- **F2** — O app **não usa event loop no caminho do banco hoje**: os handlers
  FastAPI são `def` (rodam no threadpool) e o pipeline roda em **threads daemon**
  (`threading.Thread(target=_run_session, daemon=True)`), que chamam o `store`
  direto. O gerador SSE (`stream_session`) é um **gerador síncrono** com
  `queue.Queue.get(timeout=1.0)` bloqueante.
- **F3** — O schema SQLite atual (evoluído por `ALTER TABLE` idempotentes no
  `init_db`) tem 3 tabelas:
  - `sessions(id PK, squad, recipe, challenge, status, error, readout, created,
    readout_format, degraded, panel_ok, panel_total, deliverable_data, gate_kind,
    gate_phase_id, hitl, gate_adjustments, squad_slug, models, client_key)`
  - `artifacts(session_id, ordinal, phase_id, name, primitive, text, contributors,
    contributors_ok, contributors_total, phase_ok)`
  - `chat(session_id, ordinal, role, text)`
- **F4** — `config.py` lê tudo de env/`.env` (sem AWS, sem DB além de `DB_PATH`).
  `DB_PATH` (`CREW_DB_PATH`) é a única env de banco.
- **F5** — `requirements.txt` (pip, versões pinadas) não tem sqlalchemy/alembic/
  asyncpg/boto3. `main.py` chama `store.init_db()` + `store.reconcile_interrupted()`
  no evento `startup`.

## Decisões (tomadas com o usuário — ver `context.md`)

- **D1** — ORM **async (asyncpg)**, espelhando a `myapp`/legacy.
- **D2** — `DATABASE_URL` vem **exclusivamente do AWS Secret Manager** (padrão
  legacy: `AwsSecretSource` + fontes customizadas + fail-loud + proteção anti-vazamento).
- **D3** — **Começar limpo**: RDS nasce vazio; `crew.db` fica intocado no disco. Sem
  backfill.
- **D4** — Schema Postgres **dedicado `ai_squad`**, com `alembic_version` no próprio
  schema (nunca `public`).

---

## Requisitos

### RF — Requisitos Funcionais

- **RF-01** — O `api-ai-squad` persiste sessões, artefatos de fase e chat em
  **PostgreSQL** (RDS), no schema `ai_squad`, via SQLAlchemy ORM async (asyncpg).
- **RF-02** — Toda a superfície pública de persistência hoje em `store.py` continua
  funcionando (mesma semântica observável): criação idempotente por `client_key`,
  retomada (`get_resume_info`), gates HITL, ajustes por fase, entregável estruturado,
  reconciliação de órfãs no boot, rename, delete em cascata, chat.
- **RF-03** — As migrações de schema são geridas por **Alembic**: uma revisão inicial
  cria `sessions`, `artifacts`, `chat` no schema `ai_squad`. O `alembic upgrade head`
  é o mecanismo de criação de schema — **não** há `create_all`/`ALTER TABLE` no boot.
- **RF-04** — O `DATABASE_URL` é resolvido **só** do AWS Secret Manager (chave
  `DATABASE_URL` do secret apontado por `AWS_SECRET_ARN`/`AWS_SECRET_NAME`).
  `env`/`.env` **não** alimentam esse campo. A suíte de integração usa o escape hatch
  `AI_SQUAD_TEST_DB` (abaixo do secret na precedência).
- **RF-05** — Boot fail-loud: sem `DATABASE_URL` resolvido, ou com URL não-Postgres,
  o serviço morre com mensagem acionável **sem ecoar a credencial**.

### RNF — Requisitos Não-Funcionais

- **RNF-01** — Engine async global criada **uma vez** (`lru_cache`), pool configurado
  (`pool_pre_ping`, `pool_size`, `max_overflow`, `pool_recycle`), com tradução dos
  kwargs libpq→asyncpg (`timeout`, `server_settings.statement_timeout`). Nunca uma
  engine por request.
- **RNF-02** — A escrita/leitura no caminho do stream SSE é **blindada contra
  cancelamento** (`asyncio.shield`) para não vazar conexão asyncpg quando o cliente
  aborta o stream.
- **RNF-03** — Os contextos síncronos que sobrevivem (worker em thread daemon;
  gerador SSE síncrono) acessam o banco por **uma ponte única** para o event loop do
  app (`asyncio.run_coroutine_threadsafe(coro, APP_LOOP).result()`) — asyncpg é
  *loop-bound*; nunca criar uma engine/loop paralelo por thread.
- **RNF-04** — Nenhum segredo (senha do banco) aparece em log de boot, em
  `ValidationError` do pydantic, ou em qualquer mensagem de erro (validar a URL FORA
  do envelope do pydantic).
- **RNF-05** — A suíte de testes existente continua verde. Testes que tocam o banco
  rodam contra Postgres real via marcador `pg` (env `AI_SQUAD_TEST_DB`), fora do gate
  default; o restante roda sem banco.

### Fora de escopo

- Backfill de dados do `crew.db` (D3).
- Deploy/rebuild da imagem em dev (a memória registra que dev roda a imagem antiga;
  este trabalho não faz o deploy).
- Provisionamento do RDS / do secret na AWS (infra) — assume-se o secret `dev/aira/app`
  já existente com a chave `DATABASE_URL`, como no legacy.
- Checkpointer do LangGraph / catálogo em Postgres — são do `-legacy`, não do protótipo
  flat.

## Critérios de aceite

- **CA-01** — `alembic upgrade head` num Postgres limpo cria o schema `ai_squad` com as
  3 tabelas e o `alembic_version` dentro de `ai_squad`. `alembic downgrade base` reverte.
- **CA-02** — Um fluxo ponta-a-ponta (criar sessão → fases → gate → approve → done →
  chat → delete) roda contra Postgres com a mesma semântica do SQLite. Verificado por
  teste de integração `-m pg`.
- **CA-03** — Com `AWS_SECRET_ARN` ausente e sem `AI_SQUAD_TEST_DB`, o boot morre com a
  mensagem de `require_valid_database_url` — e a string do erro **não** contém a URL.
- **CA-04** — Exportar `DATABASE_URL`/`CREW_DATABASE_URL` no shell **não** conecta o
  serviço (o `ExcludeFieldsSource` o filtra); só o secret (ou `AI_SQUAD_TEST_DB`) vale.
- **CA-05** — Abortar o stream SSE no meio de uma sessão não deixa warning de conexão
  asyncpg coletada pelo GC (blindagem `shield` no caminho do stream).
- **CA-06** — `pytest` (gate default, sem `-m pg`) continua verde sem exigir Postgres.

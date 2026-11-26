# Tasks — api-ai-squad RDS/SQLAlchemy/Alembic

Ordem topológica. `[P]` = paralelizável com as irmãs do mesmo bloco. Cada tarefa tem
critério "Done when" verificável. Gate default = `pytest` sem `-m pg` (verde sem
Postgres). Integração = `pytest -m pg` com `AI_SQUAD_TEST_DB`.

> Referências de porte: `apps/api-ai-squad-legacy/` (src/config.py,
> src/adapters/config/*, src/adapters/persistence/database.py + uow.py, alembic*,
> alembic/env.py, versions/b7e2c41f8a30_*).

---

## Bloco A — Dependências & fontes de config (fundação)

### T1 — Dependências de banco no `requirements.txt`
- **Where:** `apps/api-ai-squad/requirements.txt`
- **What:** adicionar `sqlalchemy[asyncio]`, `asyncpg`, `psycopg2-binary`, `alembic`,
  `pydantic-settings`, `boto3` (estilo do arquivo).
- **Reuses:** lista do legacy `pyproject.toml`.
- **Done when:** `pip install -r requirements.txt` no venv (node/python trap: python3.13)
  resolve sem conflito; `python -c "import sqlalchemy, alembic, asyncpg, boto3, pydantic_settings"` ok.
- **Tests:** — (infra)

### T2 [P] — Portar fontes pydantic-settings
- **Where:** `apps/api-ai-squad/adapters/config/{__init__.py,aws_secret_source.py,exclude_fields_source.py,test_db_url_source.py}`
- **What:** copiar 1:1 do legacy `src/adapters/config/` (mesmos comentários/lições).
- **Depends on:** T1
- **Done when:** importam sem erro; sem referência a módulos exclusivos do legacy.
- **Tests:** cobertos por T4.

### T3 — `config.py`: Settings + Secret Manager (preservando o resto)
- **Where:** `apps/api-ai-squad/config.py`
- **What:** introduzir `Settings(BaseSettings)` (database_url/db_schema/pool_*/bootstrap
  AWS), propriedades `async_database_url`/`sync_database_url`/`database_backend_log`,
  `settings_customise_sources` (precedência do legacy), `require_valid_database_url` +
  `get_settings()` com `lru_cache`. **Preservar** todas as constantes de LLM/skill/host
  existentes (não quebrar `llm/`, `engine/`, `routes/`). Remover só `DB_PATH`.
- **Depends on:** T2
- **Reuses:** legacy `src/config.py`.
- **Done when:** `python -c "import config"` ok; `grep -rn "config.DB_PATH" apps/api-ai-squad`
  vazio (fora deste commit); constantes LLM ainda acessíveis.
- **Tests:** T4.

### T4 [P] — Testes unit de config (gate default, sem banco)
- **Where:** `apps/api-ai-squad/tests/test_settings_database_url.py`
- **What:** precedência secret > AI_SQUAD_TEST_DB > env; `ExcludeFieldsSource` filtra
  `database_url`; `require_valid_database_url` fail-loud SEM vazar credencial (testar
  pelo caminho da SOURCE, não por init kwargs — lição da memória); `_with_driver`.
- **Depends on:** T3
- **Reuses:** legacy `tests/unit/test_settings_database_url.py`.
- **Done when:** `pytest tests/test_settings_database_url.py` verde.
- **Gate:** default.

---

## Bloco B — Camada de persistência ORM

### T5 — `models.py`: ORMBase + SessionORM/ArtifactORM/ChatORM (schema ai_squad)
- **Where:** `apps/api-ai-squad/models.py`
- **What:** `ORMBase(DeclarativeBase)` com metadata no schema `settings.db_schema`; 3
  modelos espelhando o schema SQLite atual (spec F3 / design §2), com índices em
  `created`, `client_key`, `status`, `session_id`, `ordinal`. JSON como Text.
- **Depends on:** T3
- **Done when:** `python -c "import models; print(models.ORMBase.metadata.tables.keys())"`
  lista `ai_squad.sessions/artifacts/chat`.
- **Tests:** exercitado por T9/T10.

### T6 — `db.py`: engine async + sessionmaker + ponte + shield
- **Where:** `apps/api-ai-squad/db.py`
- **What:** `get_engine()` (lru_cache, pool config, `connect_args` asyncpg), `SessionLocal`,
  `APP_LOOP`/`set_app_loop`, `db_call(coro)` (run_coroutine_threadsafe), `execute_write`
  (shield). Portar de legacy `database.py` + `uow.py`.
- **Depends on:** T3
- **Done when:** importa sem abrir conexão (engine lazy); `db_call` referencia `APP_LOOP`.
- **Tests:** unit leve de `_connect_args` (asyncpg→timeout/server_settings) opcional.

### T7 — Reescrever `store.py` async (paridade de superfície)
- **Where:** `apps/api-ai-squad/store.py`
- **What:** todas as ~25 funções → `async def` sobre `SessionLocal`/ORM, mesma
  semântica (idempotência client_key, resume, gates, adjustments, deliverable,
  reconcile, cascade delete, ordinal por COUNT). Reads do stream + writes curtas via
  `execute_write`/shield. Remover `init_db` do fluxo de boot (schema = Alembic).
- **Depends on:** T5, T6
- **Reuses:** assinatura atual do `store.py` (contrato) + legacy repositories/uow.
- **Done when:** superfície idêntica (mesmos nomes/args); `store` importa sem banco.
- **Tests:** T9, T10.

---

## Bloco C — Wiring (rotas + boot)

### T8 — `routes/sessions.py` + `main.py`: async + ponte
- **Where:** `apps/api-ai-squad/routes/sessions.py`, `apps/api-ai-squad/main.py`
- **What:** rotas simples → `async def` + `await store.*`; `_run_session` (thread) e
  `stream_session.gen()` (gerador síncrono) → `db_call(store.*)`. `main.py`: no
  lifespan, `set_app_loop(asyncio.get_running_loop())`, `await store.reconcile_interrupted()`,
  remover `store.init_db()` e o log de `DB_PATH` (trocar por `settings.database_backend_log`).
  Migrar `@app.on_event("startup")` para lifespan async se necessário para pegar o loop.
- **Depends on:** T7
- **Done when:** app sobe contra `AI_SQUAD_TEST_DB` (Postgres local) após `alembic
  upgrade head`; fluxo manual create→stream→approve→done funciona; sem `store.init_db`.
- **Tests:** T10.

---

## Bloco D — Alembic

### T9 — Alembic scaffold + revisão inicial
- **Where:** `apps/api-ai-squad/alembic.ini`, `apps/api-ai-squad/alembic/env.py`,
  `apps/api-ai-squad/alembic/versions/<rev>_sessions_artifacts_chat.py`
- **What:** portar `alembic.ini` + `env.py` do legacy (schema de `settings.db_schema`,
  engine síncrona `sync_database_url`, `version_table_schema`, CREATE SCHEMA). Revisão
  inicial (down_revision=None) criando as 3 tabelas + índices no schema `ai_squad`;
  `downgrade` dropa.
- **Depends on:** T5 (metadata), T3 (settings)
- **Done when (CA-01):** contra `AI_SQUAD_TEST_DB`: `alembic upgrade head` cria
  `ai_squad.{sessions,artifacts,chat}` + `ai_squad.alembic_version`; `alembic downgrade
  base` reverte; `alembic current` ok.
- **Gate:** integração (`-m pg` / manual com Postgres).

---

## Bloco E — Testes de integração & limpeza

### T10 — Suíte de integração `-m pg` (paridade store) + triagem dos testes existentes
- **Where:** `apps/api-ai-squad/tests/conftest.py` (fixture `prepared_db`, marker `pg`,
  guard anti-RDS), `apps/api-ai-squad/tests/test_pg_store.py`, ajustes nos testes que
  hoje tocam o store.
- **What:** fixture que dropa+recria schema via alembic; teste ponta-a-ponta do store
  (CA-02). Triar `test_store_gate.py`/`test_api_flow.py`/`test_create_idempotency.py`:
  os que exercitam persistência real → `-m pg`; os que só precisam do store como
  dependência → stub/monkeypatch. Registrar `pg` em `pytest.ini`/`conftest`.
- **Depends on:** T7, T8, T9
- **Done when (CA-02/06):** `pytest` (default) verde SEM Postgres; `pytest -m pg` com
  `AI_SQUAD_TEST_DB` verde; CA-03/04/05 verificados.
- **Gate:** default + integração.

### T11 — Docs (`README.md` + `.env.example`) e handoff
- **Where:** `apps/api-ai-squad/README.md`, `apps/api-ai-squad/.env.example`
- **What:** documentar banco Postgres/schema `ai_squad`, envs SEM prefixo
  (`DATABASE_URL` via secret, `DB_SCHEMA`), `AI_SQUAD_TEST_DB` para testes, procedimento
  `alembic upgrade head` FORA do boot, e nota de que dev precisa rebuild da imagem
  (memória: dev roda imagem antiga). Remover menções a SQLite/`CREW_DB_PATH`.
- **Depends on:** T10
- **Done when:** README reflete o novo backend; `.env.example` sem `CREW_DB_PATH`;
  grep por `sqlite`/`crew.db` no código (fora de `crew.db` no disco) vazio.
- **Tests:** —

---

## Grafo de dependências

```
T1 → T2 → T3 → T4
              ├→ T5 ┐
              └→ T6 ┴→ T7 → T8 ┐
                    T5,T3 → T9 ┴→ T10 → T11
```

## Paralelização sugerida
- Após T3: **T4**, **T5**, **T6** em paralelo (`[P]`).
- T9 pode começar assim que T5 estiver pronto (não espera T7/T8), mas seu gate de
  integração roda junto com T10.

## Nota de segurança da execução
Memória: sub-agentes paralelos + git = revisar `git diff` de TODOS os arquivos antes de
commitar após um bloco `[P]`. Nunca 2 agentes rodando Alembic (`-m pg`) no mesmo banco
em paralelo.

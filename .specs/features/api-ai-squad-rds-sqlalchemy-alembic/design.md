# Design — api-ai-squad RDS/SQLAlchemy/Alembic

> Nota: diagramas inline em mermaid (skill `mermaid-studio` não instalada neste
> ambiente — recomendo instalá-la para render SVG/PNG e validação).

## 1. Arquitetura de camadas (protótipo flat, sem hexágono completo)

O protótipo é intencionalmente flat. NÃO vamos importar a arquitetura hexagonal do
legacy inteira (ports/adapters/uow/domain). Introduzimos o mínimo para SQLAlchemy +
Alembic + Secret Manager, preservando o layout de módulos de topo (`config.py`,
`store.py`, `main.py`, `routes/`, `engine/`, `llm/`).

```
main.py (ASGI + lifespan)
  └─ captura APP_LOOP, cria engine (lru_cache), roda reconcile no boot
config.py            ← Settings(BaseSettings) + get_settings() (valida DATABASE_URL)
adapters/config/     ← NOVO pacote: fontes pydantic-settings (portadas do legacy)
     aws_secret_source.py · exclude_fields_source.py · test_db_url_source.py
db.py                ← NOVO: engine async (lru_cache) + async_sessionmaker + APP_LOOP + db_call() + execute_write()
models.py            ← NOVO: ORMBase + SessionORM/ArtifactORM/ChatORM (schema ai_squad)
store.py             ← REESCRITO: mesmas ~25 funções, agora `async def` sobre a AsyncSession
routes/sessions.py   ← rotas viram async def; worker/SSE usam db_call()
alembic.ini + alembic/env.py + alembic/versions/  ← NOVO: migrações
```

Decisão de granularidade: `db.py` e `models.py` ficam como **módulos de topo** (não
`adapters/persistence/`), coerente com o flat do protótipo. Só `adapters/config/` vira
subpacote porque são 3 arquivos portados que já vivem juntos no legacy — mover 1:1
reduz risco de tradução.

## 2. Modelos ORM (`models.py`) — mapeando o schema SQLite atual

`ORMBase(DeclarativeBase)` com `metadata = MetaData(schema="ai_squad")` (schema vem de
`settings.db_schema`; ver §5 sobre como o `env.py`/models resolvem o schema).

| Tabela SQLite | ORM | Notas de tipo |
|---|---|---|
| `sessions` | `SessionORM` | `id: Mapped[str]` PK; colunas texto → `Text`; flags int (`degraded`,`panel_ok`,`panel_total`,`hitl`,`readout_format`,`gate_*`,`squad_slug`,`client_key`) preservadas; `created` mantém `Text` (ISO string, como hoje — sem quebrar `ORDER BY created`), OU `DateTime(timezone=True)` (ver ⚠ abaixo) |
| `artifacts` | `ArtifactORM` | PK sintética `id` (autoincrement) — hoje SQLite usa rowid implícito; `session_id` indexado; `ordinal` int; `contributors`/campos de degradação preservados |
| `chat` | `ChatORM` | PK sintética `id`; `session_id` indexado; `ordinal`, `role`, `text` |

- **JSON**: `models`, `gate_adjustments`, `contributors`, `deliverable_data` hoje são
  TEXT com `json.dumps`/`json.loads` manual. Mantemos **TEXT + (de)serialização manual
  no store** (fiel ao comportamento atual; evita divergência de tipos e mantém o store
  como única fronteira). Migrar para `JSONB` fica como melhoria futura (fora de escopo).
- **⚠ `created`**: hoje é `datetime.now().isoformat(timespec="seconds")` (string) e o
  `ORDER BY created DESC` é lexicográfico sobre ISO — correto. Mantemos **Text** para
  não mudar semântica nem exigir conversão nas leituras. Índice em `created` (usado no
  `ORDER BY`) e em `sessions.client_key`, `sessions.status`, `artifacts.session_id`,
  `artifacts.ordinal`, `chat.session_id`.
- **`add_artifact`/`add_chat` ordinal**: hoje calculam `n = COUNT(*)` e inserem como
  ordinal. Preservado (SELECT count → insert dentro da MESMA transação/sessão).

## 3. Engine, sessão e a ponte sync↔async (`db.py`)

Portado de `api-ai-squad-legacy/src/adapters/persistence/database.py` + `uow.py`, com o
acréscimo da ponte para os contextos síncronos.

```python
# engine async global (uma vez)
@lru_cache(maxsize=1)
def get_engine() -> AsyncEngine: ...        # pool_pre_ping, pool_size, recycle, connect_args asyncpg
SessionLocal = async_sessionmaker(get_engine(), expire_on_commit=False)

# loop do app, capturado no lifespan
APP_LOOP: asyncio.AbstractEventLoop | None = None
def set_app_loop(loop): global APP_LOOP; APP_LOOP = loop

# ponte para threads/gerador SSE síncrono
def db_call(coro):
    return asyncio.run_coroutine_threadsafe(coro, APP_LOOP).result()

# blindagem contra cancelamento no caminho SSE (portado do uow.py)
async def execute_write(stmt): ...          # asyncio.shield(begin+execute)
```

`connect_args` traduz libpq→asyncpg (`timeout`, `server_settings.statement_timeout`) —
asyncpg levanta `TypeError` com kwargs libpq crus. Documentado no legacy.

### Fluxo de acesso ao banco

```mermaid
flowchart TD
    subgraph loop["Event loop do ASGI (dono do pool asyncpg)"]
        R["Rotas async def<br/>await store.*"]
        ENG["AsyncEngine + pool asyncpg"]
    end
    subgraph thr["Thread daemon do worker"]
        W["_run_session()<br/>db_call(store.set_status(...))"]
    end
    subgraph sse["Gerador SSE síncrono (threadpool)"]
        G["gen()<br/>db_call(store.get_session(...))"]
    end
    R --> ENG
    W -- "run_coroutine_threadsafe(coro, APP_LOOP)" --> ENG
    G -- "run_coroutine_threadsafe(coro, APP_LOOP)" --> ENG
```

## 4. `store.py` — reescrita async preservando a superfície

Cada função vira `async def` e usa `async with SessionLocal() as s`. A semântica
observável não muda. Exemplo de tradução:

```python
async def create_session(sid, squad, recipe, challenge, hitl=False, squad_slug="",
                         models=None, client_key=None) -> None:
    async with SessionLocal() as s, s.begin():
        s.add(SessionORM(id=sid, squad=squad, recipe=recipe, challenge=challenge,
                         status="running", error=None, readout="",
                         created=_now_iso(), hitl=1 if hitl else 0,
                         squad_slug=squad_slug,
                         models=json.dumps(models, ensure_ascii=False) if models else None,
                         client_key=client_key))

async def get_session(sid) -> SessionResult | None:
    async with SessionLocal() as s:
        row = await s.get(SessionORM, sid)
        if row is None: return None
        arts = (await s.execute(
            select(ArtifactORM).where(ArtifactORM.session_id == sid)
                               .order_by(ArtifactORM.ordinal))).scalars().all()
    # ... monta SessionResult/PhaseArtifact/Deliverable/PausedGate como hoje
```

- `init_db()`: **removida** do boot (schema agora é responsabilidade do Alembic). O
  `main.py` deixa de chamá-la. (Opcional: manter um `init_db()` no-op documentando a
  troca — decidir na execução; default = remover a chamada.)
- `reconcile_interrupted()`: continua (UPDATE status='error' WHERE status='running'),
  agora async; chamado no lifespan via `await`.
- Reads no caminho do stream (`get_session`) e writes idempotentes curtas usam
  `execute_write`/`shield` conforme RNF-02.

### Blast radius nas rotas (`routes/sessions.py`)

| Função | Hoje | Depois |
|---|---|---|
| `create_session`, `approve_gate`, `get`, `list`, `rename`, `set_hitl`, `delete`, `chat`, `chat_history` | `def` + `store.*` | `async def` + `await store.*` |
| `_run_session` (worker em thread) | `store.*` direto | `db_call(store.*)` |
| `stream_session.gen()` (gerador SSE síncrono) | `store.get_session` direto | `db_call(store.get_session(...))` |

O `broker` (`queue.Queue`) e o modelo de threads **não mudam** — só a fronteira do
banco. O `_run_session` continua rodando em thread (o `CrewRunner.run` é síncrono e
CPU/IO-bound em LLM); só as chamadas ao store passam pela ponte.

## 5. Config (`config.py`) + fontes (`adapters/config/`)

Portar do legacy `src/config.py` a classe `Settings(BaseSettings)` com:
- `database_url: str = ""` (SEM `validation_alias` — o secret entrega pelo nome do
  campo), `db_schema: str = "ai_squad"`, `pool_size/max_overflow/pool_recycle/echo_sql`,
  bootstrap AWS (`aws_secret_arn`, `aws_region`, `aws_endpoint_url`).
- Propriedades `async_database_url` (asyncpg), `sync_database_url` (psycopg2, p/ Alembic),
  `database_backend_log` (sem senha).
- `settings_customise_sources`: precedência `init > AwsSecret > AI_SQUAD_TEST_DB >
  env(sem database_url) > .env(sem database_url) > file_secret`.
- `require_valid_database_url()` FORA do pydantic (RNF-04) + `get_settings()` com
  `lru_cache` que valida.

As envs de INFRA do protótipo continuam com prefixo `CREW_` (host/porta/LLM/skill).
As envs de **banco** (`DATABASE_URL`, `DB_SCHEMA`) NÃO levam prefixo. **Compatibilidade:**
o `config.py` atual expõe constantes de topo (`config.LLM_PROVIDER`, `config.API_PORT`,
etc.) consumidas em vários módulos — mantê-las (derivadas de `get_settings()` ou
preservadas como estão via `os.getenv`). Só o pedaço de **banco** é novo; o resto do
`config.py` é preservado para não quebrar `llm/provider.py`, `engine/*`, `routes/*`.
`config.DB_PATH` é removido (nada mais lê SQLite) — grep confirma uso só em `store.py`
e no log de `main.py`.

Portar 1:1 (mesmos comentários/lições) do legacy:
`adapters/config/aws_secret_source.py`, `exclude_fields_source.py`,
`test_db_url_source.py`. (O `AwsSecretSource` já suporta LocalStack via
`AWS_ENDPOINT_URL`.)

## 6. Alembic

Portar `alembic.ini` + `alembic/env.py` do legacy (schema de `settings.db_schema`,
engine SÍNCRONA via `settings.sync_database_url`, `version_table_schema=_SCHEMA`,
`CREATE SCHEMA IF NOT EXISTS` antes de rodar online).

- `alembic/env.py` importa `from models import ORMBase` → `target_metadata =
  ORMBase.metadata`.
- **Uma** revisão inicial `xxxx_sessions_artifacts_chat.py` que cria as 3 tabelas no
  schema `ai_squad` (id de revisão novo, não reaproveitado — cadeia limpa; `down_revision
  = None`). `upgrade` faz `CREATE SCHEMA IF NOT EXISTS "ai_squad"` + `create_table` x3 +
  índices; `downgrade` dropa as 3 tabelas.
- Fluxo documentado no README: `alembic upgrade head` **fora do boot** do ASGI.

## 7. Dependências (`requirements.txt`)

O protótipo usa `requirements.txt` pinado (pip), não `pyproject`. Acrescentar:
```
sqlalchemy[asyncio]>=2.0
asyncpg>=0.29
psycopg2-binary>=2.9     # Alembic (engine síncrona)
alembic>=1.13
pydantic-settings>=2.0
boto3>=1.28              # AwsSecretSource (lazy import)
```
(Manter as versões no estilo do arquivo — pinnar exato na execução conforme o que o
venv resolver, seguindo o padrão do arquivo atual.)

## 8. Testes

- **Unit (gate default, sem banco):** precedência de fontes (secret > AI_SQUAD_TEST_DB >
  env), `ExcludeFieldsSource` filtra `database_url`, `require_valid_database_url`
  fail-loud sem vazar credencial, tradução `_with_driver`/`connect_args`. Portar/adaptar
  do legacy `tests/unit/test_settings_database_url.py`.
- **Integração (`-m pg`, exige `AI_SQUAD_TEST_DB`):** fixture `prepared_db` que
  `DROP SCHEMA ai_squad CASCADE` + `alembic upgrade head`; teste ponta-a-ponta do
  `store` (create → artifact → gate → adjustments → readout → deliverable → chat →
  delete → list) validando paridade com o comportamento SQLite. Guard anti-RDS no
  conftest (não apontar `AI_SQUAD_TEST_DB` para o RDS de verdade).
- Testes existentes que hoje batem no `store` (ex.: `test_store_gate.py`,
  `test_api_flow.py`, `test_create_idempotency.py`) precisam de banco → migram para
  `-m pg` OU ganham um fake/monkeypatch do store; decidir na execução por teste
  (default: os que exercitam persistência real viram `-m pg`; os que só querem o store
  como dependência ganham stub).

## 9. Riscos & mitigações

- **R1 — asyncpg loop-bound:** mitigado pela ponte única `db_call` + engine no loop do
  app (§3). NÃO criar loop/engine por thread.
- **R2 — vazamento de conexão em SSE abortado:** `asyncio.shield` no caminho de stream
  (RNF-02, portado de `uow.py`).
- **R3 — segredo no log:** validação fora do pydantic (RNF-04, `require_valid_database_url`).
- **R4 — testes existentes quebram por exigir banco:** triagem por teste (§8); o gate
  default continua sem Postgres.
- **R5 — `config.DB_PATH`/constantes de topo:** grep antes de remover; preservar as
  constantes não-banco do `config.py` (§5).
- **R6 — dev roda imagem antiga (memória):** fora de escopo; sinalizar no handoff que
  precisa rebuild + `alembic upgrade head` no ambiente alvo antes do serviço subir.

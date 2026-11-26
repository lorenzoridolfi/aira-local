# Context — decisões do usuário (gray areas)

Capturado na fase Specify (2026-07-23) via 4 perguntas diretas.

| # | Pergunta | Escolha | Implicação |
|---|----------|---------|-----------|
| D1 | Estilo ORM/SQLAlchemy | **Async (asyncpg)** — como myapp | `store.py` vira async; rotas viram `async def`; worker em thread e gerador SSE síncrono acessam o DB via ponte para o loop do app |
| D2 | Fonte da `DATABASE_URL` | **AWS Secret Manager** (padrão legacy) | Portar `Settings(BaseSettings)` + `AwsSecretSource` + `ExcludeFieldsSource` + `TestDbUrlSource`; `env`/`.env` não alimentam `database_url`; boot fail-loud |
| D3 | Dados atuais do `crew.db` | **Começar limpo** (sem backfill) | RDS nasce vazio; `crew.db` intocado no disco |
| D4 | Schema Postgres | **Dedicado `ai_squad`** | Tabelas + `alembic_version` sob `ai_squad`; `env.py` cria o schema antes de rodar |

## Consequência técnica central (D1 + threading)

O `api-ai-squad` **não tem event loop no caminho do banco hoje** (handlers `def` +
threads daemon + gerador SSE síncrono). asyncpg é **loop-bound**: seu pool pertence ao
loop que o criou e não pode ser usado de outro loop/thread.

Portanto o design NÃO cria um loop por thread. Ele mantém **um** loop (o do ASGI),
dono do pool asyncpg, e resolve os dois contextos síncronos remanescentes com uma
ponte única:

- **Rotas simples** (create/get/list/delete/rename/hitl/approve/chat) → convertidas
  para `async def` e `await store.*` direto no loop do app.
- **Worker do pipeline** (`_run_session`, thread daemon) e **gerador SSE síncrono**
  (`stream_session`) → `db_call(coro)` = `asyncio.run_coroutine_threadsafe(coro,
  APP_LOOP).result()`.

Isto é exatamente o que a memória do projeto recomenda (evitar `anyio.from_thread.run`
na thread pool; usar `run_coroutine_threadsafe`) e o motivo do `asyncio.shield` no
caminho de stream (evitar vazamento de conexão asyncpg em stream abortado).

# api-ai-squad — Design

Arquitetura = **hexagonal do `apps/myapp`** (portas & adaptadores), com as convenções de
produção do `apps/api-personas-sinteticas-quali` para Postgres async + Alembic + Docker/CI.

## Estrutura de pacotes (src-layout)

```
apps/api-ai-squad/
├── pyproject.toml            # PEP 621 + hatchling; sources=["src"] + only-include=["src"] (achatado)
├── alembic.ini               # script_location=alembic; prepend_sys_path=.:src
├── alembic/
│   ├── env.py                # SYNC (psycopg2); cria schema ai_squad; version_table_schema
│   ├── script.py.mako
│   └── versions/
│       └── <rev>_initial_schema.py   # cria ai_squad.squads e ai_squad.agents
├── package.json              # wrapper pnpm/turbo (setup/dev/build/start/test/clean)
├── scripts/                  # venv-utils/setup/dev/start/test.mjs (gerenciam a .venv)
├── Dockerfile                # python:3.13-slim, user não-root, pip install .
├── entrypoint.sh             # alembic upgrade head && uvicorn ... --port 5803
│                             # (sem compose próprio — usa o aira-postgres da raiz)
├── .dockerignore
├── .env.example
├── README.md
├── src/                      # layout achatado: módulos direto em src/ (sem pacote namespace)
│   ├── main.py               # create_app(): FastAPI + GZip + error handlers + routers + lifespan
│   ├── config.py             # pydantic-settings; async_database_url / sync_database_url; valida postgres
│   ├── dependencies.py       # composition root: get_squad_service()
│   ├── domain/
│   │   ├── __init__.py       # re-exports
│   │   ├── entities.py       # Squad, Agent (dataclasses frozen slots)
│   │   └── errors.py         # DomainError, SquadNameAlreadyExists, SquadNotFound, InvalidAgent
│   ├── ports/
│   │   ├── __init__.py
│   │   ├── repositories.py   # SquadRepository, AgentRepository (Protocol)
│   │   └── unit_of_work.py   # UnitOfWork (Protocol)
│   ├── application/
│   │   ├── __init__.py
│   │   └── squad_service.py  # SquadService (casos de uso)
│   └── adapters/
│       ├── http/
│       │   ├── schemas.py            # DTOs Pydantic (SquadCreate/Out, AgentCreate/Out, Page)
│       │   ├── error_handlers.py     # DomainError → HTTP status
│       │   └── routes/{health.py, squad.py}   # router prefix="/squad"
│       └── persistence/
│           ├── database.py           # engine async (asyncpg) + async_sessionmaker (lru_cache)
│           ├── models.py             # ORMBase + SquadORM/AgentORM (__table_args__ schema=ai_squad)
│           ├── mappers.py            # ORM ⇄ domínio
│           ├── repositories.py       # SQLAlchemy{Squad,Agent}Repository
│           └── unit_of_work.py       # SQLAlchemyUnitOfWork
└── tests/
    ├── unit/       (fakes.py + test_entities.py + test_squad_service.py)
    └── e2e/        (test_api.py — ASGITransport; usa DB de teste)
```

Diferenças vs `myapp`: (1) Postgres async default (myapp usa SQLite); (2) schema dedicado
`ai_squad`; (3) `config.py` deriva `async_database_url`/`sync_database_url` como no personas;
(4) Alembic realmente configurado (myapp só tem README); (5) lifespan **não** faz `create_all`
em produção (migrations mandam) — em teste, e2e cria/dropa metadata.

## Modelo de domínio

```
Squad(id, name[unique], description?, created_at, agents: tuple[Agent])
Agent(id, squad_id, name, role, created_at)   # role vazio → InvalidAgent
Squad.add_agent(name, role) -> Agent           # fábrica no agregado (espelha User.place_order)
```

Mapeamento espelhando myapp: `User→Squad`, `Order→Agent`, `email→name(unique)`,
`EmailAlreadyRegistered→SquadNameAlreadyExists`, `UserNotFound→SquadNotFound`,
`InvalidOrder→InvalidAgent`.

## Componentes × Requisitos

| Componente | Arquivos | Requisitos |
| --- | --- | --- |
| App factory + lifespan | `main.py` | SQUAD-01, SQUAD-02 |
| Config Postgres | `config.py` | SQUAD-01, SQUAD-07 |
| Engine/session async | `adapters/persistence/database.py` | SQUAD-01, SQUAD-02 |
| Domínio | `domain/entities.py`, `domain/errors.py` | SQUAD-03, SQUAD-06 |
| Ports | `ports/*.py` | SQUAD-03..06 |
| Serviço | `application/squad_service.py` | SQUAD-03..06 |
| ORM + mappers + repos + UoW | `adapters/persistence/*` | SQUAD-03..06 |
| Rotas + schemas + error handlers | `adapters/http/*` | SQUAD-03..06, SQUAD-02 |
| Alembic env + migração inicial | `alembic/env.py`, `alembic/versions/*` | SQUAD-07 |
| Docker + entrypoint | `Dockerfile`, `entrypoint.sh` (DB = `aira-postgres` da raiz) | INFRA-01 |
| CI | `.gitlab-ci.yml` (raiz) | INFRA-02 |
| Proxy no gateway | `api-gateway/src/{app.ts,config/env.ts,config/constants.ts}` + teste | GW-01 |
| Readiness `/health/ready` | `adapters/http/routes/health.py` | GW-02 |

## HTTP (rotas)

O router de recurso é montado com `prefix="/squad"` (singular), casando o domínio exposto
pelo gateway — **prefixo externo == prefixo no backend**, simétrico ao `/personas`.

| Método | Rota | Handler | Códigos |
| --- | --- | --- | --- |
| GET | `/health` | liveness (sem DB) | 200 |
| GET | `/health/ready` | readiness — valida `SELECT 1` | 200 / 503 |
| POST | `/squad` | criar | 201, 409, 422 |
| GET | `/squad` | listar paginado | 200 |
| GET | `/squad/{id}` | get com agents | 200, 404 |
| POST | `/squad/{id}/agents` | add agent | 201, 404, 422 |

Sem CORS (responsabilidade do gateway). Health mora na raiz (`/health`, `/health/ready`)
para o ALB/gateway alcançarem direto no upstream; o recurso fica sob `/squad`.

## Integração com o api-gateway (`apps/api-gateway`)

Padrão Fastify + `@fastify/http-proxy` (um `register(httpProxy, {...})` por upstream). Mudanças:

1. **`src/config/env.ts`** — novo campo no `EnvSchema`:
   `API_AI_SQUAD_URL: z.string().url().default('http://localhost:5803')`.
2. **`src/config/constants.ts`** — novo timeout em `TIMEOUTS`:
   `SQUAD: 30_000` (transacional, sem LLM/streaming — folga sobre o `APP` de 15s).
3. **`src/app.ts`** — registrar o proxy (após o bloco `/personas`), mantendo o prefixo:
   ```ts
   await app.register(httpProxy, {
     upstream: env.API_AI_SQUAD_URL,
     prefix: '/squad',
     rewritePrefix: '/squad',
     http2: false,
     proxyPayloads: false,
     undici: { bodyTimeout: TIMEOUTS.SQUAD, headersTimeout: TIMEOUTS.SQUAD },
     config: { rateLimit: { max: 100, timeWindow: '1 minute' } },
     replyOptions: { onError: (reply) => { void reply.status(502).send({ code: 'UPSTREAM_UNAVAILABLE', message: 'serviço indisponível' }); } },
   });
   ```
4. **`.env` do gateway** (dev) — `API_AI_SQUAD_URL=http://localhost:5803`.
5. **Teste** — `src/__tests__/squad-prefix.spec.ts`, espelhando `personas-prefix.spec.ts`
   (upstream mockado; verifica que `/squad/x` chega como `/squad/x` no upstream).

Auth: `/squad` **não** é isenta (só `/auth` é público no `authPlugin`), então já herda a
exigência de JWT — comportamento desejado (rota protegida).

Readiness: **não** incluir `api-ai-squad` em `READINESS_UPSTREAMS` nesta entrega — o serviço
recém-criado não deve poder derrubar o readiness do gateway (qualquer `down` → 503). O
serviço expõe `/health/ready` para inclusão futura quando estiver estável/deployado.

> Produção (hairpin): `API_AI_SQUAD_URL` apontará para o ALB público, que roteia `/squad/*`
> ao serviço. Como o proxy **mantém** o prefixo (rewritePrefix `/squad`), o path bate a regra
> do ALB — mesmo raciocínio documentado para `/personas`. Provisionar a regra `/squad/*` no
> ALB é infra (fora deste escopo de código), registrado como decisão.

## Config (pydantic-settings)

Campos: `database_url` (valida prefixo `postgres`), `db_schema="ai_squad"`, `pool_size`,
`max_overflow`, `pool_recycle`, `pool_pre_ping`, `echo_sql`, `api_port=5803`.
Propriedades `async_database_url` (→ `postgresql+asyncpg://`) e `sync_database_url`
(→ `postgresql://`, para Alembic), via reescrita de driver. `@lru_cache get_settings()`.

> Secret Manager (como no personas) fica **fora** desta entrega — `.env`/env bastam para o MVP;
> pode ser adicionado depois sem mudar a arquitetura.

## Alembic

- `alembic.ini`: `script_location=%(here)s/alembic`, `prepend_sys_path = .:src`, `sqlalchemy.url` resolvido no env.py.
- `env.py` **sync** (psycopg2): importa `ORMBase` de `adapters/persistence/models`, `target_metadata = ORMBase.metadata`; online cria `CREATE SCHEMA IF NOT EXISTS ai_squad` e `context.configure(..., include_schemas=True, version_table_schema="ai_squad")`. Offline espelha.
- Migração inicial `<rev>_initial_schema.py`: `op.execute("CREATE SCHEMA IF NOT EXISTS ai_squad")` + `op.create_table("squads"/"agents", schema="ai_squad")` com índices (`created_at`, FK `squad_id`, UNIQUE `name`).

## Testes

- `pyproject`: `[tool.pytest.ini_options]` `asyncio_mode="auto"`, `testpaths=["tests"]`, `pythonpath=["src"]`, marker `e2e`.
- Unit: `fakes.py` (FakeUnitOfWork/repos in-memory) + `test_squad_service.py` + `test_entities.py` — sem DB.
- e2e: `test_api.py` via `ASGITransport`; fixture cria/dropa metadata no schema `ai_squad` num Postgres de teste (`AI_SQUAD_TEST_DB`), com guarda anti-RDS (skip se var ausente, fail se URL contém `rds.amazonaws.com`), espelhando o personas.

## Riscos / decisões

- **asyncpg + Alembic**: app usa driver async; Alembic usa psycopg2 (sync) — 2 drivers, resolvido por `sync_database_url`. Requer `asyncpg` e `psycopg2-binary` no pyproject.
- **Porta 5803**: escolhida para não colidir (auth 3002/gateway 3000/app 3001/personas 5802). Confirmar se há convenção.
- **e2e exige Postgres**: sem SQLite fallback (default Postgres). Testes de DB dependem de `AI_SQUAD_TEST_DB`; unit tests rodam sem infra.

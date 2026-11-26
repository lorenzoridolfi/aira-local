# api-ai-squad — Tasks

## Execução (2026-07-16)

> **Ajuste pós-implementação**: o pacote foi **achatado** — os módulos vivem direto em
> `src/` (sem o diretório `src/api_ai_squad/`). Imports passaram a ser flat (`from domain
> import ...`), packaging via `sources=["src"] + only-include=["src"]`, uvicorn `main:app`
> (`--app-dir src` em dev), alembic mantém `prepend_sys_path=.:src`. As referências a
> `src/api_ai_squad/...` nas tasks abaixo são históricas (leia como `src/...`). Revalidado:
> wheel empacota módulos de topo, `import main` OK, unit 9 passed, alembic offline OK.

Todas as 13 tasks implementadas. Resultado dos gates:
- **T1–T10** (serviço Python): `pytest tests/unit` → **9 passed**; `from api_ai_squad.main import app` OK; `alembic history` resolve `0001_initial (head)`.
- **T9** (Alembic): `alembic upgrade head --sql` (offline) gera `CREATE SCHEMA ai_squad` + `squads` (UNIQUE name, idx created_at) + `agents` (FK→ai_squad.squads, idx) + `alembic_version` no schema. ✅
- **T11–T12** (Docker/CI): `bash -n entrypoint.sh` OK (0755); `.gitlab-ci.yml` YAML válido; `build:api-ai-squad` + loop deploy + `needs` presentes.
- **T13** (gateway): `pnpm test` → **119 passed** (novo `squad-prefix.spec.ts` incluso); `pnpm build` (tsc) limpo; nada pré-existente quebrou.

**Validação runtime (2026-07-16) — feita contra o `aira-postgres` da raiz:**
- `alembic upgrade head` **live** → schema `ai_squad` + `squads`/`agents` (rev `0001_initial (head)`). ✅
- `pytest` completo → **10 passed** (9 unit + 1 e2e em `aira_ai_squad_test`). ✅
- Smoke uvicorn real → `/health` + `/health/ready` ok, `POST /squad` 201, duplicado 409, `GET /squad` paginado. ✅
- **Pendente**: `docker build` da imagem (não verificado — sem execução do build).

Como validar quando houver um Postgres: usar o **container `aira-postgres` da raiz** (`cd <raiz> && docker compose up -d postgres`; o init provisiona `aira_ai_squad` + `aira_ai_squad_test` em `localhost:5432`), então `export AI_SQUAD_TEST_DB=postgresql+asyncpg://aira:aira@localhost:5432/aira_ai_squad_test` e `pytest`. O `.env` do serviço já aponta p/ `aira_ai_squad` no mesmo container. (Serviço NÃO tem compose próprio — decisão do usuário.)

---


Ordem por dependência. `[P]` = paralelizável (sem dependência entre si).
Convenção de código: espelhar `apps/myapp` (docstrings curtas, dataclasses no domínio,
Protocols nos ports, mappers na fronteira). Base import package: `api_ai_squad`.

Gate global: `cd apps/api-ai-squad && pytest` (unit sempre; e2e só com `AI_SQUAD_TEST_DB`).

---

## T1 — Scaffolding do pacote + packaging + config
- **What**: Criar árvore `apps/api-ai-squad/` com `pyproject.toml`, `src/api_ai_squad/__init__.py`, `config.py`, `.env.example`, `.gitignore`, `README.md`.
- **Where**: `apps/api-ai-squad/pyproject.toml`, `src/api_ai_squad/{__init__,config}.py`, `.env.example`, `README.md`.
- **Depends on**: —
- **Reuses**: `apps/myapp/pyproject.toml`, `apps/api-personas-sinteticas-quali/{pyproject.toml,config.py}` (deps + `async/sync_database_url`).
- **Done when**: `pyproject` declara `fastapi[standard]`, `sqlalchemy[asyncio]`, `asyncpg`, `psycopg2-binary`, `alembic`, `pydantic[email]`, `pydantic-settings`, dev `pytest`+`pytest-asyncio`+`httpx`; `Settings` valida prefixo postgres e expõe `async_database_url`/`sync_database_url`/`db_schema`.
- **Tests**: `python -c "from api_ai_squad.config import get_settings"` (com pythonpath src) importa sem erro.
- **Gate**: import ok.
- **Requisitos**: SQUAD-01, SQUAD-07

## T2 [P] — Domínio (entities + errors)
- **What**: `Squad`/`Agent` dataclasses (frozen, slots), `Squad.add_agent()`, erros `DomainError/SquadNameAlreadyExists/SquadNotFound/InvalidAgent`.
- **Where**: `src/api_ai_squad/domain/{__init__,entities,errors}.py`.
- **Depends on**: T1
- **Reuses**: `apps/myapp/src/myapp/domain/*`.
- **Done when**: `Agent` com `role` vazio levanta `InvalidAgent`; `Squad.add_agent` retorna `Agent` com `squad_id`.
- **Tests**: `tests/unit/test_entities.py` — role vazio → InvalidAgent; add_agent seta squad_id.
- **Gate**: `pytest tests/unit/test_entities.py` verde.
- **Requisitos**: SQUAD-03, SQUAD-06

## T3 [P] — Ports (Protocols)
- **What**: `SquadRepository`, `AgentRepository`, `UnitOfWork` como Protocols.
- **Where**: `src/api_ai_squad/ports/{__init__,repositories,unit_of_work}.py`.
- **Depends on**: T2
- **Reuses**: `apps/myapp/src/myapp/ports/*`.
- **Done when**: métodos `add/get/list/name_exists/exists` (squad) e `add` (agent); UoW com `squads`, `agents`, `commit`, `__aenter__/__aexit__`.
- **Tests**: cobertos indiretamente por T5/T7 (contratos).
- **Gate**: import ok.
- **Requisitos**: SQUAD-03..06

## T4 — Persistence: ORM + database (engine async)
- **What**: `ORMBase` + `SquadORM`/`AgentORM` (schema `ai_squad`, índices, UNIQUE name, FK); engine async + `async_sessionmaker` com `@lru_cache`.
- **Where**: `src/api_ai_squad/adapters/persistence/{models,database}.py`.
- **Depends on**: T1
- **Reuses**: `apps/myapp/.../persistence/{models,database}.py`, personas `database.py` (asyncpg pool + connect_args).
- **Done when**: modelos com `__table_args__={"schema":"ai_squad"}`; engine usa `settings.async_database_url`, `pool_pre_ping`, `pool_recycle`.
- **Tests**: `python -c "import api_ai_squad.adapters.persistence.models"` ok.
- **Gate**: import ok.
- **Requisitos**: SQUAD-01, SQUAD-05, SQUAD-07

## T5 — Persistence: mappers + repositories + unit_of_work
- **What**: mappers ORM⇄domínio; `SQLAlchemySquadRepository` (add/get com `selectinload(agents)`/list/name_exists/exists) e `SQLAlchemyAgentRepository` (add); `SQLAlchemyUnitOfWork`.
- **Where**: `src/api_ai_squad/adapters/persistence/{mappers,repositories,unit_of_work}.py`.
- **Depends on**: T3, T4
- **Reuses**: `apps/myapp/.../persistence/{mappers,repositories,unit_of_work}.py`.
- **Done when**: `get(id, with_agents=True)` usa `selectinload` (sem N+1); `name_exists`/`exists` via `select(...).exists()`.
- **Tests**: exercitado pelo e2e (T10).
- **Gate**: import ok.
- **Requisitos**: SQUAD-03, SQUAD-04, SQUAD-05, SQUAD-06

## T6 — Application: SquadService + composition root
- **What**: `SquadService` (`create_squad`, `list_squads`, `get_squad_with_agents`, `add_agent`) e `dependencies.get_squad_service()`.
- **Where**: `src/api_ai_squad/application/{__init__,squad_service}.py`, `src/api_ai_squad/dependencies.py`.
- **Depends on**: T3 (usa ports; concreto injetado)
- **Reuses**: `apps/myapp/.../application/user_service.py`, `dependencies.py`.
- **Done when**: `create_squad` checa `name_exists`→`SquadNameAlreadyExists`; `add_agent` checa `exists`→`SquadNotFound`; usa UoW + commit.
- **Tests**: `tests/unit/{fakes.py,test_squad_service.py}` — fakes in-memory; cobre 409/404 e caminho feliz.
- **Gate**: `pytest tests/unit/test_squad_service.py` verde.
- **Requisitos**: SQUAD-03, SQUAD-04, SQUAD-05, SQUAD-06

## T7 — HTTP: schemas + error handlers + rotas
- **What**: DTOs Pydantic (`SquadCreate/Out`, `SquadWithAgentsOut`, `AgentCreate/Out`, `Page`); `register_error_handlers` (Domain→status); router de recurso `squad` (`prefix="/squad"`) + router `health` (`/health` liveness e `/health/ready` readiness com `SELECT 1`).
- **Where**: `src/api_ai_squad/adapters/http/{schemas,error_handlers}.py`, `adapters/http/routes/{__init__,health,squad}.py`.
- **Depends on**: T6
- **Reuses**: `apps/myapp/.../http/*`, personas `routes/health.py` (padrão liveness+ready).
- **Done when**: mapeamento `SquadNameAlreadyExists→409`, `SquadNotFound→404`, `InvalidAgent→422`; rotas sob `/squad` (`POST/GET /squad`, `GET /squad/{id}`, `POST /squad/{id}/agents`) com `limit le=100`; `/health`=200 sem DB; `/health/ready` faz `SELECT 1` (503 se DB down).
- **Tests**: coberto por e2e (T10).
- **Gate**: import ok.
- **Requisitos**: SQUAD-02, SQUAD-03, SQUAD-04, SQUAD-05, SQUAD-06, GW-02

## T8 — main.py (app factory + lifespan)
- **What**: `create_app()` com `FastAPI(title=..., lifespan=...)`, `GZipMiddleware`, `register_error_handlers`, routers `squads`+`health`; lifespan descarta engine no shutdown (sem `create_all` em prod).
- **Where**: `src/api_ai_squad/main.py`.
- **Depends on**: T7
- **Reuses**: `apps/myapp/src/myapp/main.py`, personas `main.py` (lifespan/dispose).
- **Done when**: `uvicorn api_ai_squad.main:app` importa; `app` exposto a nível de módulo.
- **Tests**: coberto por e2e (T10).
- **Gate**: `python -c "from api_ai_squad.main import app"` ok.
- **Requisitos**: SQUAD-01, SQUAD-02

## T9 — Alembic: env.py + ini + migração inicial
- **What**: `alembic.ini`, `alembic/env.py` (sync psycopg2, schema `ai_squad`, `version_table_schema`, `include_schemas`), `script.py.mako`, migração `initial_schema` criando `ai_squad.squads` e `ai_squad.agents`.
- **Where**: `apps/api-ai-squad/alembic.ini`, `alembic/{env.py,script.py.mako,versions/<rev>_initial_schema.py}`.
- **Depends on**: T4 (metadata dos modelos)
- **Reuses**: `apps/api-personas-sinteticas-quali/{alembic.ini,alembic/env.py,alembic/versions/*initial*}`.
- **Done when**: `alembic upgrade head` num Postgres limpo cria schema + tabelas; `alembic check`/autogenerate não acusa diffs após upgrade.
- **Tests**: (manual/gated) `alembic upgrade head` contra `AI_SQUAD_TEST_DB` cria `ai_squad.squads`+`ai_squad.agents`.
- **Gate**: upgrade sobe sem erro quando DB disponível; senão, revisão importa (`python -c` no módulo da versão).
- **Requisitos**: SQUAD-07

## T10 — Testes (unit fakes + e2e)
- **What**: Consolidar `tests/` (unit já de T2/T6) + `tests/e2e/test_api.py` (ASGITransport) cobrindo fluxo 201/409/200/404/422; fixture com guarda anti-RDS (`AI_SQUAD_TEST_DB`).
- **Where**: `apps/api-ai-squad/tests/{unit/*,e2e/test_api.py,__init__.py}`.
- **Depends on**: T8, T9
- **Reuses**: `apps/myapp/tests/e2e/test_api.py`, personas `tests/integration/conftest.py` (guarda anti-RDS).
- **Done when**: `pytest tests/unit` verde sem infra; `pytest tests/e2e` verde com `AI_SQUAD_TEST_DB` setado.
- **Tests**: os próprios.
- **Gate**: `pytest` (unit) verde.
- **Requisitos**: SQUAD-02..06

## T11 [P] — Docker + entrypoint
- **What**: `Dockerfile` (python:3.13-slim, user não-root, `pip install .`, EXPOSE 5803), `entrypoint.sh` (`alembic upgrade head` + uvicorn), `.dockerignore`. **Sem compose próprio** — o DB de dev é o container `aira-postgres` do `docker-compose.yml` da RAIZ (init provisiona `aira_ai_squad`/`aira_ai_squad_test`).
- **Where**: `apps/api-ai-squad/{Dockerfile,entrypoint.sh,.dockerignore}`; `docker/postgres/init/01-create-databases.sh` (raiz).
- **Depends on**: T1 (packaging), T9 (alembic no boot)
- **Reuses**: `apps/api-personas-sinteticas-quali/{Dockerfile,entrypoint.sh,.dockerignore}`; `docker/postgres/init/01-create-databases.sh`.
- **Done when**: `docker build` conclui; entrypoint executável e ordem alembic→uvicorn correta.
- **Tests**: `docker build -f apps/api-ai-squad/Dockerfile .` conclui (se Docker disponível), senão lint visual.
- **Gate**: build ok (quando Docker disponível).
- **Requisitos**: INFRA-01

## T12 — CI: job build + deploy no .gitlab-ci.yml
- **What**: Adicionar `build:api-ai-squad` (template `<<: *build`, SERVICE=api-ai-squad, DOCKERFILE=apps/api-ai-squad/Dockerfile, CONTEXT=".") e incluir `api-ai-squad` no loop de deploy + `needs`.
- **Where**: `.gitlab-ci.yml` (raiz).
- **Depends on**: T11
- **Reuses**: linhas `build:api-personas`/deploy loop existentes.
- **Done when**: `grep build:api-ai-squad .gitlab-ci.yml` e o serviço no `for s in ...` e no `needs`.
- **Tests**: `grep` confirma; YAML válido.
- **Gate**: YAML parseável (`python -c "import yaml,sys; yaml.safe_load(open('.gitlab-ci.yml'))"`).
- **Requisitos**: INFRA-02

## T13 — Gateway: proxy `/squad` (env + timeout + rota + teste)
- **What**: Expor o serviço no api-gateway sob `/squad`. Adicionar `API_AI_SQUAD_URL` ao `EnvSchema`; `TIMEOUTS.SQUAD=30_000`; `register(httpProxy, {prefix:'/squad', rewritePrefix:'/squad', upstream: env.API_AI_SQUAD_URL, ...})` (após o bloco `/personas`, com onError 502 e rateLimit); atualizar `.env` do gateway; teste espelhando `personas-prefix.spec.ts`.
- **Where**: `apps/api-gateway/src/config/env.ts`, `apps/api-gateway/src/config/constants.ts`, `apps/api-gateway/src/app.ts`, `apps/api-gateway/.env`, `apps/api-gateway/src/__tests__/squad-prefix.spec.ts`.
- **Depends on**: T8 (upstream existe/roda), T7 (rotas `/squad`)
- **Reuses**: bloco proxy `/personas` em `app.ts`; `src/__tests__/personas-prefix.spec.ts`.
- **Done when**: `/squad/**` é encaminhado ao upstream mantendo o prefixo; upstream down → 502; sem token → 401 (herdado do authPlugin). **Não** adicionar a `READINESS_UPSTREAMS`.
- **Tests**: `apps/api-gateway` → `pnpm test` (vitest) inclui `squad-prefix.spec.ts` verde.
- **Gate**: `cd apps/api-gateway && pnpm test` verde; `pnpm build` (tsc) sem erro.
- **Requisitos**: GW-01

---

## Grafo de dependências

```
T1 ─┬─ T2 [P] ── T3 [P] ── T5 ── T6 ── T7 ── T8 ── T10
    ├─ T4 ───────────────┘        │            │
    │   └── T9 ───────────────────┼── T11 ── T12
    └───────────────────────────── T6 (via T3)
```

Ondas sugeridas:
1. **T1** (base).
2. **T2 [P]**, **T4** (paralelas após T1).
3. **T3** (após T2), **T9** (após T4).
4. **T5** (após T3+T4), **T11 [P]** (após T9).
5. **T6** → **T7** → **T8** → **T10**.
6. **T12** (após T11), **T13** (após T8 — pode correr em paralelo com T10/T11/T12, é outro app).

## Cobertura de requisitos
| Requisito | Tasks |
| --- | --- |
| SQUAD-01 | T1, T4, T8 |
| SQUAD-02 | T7, T8, T10 |
| SQUAD-03 | T2, T5, T6, T7 |
| SQUAD-04 | T5, T6, T7 |
| SQUAD-05 | T4, T5, T6, T7 |
| SQUAD-06 | T2, T5, T6, T7 |
| SQUAD-07 | T1, T4, T9 |
| INFRA-01 | T11 |
| INFRA-02 | T12 |
| GW-01 | T13 |
| GW-02 | T7 |

Todos os 11 requisitos mapeados. ✅

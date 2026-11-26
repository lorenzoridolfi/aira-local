# ai-squad-engine-migration — Design

Reestruturação (cópia) do motor `ai_squad` (pacote-raiz interno `app`) para o layout
**src-flat** do `apps/api-ai-squad`, preservando a lógica. Fonte permanece intocada (D5).

## Princípio-guia

> **Reshape, não rewrite.** Toda a lógica de `domain/`, `application/`, `ports/` e dos
> adapters é copiada **verbatim** salvo três eixos de mudança: (1) caminho de import
> (`app.*` → src-flat), (2) config/composition (env centralizado em `config.py`, wiring em
> `dependencies.py`), (3) packaging (pyproject/Docker/entrypoint/CI). Nenhuma regra de
> negócio, prompt, primitiva ou grafo é alterado.

## Estrutura-alvo (src-layout achatado)

```
apps/api-ai-squad/
├── pyproject.toml          # deps do motor; sources/only-include=["src"]; pythonpath=["src"]
├── package.json            # wrapper pnpm (mantido; scripts venv)
├── scripts/                # venv-utils/setup/dev/start/test.mjs (mantidos; test → pytest)
├── Dockerfile              # python:3.13-slim, não-root, pip install .
├── entrypoint.sh           # uvicorn main:app --app-dir src --port 5803  (SEM alembic)
├── .env.example            # CREW_CONFIG/CREW_CONTENT/CREW_SESSIONS/CREW_API_* (sem DATABASE_URL)
├── README.md               # atualizado: motor, envs, corpus externo
├── src/
│   ├── main.py             # create_app() (ex-adapters/inbound/http/app.py) + lifespan de boot
│   ├── config.py           # pydantic-settings: envs de serviço (CREW_*), get_settings() lru_cache
│   ├── dependencies.py     # composition root (ex-composition.py): fábricas de port + fachadas
│   ├── domain/             # copiado verbatim (imports reescritos)
│   │   └── {artifacts,budget,config,consolidate,content,designer,dispatch,llm,primitives,prompt,session,spawn}/
│   ├── ports/              # 13 ports Protocol (copiados; imports reescritos)
│   ├── application/        # use-cases + primitives/ (copiados; imports reescritos)
│   └── adapters/
│       ├── http/           # ex-inbound/http: main mora em src/main.py; aqui ficam deps.py, sse.py,
│       │   │               #   roteiro.py, schemas.py, error_handlers.py(novo), routes/
│       │   └── routes/     # analyze, squad(select), work, deliverable, health
│       ├── persistence/    # ex-outbound/db: filesystem_artifact_repository, sqlite_checkpoint_store
│       ├── clients/        # ex-outbound/clients: langchain_llm, langchain_agent_runner, schemas
│       ├── content/        # ex-outbound/content: filesystem_content_source, filesystem_knowledge_source, schemas
│       ├── config/         # ex-outbound/config: yaml_settings_source, env_secrets_provider
│       ├── runtime/        # ex-outbound/runtime: langgraph_runtime, langgraph_dispatcher_runtime, binders, dispatcher_binders, drive
│       ├── templates/      # ex-outbound/templates: jinja2_template_source (+ .j2), filesystem_visual_template_source
│       └── tokenizer/      # ex-outbound/tokenizer: tiktoken_token_counter
└── tests/
    ├── unit/               # NOVOS: fakes de ports + test_boot_wiring + testes de domínio puro portáveis
    └── __init__.py
```

## Mapa de reescrita de imports (mecânico, aplicável a todo `src/`)

| De (fonte) | Para (alvo src-flat) |
| --- | --- |
| `from app.domain…` / `import app.domain…` | `from domain…` |
| `from app.ports…` | `from ports…` |
| `from app.application…` | `from application…` |
| `from app.adapters.inbound.http…` | `from adapters.http…` |
| `from app.adapters.outbound.db…` | `from adapters.persistence…` |
| `from app.adapters.outbound.clients…` | `from adapters.clients…` |
| `from app.adapters.outbound.content…` | `from adapters.content…` |
| `from app.adapters.outbound.config…` | `from adapters.config…` |
| `from app.adapters.outbound.runtime…` | `from adapters.runtime…` |
| `from app.adapters.outbound.templates…` | `from adapters.templates…` |
| `from app.adapters.outbound.tokenizer…` | `from adapters.tokenizer…` |
| `from app import composition` / `app.composition…` | `import dependencies` / `dependencies…` |
| `from app.adapters.inbound.http import app` (create_app) | `from main import create_app` |

Regras: aplicar por prefixo mais específico primeiro (evitar `app.adapters.outbound` virar
`adapters.outbound`); validar com `grep -rn "app\." src` até zero; conferir strings/relativos.

## Movimentação de arquivos (fonte → alvo)

| Fonte (`…/ai_squad/`) | Alvo (`…/api-ai-squad/src/`) |
| --- | --- |
| `domain/**` | `domain/**` (verbatim) |
| `ports/**` | `ports/**` (verbatim) |
| `application/**` (inclui `primitives/`) | `application/**` (verbatim) |
| `composition.py` | `dependencies.py` (adaptado: config via `get_settings()`) |
| `adapters/inbound/http/app.py` | `main.py` (create_app + lifespan) |
| `adapters/inbound/http/main.py` | **descartado** (entrypoint uvicorn vai p/ entrypoint.sh/pyproject) |
| `adapters/inbound/http/{deps,sse,roteiro,schemas}.py` | `adapters/http/{deps,sse,roteiro,schemas}.py` |
| `adapters/inbound/http/routes/**` | `adapters/http/routes/**` |
| `adapters/inbound/cli/**` | **descartado** (D3) |
| `adapters/outbound/db/**` | `adapters/persistence/**` |
| `adapters/outbound/clients/**` | `adapters/clients/**` |
| `adapters/outbound/content/**` | `adapters/content/**` |
| `adapters/outbound/config/**` | `adapters/config/**` |
| `adapters/outbound/runtime/**` | `adapters/runtime/**` |
| `adapters/outbound/templates/**` (inclui `.j2`) | `adapters/templates/**` |
| `adapters/outbound/tokenizer/**` | `adapters/tokenizer/**` |
| `adapters/outbound/cache/` (vazio) | **descartado** |

## Remoções do scaffold atual (CLEAN)

Remover de `apps/api-ai-squad/`:
- `src/domain/entities.py` (Squad/Agent placeholder), `src/domain/errors.py` (erros CRUD) —
  **substituídos** pelo domínio do motor. `src/domain/__init__.py` reescrito para o motor.
- `src/application/squad_service.py`, `src/application/__init__.py` (reescrito).
- `src/adapters/persistence/{database,models,mappers,repositories,unit_of_work}.py` (SQLAlchemy).
- `src/adapters/http/{schemas,error_handlers}.py` (CRUD) + `routes/squad.py` (CRUD) — os do
  motor os substituem.
- `src/ports/{repositories,unit_of_work}.py`.
- `src/dependencies.py` (CRUD) — substituído pelo composition do motor.
- `src/main.py` (CRUD) — substituído pelo create_app do motor.
- `alembic/`, `alembic.ini`.
- `tests/unit/{fakes,test_entities,test_squad_service}.py`, `tests/e2e/**` (CRUD/Postgres).

## Config (`config.py`) — pydantic-settings para envs de serviço

Espelha o **padrão** do api-ai-squad (BaseSettings + `@lru_cache get_settings()`), mas para
os envs do motor (não Postgres):

```python
class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="CREW_", env_file=".env", extra="ignore")
    config: str = "config.yaml"      # CREW_CONFIG  — YAML de settings de domínio
    content: str = "content"         # CREW_CONTENT — raiz do content package
    sessions: str = "sessions"       # CREW_SESSIONS
    api_host: str = "0.0.0.0"        # CREW_API_HOST
    api_port: int = 5803             # CREW_API_PORT  (porta do api-ai-squad)
    # paths derivados como properties (Path(...))
```

- Os **domain settings** (models/budget/content_root) continuam carregados por
  `SettingsSource` (YAML) + `domain.config.parse` no boot — **não** migram para `config.py`
  (CFG-03). `config.py` cobre só a infra/serviço.
- `dependencies.py` e `main.py` passam a ler paths/porta de `get_settings()` em vez de
  `os.environ` direto (mantendo os mesmos nomes de env via `env_prefix="CREW_"`).

## Composition root (`dependencies.py`)

Cópia de `composition.py` com duas mudanças:
1. `config_path_from_env()` / leituras `os.environ.get("CREW_*")` → `get_settings()`.
2. Fábricas e fachadas idênticas (`build_settings`, `build_llm`, `build_content_source`,
   `build_registry_from`, `start_team_session`, `start_resume_session`,
   `start_dispatch_session`, `lint_report`, wiring de binders/runtime).

`main.py` (lifespan) e as rotas consomem `dependencies` exatamente como consumiam
`composition`.

## HTTP: app factory, roteamento e health

- `src/main.py` = `create_app()` (ex-`app.py`): `FastAPI(title="AI Squad API")`, registra
  routers, `lifespan` de boot (build settings/registry/ports → `AppState` em
  `app.state.deps`), `app = create_app()`. `register_error_handlers(app)` (novo, ver abaixo).
- **Prefixo `/squad`**: os routers do motor (`analyze`, `squad`(select), `work`,
  `deliverable`) são incluídos com `prefix="/squad"` → `POST /squad/sessions/analyze`,
  `POST /squad/sessions/{id}/select-squad`, `POST /squad/sessions/{id}/plan`,
  `POST /squad/sessions/{id}/resume`, `GET /squad/sessions/{id}/deliverable`. Preserva o
  proxy `/squad` do gateway **sem alterá-lo** (GW-01).
- **Health na raiz** (novo `routes/health` do target, substituindo o health informativo):
  - `GET /health` → `{"status":"ok"}` liveness, **sem** `Depends(get_app_state)` (não força boot).
  - `GET /health/ready` → readiness: 200 se `app.state.deps` existe (boot concluído),
    503 caso contrário. Sem tocar LLM.
  - O health **informativo** do motor (provider/teams) é preservado como `GET /squad/health`
    (usa `AppState`) — parity com o comportamento original, agora sob `/squad`.
- **Confinamento de framework**: `fastapi`/`starlette` só em `adapters/http` + `main.py`
  (contrato do motor mantido).
- **error_handlers.py** (novo, padrão do target): mapeia erros de domínio do motor
  (`domain.content.errors.ContentParseError`, erros de config/validação) → HTTP nas rotas
  **não-SSE** (ex.: `deliverable`, `select-squad`). Rotas SSE continuam emitindo
  `event: error` no stream (comportamento do motor preservado).

## Persistência (adapters/persistence) e allowlist do checkpoint

- `filesystem_artifact_repository.py` e `sqlite_checkpoint_store.py` movidos verbatim.
- **`_STATE_MODULES`** (allowlist de módulos serializáveis do serde msgpack) em
  `sqlite_checkpoint_store.py` referencia caminhos `app.domain.session.…` — **atualizar**
  para `domain.session.…` (senão o resume falha ao desserializar o estado). Ponto de atenção
  crítico (Edge Case).

## Dependências (`pyproject.toml`)

```
dependencies = [
  "fastapi[standard]>=0.115", "uvicorn>=0.30",
  "langgraph>=0.2", "langgraph-checkpoint-sqlite>=2.0",
  "langchain>=0.3", "langchain-core>=0.3",
  "tiktoken>=0.7", "jinja2>=3.1",
  "python-frontmatter>=1.1", "pyyaml>=6.0", "python-dotenv>=1.0",
  "anyio>=4.0", "pydantic>=2.0", "pydantic-settings>=2.0",
]
# REMOVER: asyncpg, sqlalchemy, psycopg2-binary, alembic
[project.optional-dependencies] dev = ["pytest>=8.0", "pytest-asyncio>=0.24", "httpx>=0.27"]
```
> Versões exatas do provider (langchain_openai/anthropic/bedrock) dependem do `config.yaml`
> do corpus (D4). Nesta entrega instalamos a stack langchain/langgraph base; adapters de
> provider específicos entram quando o corpus for provisionado (documentar no README).
> **A confirmar na implementação**: nome/pino do pacote do `SqliteSaver`
> (`langgraph-checkpoint-sqlite`) e a stack langchain mínima — validar via import real, não presumir.

## Packaging

- **entrypoint.sh**: `exec uvicorn main:app --app-dir src --host "${CREW_API_HOST:-0.0.0.0}"
  --port "${CREW_API_PORT:-5803}"` (remover `alembic upgrade head`).
- **Dockerfile**: manter base/usuário/`pip install .`; remover qualquer passo Postgres/alembic.
- **.env.example**: `CREW_CONFIG=config.yaml`, `CREW_CONTENT=content`, `CREW_SESSIONS=sessions`,
  `CREW_API_PORT=5803` (+ comentário de que o corpus é externo).
- **scripts/test.mjs**: apontar para `pytest tests/unit`.
- **CI**: manter `build:api-ai-squad`; remover step de migração se houver.

## Testes (TEST-01)

Sem corpus/LLM, cobrimos boot/wiring e domínio puro:
- `tests/unit/fakes.py`: fakes dos ports usados no wiring (LLMPort, ContentSource,
  KnowledgeSource, ArtifactRepository, CheckpointStore, TemplateSource, TokenCounter,
  AgentRunner, SettingsSource, SecretsProvider).
- `tests/unit/test_app_boot.py`: `create_app()` monta sem erro; `GET /health` 200;
  `GET /health/ready` 503 sem boot e 200 com `AppState` fake injetado via
  `dependency_overrides`; rotas do motor presentes sob `/squad/*` no OpenAPI.
- `tests/unit/test_composition_wiring.py`: `dependencies.build_*` devolvem instâncias que
  satisfazem os Protocols (com SettingsSource/SecretsProvider fakes) — sem tocar disco real.
- **Portar** os testes de domínio puro que **não** dependem de corpus, se houver equivalentes
  triviais (primitivas/prompt/dispatch determinísticos). Caso o esforço seja alto, criar um
  conjunto mínimo novo. (Nenhum teste veio da fonte — ver spec Out of Scope.)

## Componentes × Requisitos

| Componente | Arquivos | Requisitos |
| --- | --- | --- |
| Reescrita de namespace/imports | todo `src/**` | MIG-01, MIG-04 |
| Flatten de adapters | `src/adapters/**` | MIG-02 |
| Move domain/ports/application | `src/{domain,ports,application}/**` | MIG-03 |
| Config | `src/config.py` | CFG-01, CFG-03 |
| Composition root | `src/dependencies.py` | CFG-02 |
| App factory + routers + prefixo | `src/main.py`, `adapters/http/routes/**` | HTTP-01 |
| Health | `adapters/http/routes/health.py` | HTTP-02 |
| AppState/DI + error handlers + confinamento | `adapters/http/{deps,error_handlers}.py` | HTTP-03 |
| Persistência + allowlist checkpoint | `adapters/persistence/**` | MIG-02 (+Edge Case) |
| Remoção scaffold/SQLAlchemy | ver "Remoções" | CLEAN-01 |
| Remoção Alembic | `alembic/`, `alembic.ini` | CLEAN-02 |
| Deps | `pyproject.toml` | DEPS-01 |
| Docker/entrypoint/env/scripts | raiz do app | PKG-01 |
| CI | `.gitlab-ci.yml` | PKG-02 |
| Testes | `tests/unit/**` | TEST-01 |
| Gateway (verificar, não alterar) | `apps/api-gateway/**` | GW-01 |
| README | `README.md` | DOC-01 |

## Riscos / decisões

- **Boot exige corpus** (D4): o `lifespan` carrega Registry de `CREW_CONTENT`; sem corpus o
  boot real falha. Mitigação: testes usam `create_app()` **sem** lifespan + `AppState` fake;
  `import main` valida imports. Verificação de sessão real fica pós-corpus.
- **Allowlist do checkpoint** (`_STATE_MODULES`): esquecer de reescrever os caminhos quebra o
  `resume`. Tarefa dedicada + teste (se viável) / nota no README.
- **Pinos de dependência** (langgraph/langchain/checkpoint-sqlite): a fonte não trouxe
  `pyproject` próprio. Resolver os pinos por **import real** na venv (não presumir); registrar
  os que funcionarem. Seguir a Knowledge Verification Chain (Context7/docs) se um import falhar.
- **Nome de rota `squad.py`**: o route de select-squad do motor tem o mesmo basename do CRUD
  removido — remover o CRUD antes (ordem de tarefas garante).
- **Colisão de `domain/__init__`, `application/__init__`**: reescrever os `__init__.py` do
  target para reexportar o motor (não o Squad/Agent).
- **import-linter** (se houver contratos): a fonte cita contratos ("FastAPI confinado…").
  Se vierem configs de lint, ajustar os caminhos; caso contrário, documentar como dívida.

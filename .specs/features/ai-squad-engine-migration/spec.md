# ai-squad-engine-migration — Specification

## Problem Statement

O motor de orquestração multi-agente (LangGraph) hoje vive **dormente** em
`apps/api-personas-sinteticas-quali/src/ai_squad/` (~9.181 LOC, 111 arquivos, pacote-raiz
interno `app`, untracked, sem testes, sem wiring, zero acoplamento com o host). O serviço
`apps/api-ai-squad/` existe como um scaffold hexagonal **src-flat** (Postgres CRUD Squad/Agent)
que serviu de casca de convenções, mas cujo domínio é um placeholder.

Esta entrega **migra (copia + reestrutura) o código do motor `ai_squad` para dentro de
`apps/api-ai-squad/`**, mantendo **fielmente as convenções arquiteturais** do api-ai-squad
(src-flat, camadas `domain/ports/application/adapters`, ports Protocol, config
pydantic-settings, composition root em `dependencies.py`, error handlers, app factory em
`main.py`, testes unit, packaging Docker/CI), **sem reescrever a lógica do motor**. O
scaffold CRUD Squad/Agent é substituído. A persistência do motor (filesystem + SQLite)
permanece como adapters outbound.

> Escopo definido em `context.md` (D1–D5). A fonte `ai_squad` **não** é apagada.

## Goals

- [ ] `apps/api-ai-squad` passa a hospedar o motor de orquestração, executável via
      `uvicorn main:app --app-dir src`, subindo (boot) sem tocar em LLM real.
- [ ] Namespace `app.*` reescrito para o layout **src-flat** do api-ai-squad
      (`domain/ports/application/adapters` no topo de `src/`).
- [ ] `adapters/inbound|outbound` achatados para `adapters/{http,persistence,clients,content,config,runtime,templates,tokenizer}`.
- [ ] Config via `config.py` (pydantic-settings, `get_settings()` lru_cache) para os envs de
      serviço do motor (`CREW_*`); domain settings continuam via `SettingsSource`/YAML.
- [ ] Composition root em `dependencies.py` (ex-`composition.py`), consumindo `get_settings()`.
- [ ] Scaffold CRUD Squad/Agent + camada SQLAlchemy + Alembic **removidos**.
- [ ] `pyproject.toml` com as deps do motor (langgraph, langchain, tiktoken, jinja2,
      python-frontmatter, pyyaml, python-dotenv, anyio, …) e **sem** asyncpg/sqlalchemy/alembic/psycopg2.
- [ ] Rotas do motor sob `/squad` (preservando o proxy do gateway) + `/health` e
      `/health/ready` na raiz.
- [ ] Packaging deployável: Dockerfile + entrypoint (uvicorn, sem `alembic upgrade`) +
      `.env.example` (`CREW_*`) + scripts/package.json + job de CI.
- [ ] Testes unit de boot/wiring (fakes dos ports; sem LLM/corpus) verdes.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Portar artefatos/checkpoints para Postgres | D1: conformidade estrutural; SQLite/filesystem permanecem |
| CLI (typer/rich) | D3: api-ai-squad só expõe HTTP |
| Content package + `config.yaml` (corpus) | D4: não está no repo; provisionado por env depois |
| Verificação de sessão LLM real (analyze→plan ponta-a-ponta) | D4: exige corpus + credenciais de provider |
| Apagar a fonte `ai_squad` em personas-quali | D5: diretiva explícita — permanece intocada |
| Portar a suíte de testes original do motor | Não veio junto (ficou no projeto de origem); criamos testes de boot/wiring |
| Provisionar regra `/squad/*` no ALB / rodar o pipeline | Infra/operação, fora do escopo de código |

---

## User Stories

### P1: Motor migrado e bootável nas convenções do api-ai-squad ⭐ MVP

**User Story**: Como desenvolvedor da plataforma, quero o motor `ai_squad` dentro de
`apps/api-ai-squad` no layout src-flat, para ter o motor padronizado nas convenções do
serviço e pronto para evoluir.

**Why P1**: É o núcleo da entrega — sem a reestruturação de namespace e camadas nada roda.

**Acceptance Criteria**:

1. WHEN inspeciono `apps/api-ai-squad/src/` THEN as camadas `domain/`, `ports/`,
   `application/` (com `primitives/`) e `adapters/` SHALL existir no topo (sem pacote `app`
   nem `ai_squad` intermediário), e nenhum arquivo `.py` SHALL conter `from app.` ou `import app.`.
2. WHEN inspeciono `adapters/` THEN SHALL haver `http/`, `persistence/`, `clients/`,
   `content/`, `config/`, `runtime/`, `templates/`, `tokenizer/` — **sem** o nível
   `inbound/`/`outbound/`.
3. WHEN executo `python -c "import main"` (com `pythonpath=src`) THEN o import SHALL
   resolver sem `ModuleNotFoundError` (todos os imports internos reescritos).
4. WHEN comparo a **lógica** de domain/application/adapters com a fonte THEN ela SHALL ser
   idêntica salvo: caminho de import, config/DI e ajustes de packaging (nenhuma regra de
   negócio reescrita).

**Independent Test**: `grep -r "from app\.\|import app\." src` retorna 0; `python -c "import main"` OK.

---

### P1: Config + composition root nas convenções do target ⭐ MVP

**User Story**: Como mantenedor, quero config centralizada (pydantic-settings) e um
composition root único (`dependencies.py`), para o motor seguir o padrão do api-ai-squad.

**Why P1**: A borda e o boot dependem do composition; a config precisa casar a convenção.

**Acceptance Criteria**:

1. WHEN a app sobe THEN os envs de serviço (`CREW_CONFIG`, `CREW_CONTENT`, `CREW_SESSIONS`,
   host/porta) SHALL ser lidos via `config.get_settings()` (pydantic-settings, `lru_cache`),
   não por `os.environ` espalhado.
2. WHEN o composition amarra ports↔adapters THEN SHALL viver em `src/dependencies.py`
   (ex-`composition.py`), expondo as fábricas/fachadas consumidas pela borda.
3. WHEN os domain settings (models/budget) são carregados THEN SHALL continuar via
   `SettingsSource` (YAML) + `domain.config.parse` — **sem** colapsar no `config.py`.
4. `api_port` default SHALL ser **5803** (porta do api-ai-squad).

**Independent Test**: `config.get_settings().api_port == 5803`; `dependencies.py` existe e é o único a tocar env de serviço + `dotenv`.

---

### P1: Borda HTTP (SSE) do motor sob `/squad` ⭐ MVP

**User Story**: Como cliente (web/SPA via gateway), quero o fluxo de orquestração por HTTP
SSE, para conduzir uma sessão de squad.

**Why P1**: É a superfície pública do motor (D3).

**Acceptance Criteria**:

1. WHEN a app é montada THEN o app factory SHALL viver em `src/main.py` (`create_app()` +
   `app = create_app()`), registrando os routers do motor e o `lifespan` de boot.
2. WHEN registro os routers THEN `analyze`, `select-squad`, `plan`, `resume`, `deliverable`
   e o health informativo do motor SHALL ficar sob o prefixo **`/squad`** (ex.:
   `POST /squad/sessions/analyze`), preservando o proxy `/squad` do gateway sem alterá-lo.
3. WHEN chamo `GET /health` THEN SHALL responder `{"status":"ok"}` (liveness, sem AppState/boot);
   WHEN chamo `GET /health/ready` THEN SHALL validar que o boot ocorreu (registry carregado)
   e responder 200, ou não-200 se degradado.
4. WHEN um teste instancia `create_app()` sem entrar no `lifespan` THEN SHALL poder injetar
   um `AppState` fake via `dependency_overrides` (padrão preservado do motor).
5. WHEN a borda importa framework THEN `fastapi`/`starlette` SHALL permanecer confinados em
   `adapters/http` + `main.py` (contrato do motor mantido).

**Independent Test**: `TestClient(create_app())` → `GET /health` 200; rotas do motor aparecem sob `/squad/*` no OpenAPI.

---

### P1: Scaffold CRUD + camada relacional removidos ⭐ MVP

**User Story**: Como mantenedor, quero o placeholder Squad/Agent removido, para o serviço
ser inequivocamente o motor.

**Why P1**: Coexistência criaria dois domínios "squad" e dois estilos de persistência (D2).

**Acceptance Criteria**:

1. WHEN inspeciono `src/` THEN NÃO SHALL existir `application/squad_service.py`, o domain
   Squad/Agent placeholder, `adapters/persistence/{database,models,mappers,repositories,unit_of_work}.py`
   (SQLAlchemy), `ports/repositories.py`, `ports/unit_of_work.py`, nem `adapters/http/routes/squad.py` do CRUD.
2. WHEN inspeciono a raiz do app THEN `alembic/` e `alembic.ini` SHALL ter sido removidos.
3. WHEN inspeciono `pyproject.toml` THEN NÃO SHALL haver `asyncpg`, `sqlalchemy`,
   `psycopg2-binary`, `alembic`.

**Independent Test**: `ls src/adapters/persistence` mostra só os adapters do motor (filesystem_artifact_repository, sqlite_checkpoint_store); `alembic/` ausente.

---

### P2: Packaging deployável (deps + Docker + CI)

**User Story**: Como responsável por deploy, quero pyproject, Dockerfile, entrypoint e CI
coerentes com o motor, para o serviço entrar no fluxo do monorepo.

**Why P2**: Necessário para deploy; não bloqueia rodar/verificar boot local.

**Acceptance Criteria**:

1. WHEN inspeciono `pyproject.toml` THEN SHALL declarar as deps do motor (langgraph,
   langchain[+core], tiktoken, jinja2, python-frontmatter, pyyaml, python-dotenv, anyio,
   fastapi, uvicorn, pydantic) e manter `sources=["src"]`/`only-include=["src"]` +
   `pythonpath=["src"]`.
2. WHEN o container inicia THEN `entrypoint.sh` SHALL rodar apenas `uvicorn main:app
   --app-dir src --host 0.0.0.0 --port 5803` (sem `alembic upgrade head`).
3. WHEN o Dockerfile builda THEN SHALL usar `python:3.13-slim`, usuário não-root, `pip install .`.
4. WHEN inspeciono `.env.example` THEN SHALL documentar `CREW_CONFIG`/`CREW_CONTENT`/`CREW_SESSIONS`
   (+ host/porta) — **sem** `DATABASE_URL`.
5. WHEN o pipeline roda THEN `build:api-ai-squad` SHALL existir/permanecer, **sem** step de migração.

**Independent Test**: `docker build` conclui; `grep` confirma job; entrypoint sem alembic.

---

### P2: Gateway `/squad` e readiness (paridade)

**User Story**: Como plataforma, quero o motor acessível via gateway em `/squad` e um
`/health/ready` consistente, para a borda e o ALB aferirem prontidão.

**Why P2**: Reaproveita o proxy existente; readiness padroniza saúde.

**Acceptance Criteria**:

1. WHEN o gateway encaminha `/squad/**` ao upstream `API_AI_SQUAD_URL` (rewritePrefix
   `/squad`) THEN as rotas do motor SHALL ser alcançadas (elas vivem sob `/squad`) — **sem
   alterar** a config atual do gateway.
2. WHEN o gateway/ALB chama `GET /health/ready` THEN o serviço SHALL responder conforme o
   estado de boot.
3. `api-ai-squad` SHALL permanecer **fora** do conjunto crítico de readiness do gateway.

**Independent Test**: teste de gateway existente (`squad-prefix.spec.ts`) continua verde; `/health/ready` acessível.

---

## Edge Cases

- WHEN o corpus (`CREW_CONTENT`) não está setado/presente THEN o **boot** (`lifespan`) do
  motor SHALL falhar ao carregar o Registry — esperado no ambiente sem corpus. Por isso a
  verificação de P1 usa **import** + `create_app()` **sem** entrar no lifespan (o boot real
  de registry é exercido só quando o corpus existir). `GET /health/ready` reflete isso.
- WHEN há colisão de nome de módulo `squad.py` (CRUD antigo vs route select-squad do motor)
  THEN o CRUD SHALL ser removido antes de posicionar a rota do motor.
- WHEN o serde de checkpoint SQLite referencia módulos de domínio THEN a allowlist
  `_STATE_MODULES` em `sqlite_checkpoint_store.py` SHALL ser atualizada para os novos
  caminhos src-flat (`domain.session.…` em vez de `app.domain.session.…`).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| MIG-01 | P1: namespace src-flat (strip `app.`) | Execute | Verified |
| MIG-02 | P1: achatar adapters inbound/outbound | Execute | Verified |
| MIG-03 | P1: mover domain/ports/application p/ topo | Execute | Verified |
| MIG-04 | P1: import interno resolve (`import main` OK) | Execute | Verified |
| CFG-01 | P1: config.py pydantic-settings (CREW_*, porta 5803) | Execute | Verified |
| CFG-02 | P1: dependencies.py como composition root | Execute | Verified |
| CFG-03 | P1: domain settings via SettingsSource/YAML preservado | Execute | Verified |
| HTTP-01 | P1: app factory em main.py + routers do motor sob `/squad` | Execute | Verified |
| HTTP-02 | P1: `/health` liveness + `/health/ready` readiness | Execute | Verified |
| HTTP-03 | P1: AppState + dependency_overrides preservado; framework confinado | Execute | Verified |
| CLEAN-01 | P1: remover scaffold CRUD + SQLAlchemy + ports repo/uow | Execute | Verified |
| CLEAN-02 | P1: remover alembic/ + alembic.ini | Execute | Verified |
| DEPS-01 | P2: pyproject deps do motor; remover asyncpg/sqlalchemy/alembic | Execute | Verified |
| PKG-01 | P2: Dockerfile + entrypoint (sem alembic) + .env.example + scripts | Execute | Verified |
| PKG-02 | P2: job CI build:api-ai-squad sem migração | Execute | Verified |
| TEST-01 | P1: testes unit de boot/wiring + fakes de ports | Execute | Verified |
| GW-01 | P2: proxy `/squad` do gateway continua válido (sem alteração) | Execute | Verified |
| DOC-01 | P2: README atualizado (motor, CREW_*, corpus externo) | Execute | Verified |

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

---

## Success Criteria

- [x] `grep -r "from app\.\|import app\." src` = 0; `python -c "import main"` OK (pythonpath=src).
- [x] `adapters/` achatado (http, persistence, clients, content, config, runtime, templates, tokenizer).
- [x] Scaffold CRUD Squad/Agent + SQLAlchemy + Alembic ausentes; deps relacionais fora do pyproject.
- [x] `TestClient(create_app())` → `GET /health` 200; rotas do motor sob `/squad/*` no OpenAPI.
- [x] `config.get_settings().api_port == 5803`; envs de serviço só em `config.py`/`dependencies.py`.
- [x] Testes unit de boot/wiring verdes (sem LLM/corpus) — 15 passed.
- [x] Fonte `ai_squad` em personas-quali **intocada** (160 arquivos, git status limpo).
- [x] Gateway `squad-prefix.spec.ts` continua verde (proxy inalterado) — 119/119.

> **Verificado** (2026-07-17) numa venv 3.13.12 com deps reais instaladas
> (langchain 1.3.14 / langgraph 1.2.9 / langgraph-checkpoint-sqlite 3.1.0):
> `import main` OK, `pytest tests/unit` 15/15, `/health` 200, `/health/ready`
> 503 sem boot / 200 com `AppState` fake, rotas sob `/squad/*` no OpenAPI.
> **Pendente pós-entrega** (fora do escopo, D4): corpus (`CREW_CONTENT`/`config.yaml`)
> para boot real do Registry e verificação de sessão LLM ponta-a-ponta.

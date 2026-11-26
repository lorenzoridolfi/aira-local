# ai-squad-engine-migration — Tasks

Fonte: `apps/api-personas-sinteticas-quali/src/ai_squad/` (**intocada** — copiar, não mover).
Alvo: `apps/api-ai-squad/`. Convenções: ver `design.md`. Decisões: ver `context.md`.

Gate padrão (sem corpus/LLM): `PYTHONPATH=src python -c "import main"` resolve;
`pytest tests/unit -q` verde; `grep -rn "from app\.\|import app\." src` = 0.

Legenda: `[P]` = paralelizável com as tarefas irmãs do mesmo bloco.

---

## Fase A — Limpeza do scaffold (pré-requisito: evita colisões de nome)

### T01 — Remover scaffold CRUD + SQLAlchemy + Alembic  · CLEAN-01, CLEAN-02
- **What**: Deletar o placeholder Squad/Agent e toda a camada relacional/migração.
- **Where**: `apps/api-ai-squad/`: `src/domain/entities.py`, `src/domain/errors.py`,
  `src/application/squad_service.py`,
  `src/adapters/persistence/{database,models,mappers,repositories,unit_of_work}.py`,
  `src/adapters/http/{schemas,error_handlers}.py`, `src/adapters/http/routes/squad.py`,
  `src/ports/{repositories,unit_of_work}.py`, `src/dependencies.py`, `src/main.py`,
  `alembic/`, `alembic.ini`, `tests/unit/{fakes,test_entities,test_squad_service}.py`,
  `tests/e2e/`. Manter por ora os `__init__.py` (reescritos na T06) e `adapters/http/routes/health.py` (substituído na T10).
- **Depends on**: —
- **Done when**: os arquivos acima não existem; `git status` mostra as remoções.
- **Gate**: n/a (estado intermediário quebrado é esperado até a Fase B).

---

## Fase B — Cópia + reestruturação do motor

### T02 [P] — Copiar domain/ ports/ application/ verbatim  · MIG-03
- **What**: Copiar as três camadas do motor para `src/` preservando a subárvore.
- **Where**: `…/ai_squad/{domain,ports,application}/**` → `apps/api-ai-squad/src/{domain,ports,application}/**` (exceto `__pycache__`).
- **Reuses**: código-fonte do motor (verbatim).
- **Depends on**: T01
- **Done when**: subárvores presentes; contagem de arquivos bate com a fonte.
- **Gate**: imports ainda `app.*` (corrigidos na T04) — sem gate isolado.

### T03 [P] — Copiar adapters achatando inbound/outbound  · MIG-02
- **What**: Copiar adapters aplicando o flatten do design; app factory vai para `main.py`;
  descartar CLI, `inbound/http/main.py`, `outbound/cache/`.
- **Where**: `outbound/db`→`adapters/persistence`; `outbound/clients`→`adapters/clients`;
  `outbound/content`→`adapters/content`; `outbound/config`→`adapters/config`;
  `outbound/runtime`→`adapters/runtime`; `outbound/templates`→`adapters/templates` (com `.j2`);
  `outbound/tokenizer`→`adapters/tokenizer`; `inbound/http/{deps,sse,roteiro,schemas}.py` +
  `routes/**` → `adapters/http/…`; `inbound/http/app.py` → `src/main.py` (base da T09).
- **Depends on**: T01
- **Done when**: `adapters/` sem `inbound/`/`outbound/`; sem `cli/`; `.j2` presentes em `adapters/templates`.
- **Gate**: imports ainda `app.*` — sem gate isolado.

### T04 — Reescrever imports `app.*` → src-flat  · MIG-01, MIG-04
- **What**: Aplicar o mapa de reescrita (design) em todo `src/**`, prefixo mais específico
  primeiro; ajustar `from app import composition`→`import dependencies`.
- **Where**: todo `apps/api-ai-squad/src/**/*.py`.
- **Depends on**: T02, T03
- **Done when**: `grep -rn "app\." src` só retorna ocorrências legítimas (ex.: `app.state`,
  `FastAPI` var local) — `from app.`/`import app.` = 0.
- **Gate**: `grep -rn "from app\.\|import app\." src` = 0.

### T05 — Atualizar allowlist `_STATE_MODULES` do checkpoint  · Edge Case
- **What**: Reescrever os caminhos de módulo de estado (`app.domain.session.…` →
  `domain.session.…`) na allowlist do serde msgpack.
- **Where**: `src/adapters/persistence/sqlite_checkpoint_store.py`.
- **Depends on**: T04
- **Done when**: nenhum literal `app.` na allowlist; lista cobre os módulos de `domain.session` usados em `SessionState`.
- **Gate**: `import main` OK (após T06/T07/T08).

### T06 — Reescrever `__init__.py` das camadas para reexportar o motor  · MIG-03
- **What**: Substituir os `__init__.py` do target (que reexportavam Squad/Agent/CRUD) pelos
  reexports do motor (ou vazios, conforme a fonte).
- **Where**: `src/domain/__init__.py`, `src/application/__init__.py`, `src/ports/__init__.py`,
  `src/adapters/**/__init__.py` (alinhar com a fonte do motor).
- **Depends on**: T02, T03
- **Done when**: nenhum `__init__` referencia Squad/Agent/UnitOfWork do CRUD.
- **Gate**: parte do `import main` OK final.

---

## Fase C — Config + composition

### T07 [P] — `config.py` pydantic-settings (envs de serviço)  · CFG-01, CFG-03
- **What**: Criar `config.py` espelhando o padrão do target (BaseSettings + `@lru_cache
  get_settings()`) com `env_prefix="CREW_"`, campos `config/content/sessions/api_host/api_port`
  (default 5803) e properties de path. **Não** absorver domain settings (models/budget).
- **Where**: `apps/api-ai-squad/src/config.py`.
- **Depends on**: T01
- **Done when**: `get_settings().api_port == 5803`; paths derivam de env `CREW_*`.
- **Gate**: `PYTHONPATH=src python -c "import config; print(config.get_settings().api_port)"` → 5803.

### T08 — `dependencies.py` = composition root  · CFG-02
- **What**: Portar `composition.py` para `src/dependencies.py`; trocar `os.environ.get("CREW_*")`
  por `get_settings()`; manter todas as fábricas/fachadas idênticas.
- **Where**: `src/dependencies.py`.
- **Depends on**: T04, T07
- **Done when**: sem `os.environ` de serviço em `dependencies.py`; fachadas
  (`build_registry_from`, `start_team_session`, `start_resume_session`, `build_llm`, …) presentes.
- **Gate**: `PYTHONPATH=src python -c "import dependencies"` OK.

---

## Fase D — Borda HTTP

### T09 — `main.py` app factory + routers sob `/squad`  · HTTP-01
- **What**: Montar `src/main.py` a partir do `app.py` do motor: `create_app()`, `lifespan`
  (boot via `dependencies`), `app = create_app()`; registrar `analyze`/`squad`(select)/`work`/
  `deliverable` com `prefix="/squad"`.
- **Where**: `src/main.py`; ajustes em `adapters/http/routes/**` se necessário para o prefixo.
- **Depends on**: T04, T08
- **Done when**: OpenAPI expõe `POST /squad/sessions/analyze`, `.../select-squad`, `.../plan`,
  `.../resume`, `GET /squad/sessions/{id}/deliverable`.
- **Gate**: `TestClient(create_app())` importa e monta sem erro.

### T10 — Health: `/health`, `/health/ready`, `/squad/health`  · HTTP-02
- **What**: Novo `routes/health.py`: `GET /health` liveness (sem AppState), `GET /health/ready`
  readiness (200 se `app.state.deps` existe, senão 503); preservar o health informativo do
  motor (provider/teams) como `GET /squad/health`.
- **Where**: `src/adapters/http/routes/health.py`; registro em `main.py`.
- **Depends on**: T09
- **Done when**: `GET /health` → 200 `{"status":"ok"}` sem boot; `/health/ready` → 503 sem
  `AppState`, 200 com fake.
- **Gate**: coberto pela T15.

### T11 — `error_handlers.py` + confinamento de framework  · HTTP-03
- **What**: Criar `adapters/http/error_handlers.py` (padrão do target) mapeando erros de
  domínio do motor → HTTP nas rotas não-SSE; registrar em `create_app()`. Confirmar que
  `fastapi`/`starlette` só aparecem em `adapters/http` + `main.py`.
- **Where**: `src/adapters/http/error_handlers.py`, `src/main.py`.
- **Depends on**: T09
- **Done when**: handler registrado; `grep -rln "import fastapi\|from fastapi\|starlette" src`
  só em `adapters/http/**` e `main.py`.
- **Gate**: `import main` OK.

---

## Fase E — Packaging

### T12 [P] — `pyproject.toml` deps do motor  · DEPS-01
- **What**: Substituir deps relacionais pelas do motor (design). Resolver pinos de
  langgraph/langchain/checkpoint-sqlite por **import real** na venv (não presumir);
  seguir Knowledge Verification Chain se um import falhar.
- **Where**: `apps/api-ai-squad/pyproject.toml`.
- **Depends on**: T01
- **Done when**: sem asyncpg/sqlalchemy/psycopg2/alembic; stack langchain/langgraph presente;
  `sources`/`only-include`/`pythonpath` mantidos.
- **Gate**: `pip install -e '.[dev]'` numa venv 3.13 conclui.

### T13 — Docker/entrypoint/.env.example/scripts/README  · PKG-01, DOC-01
- **What**: `entrypoint.sh` só uvicorn (sem alembic); Dockerfile sem passo Postgres/migração;
  `.env.example` com `CREW_*` (sem `DATABASE_URL`); `scripts/test.mjs`→`pytest tests/unit`;
  README atualizado (motor, envs, corpus externo, como rodar/limitações sem corpus).
- **Where**: `apps/api-ai-squad/{entrypoint.sh,Dockerfile,.env.example,scripts/test.mjs,README.md}`.
- **Depends on**: T12
- **Done when**: `grep alembic entrypoint.sh Dockerfile` = 0; `.env.example` sem `DATABASE_URL`.
- **Gate**: leitura/`docker build` (INFRA — build opcional nesta fase).

### T14 — Job de CI  · PKG-02
- **What**: Garantir `build:api-ai-squad` no `.gitlab-ci.yml` sem step de migração; ajustar se
  o job atual assumia Postgres/alembic.
- **Where**: `.gitlab-ci.yml` (raiz).
- **Depends on**: T13
- **Done when**: job presente/válido, sem `migrate`/`alembic`.
- **Gate**: YAML válido.

---

## Fase F — Testes + verificação

### T15 — Testes unit de boot/wiring + fakes  · TEST-01
- **What**: `tests/unit/fakes.py` (fakes dos ports), `test_app_boot.py` (create_app,
  `/health`, `/health/ready` com/sem AppState, rotas sob `/squad/*` no OpenAPI),
  `test_composition_wiring.py` (`dependencies.build_*` satisfazem os Protocols com fakes).
  Portar testes de domínio puro triviais se houver; senão, mínimo novo.
- **Where**: `apps/api-ai-squad/tests/unit/**`.
- **Depends on**: T09, T10, T11
- **Done when**: `pytest tests/unit -q` verde.
- **Gate**: pytest verde.

### T16 — Verificação de boot ponta-a-ponta (sem corpus)  · MIG-04
- **What**: Numa venv 3.13 com deps instaladas: `PYTHONPATH=src python -c "import main"`;
  `pytest tests/unit`; subir `TestClient` e bater `/health`. Registrar resultado real (sem
  presumir). Não roda sessão LLM (D4).
- **Where**: `apps/api-ai-squad/`.
- **Depends on**: T12, T13, T15 (e todo o código T04–T11)
- **Done when**: import OK, pytest verde, `/health` 200 observados.
- **Gate**: saída dos comandos anexada à traceability.

### T17 — Verificar gateway inalterado  · GW-01
- **What**: Confirmar que o proxy `/squad` do gateway continua correto para as rotas do motor
  (sob `/squad`) **sem alterar** config; rodar `squad-prefix.spec.ts`.
- **Where**: `apps/api-gateway/` (somente verificação).
- **Depends on**: T09
- **Done when**: teste do gateway verde; nenhuma mudança necessária no gateway (ou registrar se houver).
- **Gate**: `pnpm --filter api-gateway test` (ou equivalente) verde.

---

## Ordem sugerida / paralelismo
1. **T01** (limpeza).
2. **T02 [P] · T03 [P] · T07 [P] · T12 [P]** (cópia camadas, cópia adapters, config, deps).
3. **T04** → **T05 · T06**.
4. **T08** → **T09** → **T10 · T11**.
5. **T13** → **T14**.
6. **T15** → **T16 · T17**.

> Sub-agentes: T02/T03/T07/T12 são bons candidatos a paralelo. T04 (reescrita de imports) é
> sequencial e sensível — rodar sozinha e validar com grep antes de seguir. Após qualquer
> fase `[P]`, revisar `git diff` de todos os arquivos (memória: stash concorrente de
> sub-agentes pode reverter mudanças).

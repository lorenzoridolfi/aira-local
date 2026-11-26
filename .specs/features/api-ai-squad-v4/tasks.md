# api-ai-squad-v4 — Tasks

**Design**: [`design.md`](design.md) · **Spec**: [`spec.md`](spec.md)
**Status**: Done (2026-10-05) — T1–T37 commitadas em `feat/api-ai-squad-v4`; gate: 646 unit + 136 integration/e2e, cobertura 97,72%
**Raiz de código**: `apps/api-ai-squad-v4/` (abreviada como `v4/`)
**Gates**: definidos em `design.md › Testing & Gates` (quick / full / coverage)

---

## Execution Plan

### Fase 1 — Fundação (sequencial)

```
T1 → T2 → T3 → T4
```

### Fase 2 — Domínio e mapeamento (paralelo após T4)

```
      ┌→ T5 ─┐
T4 ───┼→ T6 ─┼→ T8 → T9
      ├→ T7 ─┘
      └→ T10 (dump ai_crew) → T11 (schema-mapping.md)
```

### Fase 3 — Aplicação (paralelo após T9)

```
             ┌→ T13 (use cases run) ──────────────┐
T9 → T12 ────┼→ T14 (context builder + prompts) ──┼→ T16 (motor) → T17 (worker app)
(portas)     └→ T15 (dossiers domain+app) ────────┘
```

### Fase 4 — Infraestrutura (paralelo após T11, T12, T15)

```
T11+T12 → T20 (ORM próprio + Alembic baseline) ─┬→ T18 (ORM ai_crew + projeção) → T19 (catalog writer)
                                                 └→ T21 (repos run/step/artifact/human) → T22 (lease)
T12     → T23 (Redis adapters)
T12     → T24 (Azure OpenAI + fake + pricing + rate limiter local)
T15+T20 → T25 (dossiers persistência + busca híbrida) → T26 (Cohere + ingestão)
```

### Fase 5 — Composição e bordas (sequencial)

```
T17+T21+T22+T23+T24+T26 → T27 (BackgroundWorker infra) → T28 (container/main/lifespan)
T28 → T29 (auth/tenant/erros/health) → T30 (rotas runs) → T31 (rotas human+SSE) → T32 (rotas catálogo) → T33 (rotas dossiês)
```

### Fase 6 — Entrega (sequencial)

```
T33 → T34 (seed + script dossiês ai_crew) → T35 (e2e critérios) → T36 (docker/compose/Makefile) → T37 (README/decisions/cobertura)
```

---

## Task Breakdown

### T1: Pré-requisitos e esqueleto
**What**: instalar `uv`; criar `v4/pyproject.toml` (Python 3.13, deps fixadas da FONTE §3, ruff, mypy strict, pytest, import-linter), `uv.lock`, árvore vazia da FONTE §4 com `__init__.py`, `py.typed`.
**Where**: `v4/`
**Depends on**: —
**Requirement**: ARCH-01
**Done when**: `uv sync` ok; `uv run ruff check .` e `uv run mypy --strict app` verdes sobre a árvore vazia.
**Tests**: none · **Gate**: quick (sem testes)

### T2: Contratos do import-linter
**What**: contratos `layers` por módulo (interfaces/infrastructure → application → domain), `forbidden` (domain/application ⇸ fastapi, sqlalchemy, redis, openai, cohere, pydantic), `independence` entre infraestruturas de módulos.
**Where**: `v4/pyproject.toml` (`[tool.importlinter]`)
**Depends on**: T1 · **Requirement**: ARCH-02
**Done when**: `uv run lint-imports` passa; um import proibido de teste (temporário) faz falhar.
**Tests**: none · **Gate**: quick

### T3: Settings
**What**: `bootstrap/settings.py` com todos os grupos da FONTE §13 + `JWT_PUBLIC_KEY`, `ROLE_SCOPES`, `LLM_PROVIDER`, `SEARCH_PROVIDER`, `LOG_LLM_PAYLOADS`, `API_PORT`; resolução de `*_SECRET_ARN` (boto3 via `to_thread`, região pela ARN); validação `AUTH_ENABLED=false ⇒ ENV=local`; `.env.example`.
**Where**: `v4/app/bootstrap/settings.py`, `v4/.env.example`
**Depends on**: T2 · **Requirement**: ARCH-03, ARCH-04
**Done when**: unit tests: env mínima válida; `AUTH_ENABLED=false` + `ENV=dev` falha; segredo nunca aparece no `repr`/erro de validação.
**Tests**: unit · **Gate**: quick

### T4: shared (domain/application) + observabilidade
**What**: `shared/domain` (erros, `Clock`, `IdGenerator`, ids), `shared/application` (`UnitOfWork`, `Principal`, `Page`, `Cursor` opaco base64), `shared/infrastructure/observability` (structlog JSON, OTel setup), `SystemClock`, `UuidV7Generator`.
**Where**: `v4/app/shared/**`
**Depends on**: T3 · **Requirement**: ARCH-01, OBS-07
**Done when**: unit tests de cursor (ida e volta, inválido ⇒ `ValidationError`) e UUID v7 ordenável.
**Tests**: unit · **Gate**: quick

### T5: Domínio — Run, limites, usage [P]
**What**: `run.py` (`Run`, `RunStatus`, transições, invariantes), `RunLimits`, `Usage`.
**Where**: `v4/app/modules/orchestration/domain/run.py`
**Depends on**: T4 · **Requirement**: RUN-05, ENG-09
**Done when**: unit tests cobrindo a tabela de estados inteira (válidas e inválidas), terminais imutáveis, índice monotônico.
**Tests**: unit · **Gate**: quick

### T6: Domínio — Step, Decision, Artifact, HumanRequest [P]
**What**: `step.py`, `decision.py` (`delegation_hash`), `artifact.py`, `human.py`.
**Where**: `v4/app/modules/orchestration/domain/`
**Depends on**: T4 · **Requirement**: ENG-01, HUM-01
**Done when**: unit tests de `idempotency_key`, hash estável, transições de `HumanRequest`.
**Tests**: unit · **Gate**: quick

### T7: Domínio — Workflow e catálogo [P]
**What**: `workflow.py`, `catalog.py` (tipos com ids `int`, C-1..C-5).
**Where**: `v4/app/modules/orchestration/domain/`
**Depends on**: T4 · **Requirement**: ENG-03
**Done when**: unit tests de construção e `allowed_methods`.
**Tests**: unit · **Gate**: quick

### T8: DecisionValidator
**What**: serviço de domínio (par permitido, dossiês ⊆ run, delegações esgotadas ⇒ só ADVANCE/REQUEST_HUMAN/FINISH, campos obrigatórios por ação).
**Where**: `.../domain/services/decision_validator.py`
**Depends on**: T5, T6, T7 · **Requirement**: ENG-03, ENG-05
**Done when**: unit tests para cada regra e mensagem de erro legível.
**Tests**: unit · **Gate**: quick

### T9: Limites e detecção de loop
**What**: `run_limits.py` (`check_limits`, `detect_loop`).
**Where**: `.../domain/services/run_limits.py`
**Depends on**: T8 · **Requirement**: ENG-04, ENG-09
**Done when**: unit tests: cada limite, loop com `max_repeated_delegations=2`.
**Tests**: unit · **Gate**: quick

### T10: Dump do `ai_crew` [P]
**What**: `scripts/dump_ai_crew_schema.sh` lendo `DATABASE_URL` da raiz (`pg_dump --schema-only --schema=ai_crew --no-owner --no-privileges`), gerar `tests/fixtures/ai_crew_schema.sql`.
**Where**: `v4/scripts/`, `v4/tests/fixtures/`
**Depends on**: T4 · **Requirement**: PERS-02
**Done when**: arquivo gerado do banco real (sem edição manual) e aplicável num `pgvector:pg18` vazio.
**Tests**: none · **Gate**: — (verificação manual: `psql -f` num container)

### T11: `docs/schema-mapping.md`
**What**: mapeamento conceito → tabela/coluna, diferenças, mapper, e DDL das lacunas (design › Data Models).
**Where**: `v4/docs/schema-mapping.md`
**Depends on**: T10 · **Requirement**: PERS-01
**Done when**: toda coluna citada existe no dump (checado por grep), toda lacuna tem DDL.
**Tests**: none · **Gate**: —

### T12: Portas do orchestration + fakes em memória
**What**: todos os `Protocol` de `ports/outbound` e `ports/inbound`; tipos do `LlmGateway`; `tests/fakes/` com uma implementação em memória por porta (inclui `FakeLlmGateway` roteirizado, `InMemoryLeaseManager`).
**Where**: `.../application/ports/**`, `v4/tests/fakes/`
**Depends on**: T9 · **Requirement**: ENG-01, LLM-05
**Done when**: mypy strict confirma que cada fake satisfaz sua porta (atribuição tipada em teste).
**Tests**: unit · **Gate**: quick

### T13: Casos de uso de run
**What**: `StartRun`, `GetRun`, `ListRuns`, `ListRunSteps`, `GetArtifact`, `CancelRun`, `ListHumanRequests`, `AnswerHumanRequest` (com tenant em todas as leituras, idempotência).
**Where**: `.../application/use_cases/`
**Depends on**: T12 · **Requirement**: RUN-01..06, HUM-02, HUM-03
**Done when**: unit tests com fakes, incluindo outro tenant ⇒ `NotFoundError`, idempotência sem Redis.
**Tests**: unit · **Gate**: quick

### T14: ContextBuilder, política de dossiê e prompts [P]
**What**: `context_builder.py`, `dossier_policy.py`, `prompts/*.v1.txt`, `PromptRepository` de arquivo.
**Where**: `.../application/engine/`
**Depends on**: T12 · **Requirement**: ENG-02, ENG-08, ENG-10
**Done when**: unit tests: ordem das seções, corte dos resumos antigos, nunca corta sistema/etapa/catálogo, trechos delimitados, política de dossiê pequeno nos dois lados do limite.
**Tests**: unit · **Gate**: quick

### T15: Módulo dossiers — domínio e aplicação [P]
**What**: entidades, `split_markdown`, portas, `HybridSearch` (RRF + rerank + fallback), casos de uso, `DossierRetrieverFacade`, fakes (`FakeEmbeddingGateway` por hash, `FakeReranker`).
**Where**: `v4/app/modules/dossiers/{domain,application}`, `v4/tests/fakes/`
**Depends on**: T12 · **Requirement**: DOS-02..05, DOS-07
**Done when**: unit tests de chunking (cabeçalhos, alvo, sobreposição, `section_path`), RRF, fallback do rerank, limite de 5 MB.
**Tests**: unit · **Gate**: quick

### T16: RunEngine + turnos
**What**: `run_engine.py`, `orchestrator_turn.py`, `participant_turn.py` (tool loop, schema, retentativas, artefato).
**Where**: `.../application/engine/`
**Depends on**: T13, T14, T15 · **Requirement**: ENG-01, ENG-03..07, ENG-09, HUM-01, RUN-04
**Done when**: unit tests com fakes: caminho feliz até `COMPLETED`; decisão inválida nunca executa tarefa; loop ⇒ `loop_detected`; `REQUEST_HUMAN`; cancelamento entre passos; retomada sem reexecutar `SUCCEEDED`; `RUNNING` reexecuta com `attempts+1`; lease perdida ⇒ sai sem gravar.
**Tests**: unit · **Gate**: quick

### T17: Lógica do worker na aplicação
**What**: `RunScheduler` (claim → tasks, heartbeat a cada TTL/3, recuperação, shutdown gracioso) usando só portas.
**Where**: `.../application/engine/scheduler.py`
**Depends on**: T16 · **Requirement**: WRK-01, WRK-03..05
**Done when**: unit tests com relógio falso e lease em memória: limite de concorrência, heartbeat, shutdown devolve a `QUEUED`.
**Tests**: unit · **Gate**: quick

### T18: ORM espelho do `ai_crew` + projeção de workflow/catálogo
**What**: `ai_crew_models.py`, `workflow_projection.py` (D-2, D-4), mappers.
**Where**: `.../orchestration/infrastructure/persistence/`
**Depends on**: T11, T12, T20 (settings tables) · **Requirement**: PERS-03, CAT-04, CAT-05 (leitura)
**Done when**: integration tests sobre o dump: squad publicado → `Workflow` com `allowed_methods` corretos; arquivado fora; tenant vence; papel sem expert ignorado.
**Tests**: integration · **Gate**: full

### T19: CatalogWriter + ManageCatalog
**What**: escrita D-3 (rascunho único, publicada imutável, ponteiro, settings por versão) e caso de uso.
**Where**: `.../persistence/catalog_writer.py`, `.../use_cases/manage_catalog.py`
**Depends on**: T18 · **Requirement**: CAT-01..03
**Done when**: integration tests: nova versão, ativação move ponteiro, par inexistente ⇒ 422, trigger INV-10 respeitado.
**Tests**: integration · **Gate**: full

### T20: ORM próprio + Alembic baseline
**What**: `own_models.py`, `own_tables.py`, `migrations/env.py` async (`include_object`, `version_table=alembic_version_v4`, `version_table_schema=ai_crew`), migração baseline (extensão `vector` + tabelas `orch_*`, HNSW/GIN/tsv por SQL explícito).
**Where**: `v4/migrations/`, `.../persistence/`
**Depends on**: T11, T12 · **Requirement**: PERS-04, PERS-05, PERS-07
**Done when**: integration test: dump aplicado → `upgrade head` → `downgrade base` → `pg_dump` dos objetos pré-existentes idêntico ao inicial; `autogenerate` sem diff.
**Tests**: integration · **Gate**: full

### T21: Repositórios de run/step/artifact/human + UoW
**What**: repos SQLAlchemy, mappers, `SqlAlchemyUnitOfWork`, controle otimista + fencing.
**Where**: `.../persistence/repositories.py`, `shared/infrastructure/db/`
**Depends on**: T20 · **Requirement**: PERS-06, RUN-03
**Done when**: integration tests: round-trip de cada entidade, conflito de `version`, `lease_owner` errado ⇒ `LeaseLostError`, unicidade de `idempotency_key`, paginação por cursor.
**Tests**: integration · **Gate**: full

### T22: PostgresRunLeaseManager
**What**: `claim(n)` com `SKIP LOCKED`, `renew`, `release`, `recover_expired`.
**Where**: `.../persistence/lease.py`
**Depends on**: T21 · **Requirement**: WRK-01, WRK-02, WRK-04
**Done when**: integration test com 2 claimers concorrentes sobre 200 runs: interseção vazia e união completa; expirados voltam a `QUEUED`.
**Tests**: integration · **Gate**: full

### T23: Adaptadores Redis [P]
**What**: client factory (cluster/simples, TLS), breaker, `KeyBuilder`, `RedisWorkNotifier`, `RedisRunEventPublisher/Reader`, `RedisCatalogCache`, `RedisLlmRateLimiter`, `RedisIdempotencyStore`.
**Where**: `shared/infrastructure/cache/`, `.../orchestration/infrastructure/cache/`
**Depends on**: T12 · **Requirement**: OBS-01, OBS-04, LLM-04, RUN-02, CAT-05
**Done when**: integration tests com `redis:7`: XADD/XREAD, ordem + `Last-Event-ID`, semáforo respeita N, TTL; Redis derrubado ⇒ breaker abre e operações viram no-op em ≤ 1 s.
**Tests**: integration · **Gate**: full

### T24: LLM — Azure OpenAI, fake, pricing, limitador local [P]
**What**: `AzureOpenAiLlmGateway` (Responses API, strict, retry 429/`retry-after`, timeout, `Usage` com cache), `pricing.py`, limitador local, seleção `LLM_PROVIDER`; smoke `@pytest.mark.external`.
**Where**: `.../orchestration/infrastructure/llm/`
**Depends on**: T12 · **Requirement**: LLM-01..03, LLM-05, LLM-06
**Done when**: unit tests com `httpx.MockTransport`/respx: mapeamento de request, 429 com `retry-after`, cálculo de custo, nenhum payload em log com `LOG_LLM_PAYLOADS=false`.
**Tests**: unit · **Gate**: quick

### T25: Dossiers — persistência e busca híbrida
**What**: repos de dossiê (identidade+versão no `ai_crew`, D-3), documento, chunk; SQL vetorial e textual com filtro obrigatório; `SET LOCAL hnsw.iterative_scan`; recusa de `embedding_model` diferente.
**Where**: `v4/app/modules/dossiers/infrastructure/persistence/`
**Depends on**: T15, T20 · **Requirement**: DOS-01, DOS-04, DOS-05
**Done when**: integration tests: busca no dossiê A nunca devolve B (com textos idênticos nos dois), dedupe por checksum, chunk de outro modelo ignorado.
**Tests**: integration · **Gate**: full

### T26: Cohere + ingestão em segundo plano
**What**: `CohereEmbeddingGateway` (lotes, `input_type`), `CohereReranker`, `InProcessIngestionScheduler` (+ varredura de `PENDING` no boot), seleção `SEARCH_PROVIDER`.
**Where**: `v4/app/modules/dossiers/infrastructure/`
**Depends on**: T25 · **Requirement**: DOS-02, DOS-03
**Done when**: unit tests do gateway com transporte mockado; integration: documento enviado → chunks com embedding fake → status `READY`.
**Tests**: unit + integration · **Gate**: full

### T27: BackgroundWorker de infraestrutura
**What**: adapter que liga `RunScheduler` ao asyncio (sinais SIGTERM, tasks) e `python -m app.worker`.
**Where**: `.../orchestration/infrastructure/worker/`, `v4/app/worker.py`
**Depends on**: T17, T21, T22, T23, T24, T26 · **Requirement**: WRK-02, WRK-04, WRK-05, ARCH-05
**Done when**: integration tests: 2 workers × 50 runs sem execução dupla; worker morto no meio ⇒ outro conclui sem reexecutar `SUCCEEDED`; sem Redis conclui via polling.
**Tests**: integration · **Gate**: full

### T28: Container, main e lifespan
**What**: `bootstrap/container.py` (composição por `APP_MODE`, provedores), `main.py` (engine única, Redis, worker em `all`, shutdown).
**Where**: `v4/app/bootstrap/container.py`, `v4/app/main.py`
**Depends on**: T27 · **Requirement**: ARCH-05
**Done when**: unit test: container monta nos 3 modos com provedores fake; app sobe e desliga sem tarefas penduradas.
**Tests**: unit · **Gate**: quick

### T29: Auth, tenant, erros e saúde
**What**: `TokenVerifier` (PEM + JWKS, TD-1), escopos (TD-2), `TenantResolver` (TD-3), handler RFC 9457, limite de corpo, `/health/live|ready`.
**Where**: `shared/interfaces/http/`, `shared/infrastructure/auth/`
**Depends on**: T28 · **Requirement**: OBS-03, OBS-05, OBS-06, ARCH-04
**Done when**: e2e: sem token 401; escopo faltando 403; `mjv-admin` + `x-customer-id` troca tenant; ready `degraded` sem Redis e 503 sem Postgres.
**Tests**: e2e · **Gate**: full

### T30: Rotas de runs
**What**: `POST/GET /runs`, `GET /runs/{id}`, `/steps`, `/artifacts/{aid}`, `/cancel`; schemas Pydantic com exemplos.
**Where**: `.../orchestration/interfaces/http/`
**Depends on**: T29 · **Requirement**: RUN-01..04, RUN-06, OBS-08
**Done when**: e2e: 202 em < 300 ms; idempotência; outro tenant 404; cancel 202/409.
**Tests**: e2e · **Gate**: full

### T31: Rotas de human-requests e SSE
**What**: `GET /human-requests`, `POST .../answer`, `GET /events` (SSE com `Last-Event-ID`, 503 sem Redis).
**Where**: `.../orchestration/interfaces/http/`
**Depends on**: T30 · **Requirement**: HUM-02, HUM-03, OBS-02
**Done when**: e2e: eventos em ordem e retomada; answer 202/409.
**Tests**: e2e · **Gate**: full

### T32: Rotas de catálogo
**What**: as 5 rotas `/catalog/*` com escopo `catalog:admin`.
**Where**: `.../orchestration/interfaces/http/catalog_router.py`
**Depends on**: T31, T19 · **Requirement**: CAT-01..04
**Done when**: e2e: cria participante → cria workflow → ativa → `GET` mostra ativa+histórico; 403 sem escopo.
**Tests**: e2e · **Gate**: full

### T33: Rotas de dossiês
**What**: `POST /dossiers`, `/documents` (202, 413), `GET /dossiers/{id}`, `POST /search`.
**Where**: `v4/app/modules/dossiers/interfaces/http/`
**Depends on**: T32, T26 · **Requirement**: DOS-01..03, DOS-07
**Done when**: e2e: criar → enviar → `READY` → buscar; 413 acima de 5 MB.
**Tests**: e2e · **Gate**: full

### T34: Seed e ingestão dos dossiês do `ai_crew`
**What**: `scripts/seed_catalog.py` (só `ENV=local`; squad de 2 etapas, 2 participantes) e `scripts/ingest_ai_crew_dossiers.py` (TD-9).
**Where**: `v4/scripts/`
**Depends on**: T33 · **Requirement**: SEED-01, DOS-06
**Done when**: integration: seed idempotente; recusa `ENV≠local`; ingestão de fatias cria documentos sem alterar tabelas do `ai_crew`.
**Tests**: integration · **Gate**: full

### T35: Suíte e2e dos critérios de aceite
**What**: um teste por critério da FONTE §14 ainda não coberto (fluxo completo seed→run→`COMPLETED`, fora-do-catálogo, loop, humano, cancelamento, Redis fora, isolamento de dossiê, SSE, OpenAPI com exemplos).
**Where**: `v4/tests/e2e/`
**Depends on**: T34 · **Requirement**: Success Criteria
**Done when**: todos verdes no gate full.
**Tests**: e2e · **Gate**: full

### T36: Docker, compose e Makefile
**What**: `Dockerfile` multi-stage não-root, `docker-compose.yml` (pgvector pg18 com o dump em `initdb`, Redis, API em 5804, job de migração), `Makefile`.
**Where**: `v4/`
**Depends on**: T35 · **Requirement**: ARCH-06
**Done when**: `docker compose up` → `make migrate seed` → `POST /runs` com fake termina `COMPLETED` (verificação manual registrada).
**Tests**: none · **Gate**: build

### T37: Documentação e fechamento
**What**: `README.md` (rodar, configurar, arquitetura, "como adicionar um módulo"), `docs/decisions.md` (TD-1..11 + C-1..6 + decisões de execução), versão do pgvector no RDS (consultar `SHOW`/docs AWS; se não confirmável, marcar como pendente), cobertura ≥ 85%.
**Where**: `v4/README.md`, `v4/docs/decisions.md`
**Depends on**: T36 · **Requirement**: ARCH-06
**Done when**: gate coverage verde; todos os gates verdes.
**Tests**: none · **Gate**: coverage + full

---

## Validação pré-aprovação

### Check 1 — Granularidade

Tarefas maiores que "um arquivo": T12 (portas — um conceito, vários Protocols), T16 (motor — três arquivos fortemente acoplados), T23 (adaptadores Redis — mesmo cliente/breaker). Mantidas agrupadas de propósito: separar geraria tarefas que não compilam isoladas. ✅ aceitável.

### Check 2 — Diagrama × `Depends on`

| Task | Depends on (definição) | No diagrama | OK |
| --- | --- | --- | --- |
| T2–T4 | anterior | Fase 1 linear | ✅ |
| T5, T6, T7, T10 | T4 | T4 → T5/T6/T7/T10 | ✅ |
| T8 | T5, T6, T7 | → T8 | ✅ |
| T9 | T8 | T8 → T9 | ✅ |
| T11 | T10 | T10 → T11 | ✅ |
| T12 | T9 | T9 → T12 | ✅ |
| T14, T15 | T12 | T12 → T14/T15 | ✅ |
| T13 | T12 | T12 → T13 | ✅ |
| T16 | T13, T14, T15 | → T16 | ✅ |
| T17 | T16 | T16 → T17 | ✅ |
| T18 | T11, T12, T20 | T20 → T18 | ✅ |
| T19 | T18 | T18 → T19 | ✅ |
| T20 | T11, T12 | T11+T12 → T20 | ✅ |
| T21, T22 | T20 / T21 | linear | ✅ |
| T23, T24 | T12 | T12 → T23/T24 | ✅ |
| T25, T26 | T15+T20 / T25 | idem | ✅ |
| T27 | T17, T21, T22, T23, T24, T26 | idem | ✅ |
| T28–T37 | linear (+T19 em T32, +T26 em T33) | Fase 5/6 | ✅ |

Ordem efetiva da Fase 4: **T20 → (T18 → T19) ∥ (T21 → T22) ∥ T25 → T26**, com T23 e T24 livres desde T12.

### Check 3 — Testes co-localizados

| Camada | Tipo exigido | Tasks | OK |
| --- | --- | --- | --- |
| domain | unit | T5–T9 | ✅ |
| application (casos de uso, motor, contexto, dossiers app) | unit | T12–T17 | ✅ |
| persistence / lease / migração | integration | T18–T22, T25, T34 | ✅ |
| Redis | integration | T23 | ✅ |
| LLM / Cohere (adaptadores HTTP) | unit (transporte mockado) | T24, T26 | ✅ |
| worker | integration | T27 | ✅ |
| rotas | e2e | T29–T33, T35 | ✅ |
| docs/infra | none | T1, T2, T10, T11, T36, T37 | ✅ |

**Paralelismo seguro:** testes de integração/e2e usam containers por sessão de teste; tarefas `[P]` de integração (T18/T21/T23/T25) não podem rodar em paralelo **no mesmo checkout** se compartilharem `docker` com nomes fixos — testcontainers gera nomes aleatórios, então ✅.

---

## Ferramentas por task

- **Skills**: `coding-guidelines` em todas as tasks de código; `claude-api` não se aplica (provedor é Azure OpenAI); `security-best-practices` em T29.
- **MCPs**: nenhum obrigatório. Context7/Web para confirmar APIs de `openai` (Responses API no Azure), `cohere` v5 (`AsyncClientV2`) e pgvector 0.8 (`hnsw.iterative_scan`) em T24/T25/T26.

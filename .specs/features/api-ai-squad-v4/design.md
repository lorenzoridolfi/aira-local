# api-ai-squad-v4 — Design

**Spec**: [`spec.md`](spec.md) · **Decisões**: [`context.md`](context.md) · **Fonte**: [`source-spec.md`](source-spec.md)
**Status**: Approved

---

## Architecture Overview

Monólito modular hexagonal em `apps/api-ai-squad-v4/` (D-1). Dois módulos de negócio — `orchestration` e `dossiers` — mais `shared`. `bootstrap/container.py` é o único lugar que conhece todas as camadas.

```mermaid
graph TD
  subgraph interfaces
    R[routers /api/v1] --> UC
  end
  subgraph application
    UC[use cases] --> P[(ports: Protocol)]
    W[BackgroundWorker loop] -.drives.-> E[RunEngine]
    E --> P
  end
  subgraph domain
    D[Run, RunStep, Decision, Workflow, Participant, Method, RunLimits, Usage, DecisionValidator]
  end
  UC --> D
  E --> D
  subgraph infrastructure
    SA[SQLAlchemy repos + mappers] --> PG[(Postgres 18<br/>ai_crew + lacunas)]
    RD[Redis adapters<br/>notifier, events, cache, semáforo, idem] --> RC[(Redis / ElastiCache cluster)]
    AZ[AzureOpenAiLlmGateway] --> AOAI[Azure OpenAI GPT-5.4]
    CO[Cohere embed/rerank] --> COH[Cohere API]
    LE[PostgresRunLeaseManager] --> PG
  end
  P -.implementado por.-> SA & RD & AZ & CO & LE
  subgraph dossiers module
    DF[DossierRetrieverFacade] --> CO
    DF --> SA
  end
  E -- DossierRetriever --> DF
```

Fluxo de um run: `POST /runs` → `StartRun` (tx: insert run `QUEUED`) → `WorkNotifier.notify` → worker reivindica (`SKIP LOCKED`) → `RunEngine.execute` (lease + heartbeat) → passos alternados orquestrador/participante, cada um com checkpoint → terminal ou `WAITING_HUMAN` → libera lease.

---

## Code Reuse Analysis

D-1 proíbe importar o app atual. O reuso é de **conhecimento**, não de código:

| Fonte | Local | Uso |
| --- | --- | --- |
| Modelos ORM do `ai_crew` | `apps/api-ai-squad/src/ai_crew/models.py` | Referência de colunas/constraints para os modelos espelho. A verdade final é o `pg_dump` (PERS-02). |
| Regras de versionamento (INV-08/09/10, ponteiro, arquivamento) | `apps/api-ai-squad/src/ai_crew/{escrita,versioning,scoping}.py` | Reimplementar as mesmas regras no adaptador de escrita do catálogo (D-3). |
| `scoping.resolver` (tenant vence o compartilhado) | idem | Mesma regra na leitura (D-4). |
| Máquina de tenant (`x-customer-id` p/ MJV) | `apps/api-ai-squad/src/tenant.py` | Base do `TenantResolver` (ver TD-3). |
| Claims do access token | `apps/api-auth/src/application/auth/login-local.usecase.ts:53` | `sub`, `tenant_id`, `realm_access.roles`, `iss`, `aud`; RS256. |
| Chave pública RS256 | `apps/api-gateway/src/config/env.ts:18` (`AUTH_JWT_PUBLIC_KEY`) | O emissor **não publica JWKS**. |
| `DATABASE_URL` da raiz | regra do repo | Nome único da conexão. |

### Integration Points

| Sistema | Integração |
| --- | --- |
| Postgres `airadb` | Lê/escreve `ai_crew` (catálogo, dossiê); tabelas próprias no mesmo schema; `alembic_version_v4` própria. |
| api-auth | Só valida o token offline (PEM ou JWKS). |
| Gateway / front | **Nenhuma** nesta feature (fora do escopo). |
| App atual | Convivem no mesmo schema. A v3 e o ingestor continuam escrevendo no catálogo; nós respeitamos os mesmos invariantes. |

---

## Components

### shared

- **`shared/domain`**: `EntityId` (UUID v7, para entidades novas), `DomainError` e subclasses (`NotFoundError`, `InvalidTransitionError`, `ValidationError`, `ConcurrentModificationError`, `LeaseLostError`, `PayloadTooLargeError`), porta `Clock`, `IdGenerator`.
- **`shared/application`**: `UnitOfWork` (Protocol async context manager: `commit`, `rollback`, repositórios como atributos), `Principal` (`sub`, `tenant_id`, `scopes`), `Page[T]` + `Cursor`.
- **`shared/infrastructure/db`**: `create_engine(settings)` (asyncpg, TLS com `DB_SSL_ROOT_CERT`, pool configurável, sem `SET` de sessão), `Base` com naming convention, `SqlAlchemyUnitOfWorkFactory`.
- **`shared/infrastructure/cache`**: `RedisClientFactory` (`RedisCluster` quando `REDIS_CLUSTER_MODE=true`, `Redis` simples senão), `CircuitBreaker` (N falhas → aberto por `REDIS_BREAKER_COOLDOWN_SECONDS`), `KeyBuilder` (`{APP_NAME}:{ENV}:` + hash tags).
- **`shared/infrastructure/observability`**: structlog JSON, OTel (FastAPI, SQLAlchemy, Redis instrumentors; exportador OTLP opcional).
- **`shared/interfaces/http`**: handler RFC 9457, middleware de tamanho de corpo, `/health/live|ready`, dependência `get_principal` (porta `TokenVerifier` + `TenantResolver`).

### orchestration/domain

| Arquivo | Conteúdo |
| --- | --- |
| `workflow.py` | `Workflow(id: int (squad_version.id), key: str, version: int, name, steps: tuple[WorkflowStep,...], is_active)`, `WorkflowStep(ordinal, key (phase_id), goal, allowed_methods: frozenset[MethodRef], completion_criteria, max_delegations)`, `MethodRef(participant_key, method_key)` |
| `catalog.py` | `Participant(id: int, key, version, name, description, system_prompt, model_id: str \| None, max_tool_calls, uses_dossier, methods)`, `Method(id: int, key, description, instructions, output_schema: Mapping, uses_dossier)` |
| `run.py` | `Run` com `RunStatus` e métodos de transição: `start`, `wait_for_human`, `requeue`, `complete`, `fail(reason)`, `cancel`, `advance_step`, `add_usage`. `RunLimits`, `Usage` (value objects, `__add__`). |
| `step.py` | `RunStep`, `StepKind`, `StepStatus` (`RUNNING`, `SUCCEEDED`, `FAILED`), `idempotency_key()` |
| `decision.py` | `OrchestratorDecision`, `DecisionAction`, `delegation_hash()` |
| `human.py` / `artifact.py` | `HumanRequest`, `Artifact` |
| `services/decision_validator.py` | `DecisionValidator.validate(decision, step, run, delegations_used) -> None` (lança `InvalidDecisionError` com mensagem para o LLM) |
| `services/run_limits.py` | `check_limits(run, steps) -> FailureReason \| None`, `detect_loop(decisions, max_repeated) -> bool` |

### orchestration/application

- **Portas de saída** (`ports/outbound/*.py`): `RunRepository`, `RunStepRepository`, `WorkflowRepository`, `CatalogRepository`, `CatalogWriter` (D-3), `ArtifactStore`, `HumanRequestRepository`, `RunLeaseManager`, `WorkNotifier`, `RunEventPublisher`, `RunEventReader` (SSE), `IdempotencyStore`, `LlmGateway` (+ tipos `LlmMessage`, `LlmTool`, `LlmRequest`, `LlmResult`, `ToolCall`), `LlmRateLimiter`, `DossierRetriever` (+ `RetrievedChunk`), `DossierCatalog` (existência/visibilidade/tamanho/total de tokens), `SchemaValidator`, `PromptRepository`.
- **Casos de uso** (`use_cases/`): `StartRun`, `GetRun`, `ListRuns`, `ListRunSteps`, `GetArtifact`, `CancelRun`, `ListHumanRequests`, `AnswerHumanRequest`, `ManageCatalog` (create participant / create workflow / activate / list / get).
- **Motor** (`engine/`):
  - `run_engine.py` — `RunEngine.execute(run_id, owner) -> None` (loop da FONTE §6).
  - `orchestrator_turn.py` — `OrchestratorTurn.run(ctx) -> TurnOutcome` (chamada + até 2 retentativas de validação).
  - `participant_turn.py` — `ParticipantTurn.run(ctx) -> TurnOutcome` (tool loop `search_dossier`, validação de schema, 1 retentativa).
  - `context_builder.py` — monta mensagens; estimador de tokens `chars/4` (TD-6); corte dos resumos mais antigos.
  - `dossier_policy.py` — `full_context_or_retrieve(...)` (ENG-08).
  - `prompts/` — `orchestrator_system.v1.txt`, `participant_envelope.v1.txt` (PT-BR), carregados por `PromptRepository` com id `nome@vN`.
- **Worker** (porta de entrada `RunScheduler`, implementado em `infrastructure/worker`) — ver abaixo.

### orchestration/infrastructure

| Componente | Detalhe |
| --- | --- |
| `persistence/ai_crew_models.py` | Modelos espelho **somente** das tabelas do `ai_crew` que lemos/escrevemos (`squad*`, `expert*`, `method*`, `expert_method`, `dossier*`). Metadata separada, nunca no autogenerate. |
| `persistence/own_models.py` | Tabelas de lacuna (abaixo). Metadata própria → Alembic. |
| `persistence/workflow_projection.py` | Projeção D-2: `squad_version` + `squad_phase` + `squad_expert` + `expert_method` + extensões → `Workflow`. Escopo D-4 via SQL (`tenant_id IS NULL OR tenant_id = :t`, tenant vence, `archived_at IS NULL`). |
| `persistence/catalog_writer.py` | Escrita D-3 com as regras da v3 (rascunho único, publicada imutável, ponteiro). |
| `persistence/repositories.py` | Repos de run/step/artifact/human; `SqlAlchemyRunRepository.save(run, owner)` = `UPDATE … WHERE id=:id AND version=:v AND lease_owner IS NOT DISTINCT FROM :owner` → 0 linhas ⇒ `ConcurrentModificationError`/`LeaseLostError`. |
| `persistence/lease.py` | `PostgresRunLeaseManager`: `claim(n)`, `renew`, `release`, `recover_expired()`; `now()` do banco. |
| `cache/` | `RedisWorkNotifier` (stream `{orchestration}:work`), `RedisRunEventPublisher/Reader` (`run:{<id>}:events`), `RedisCatalogCache` (decorator do `CatalogRepository`/`WorkflowRepository`), `RedisLlmRateLimiter` (ZSET com expiração por permissão), `RedisIdempotencyStore`. Todos com breaker → no-op degradado. |
| `llm/azure_openai.py` | `AzureOpenAiLlmGateway` (Responses API, `text.format` json_schema strict, tools strict, retry 429 com `retry-after`, timeout, `Usage` com `cached_tokens`). `llm/fake.py` roteirizado (também usado por `LLM_PROVIDER=fake`). `llm/pricing.py` lê `MODEL_PRICING`. |
| `worker/background_worker.py` | Loop: espera notificação **ou** `WORKER_POLL_INTERVAL_SECONDS` → `claim(free_slots)` → `asyncio.Task(engine.execute)`; heartbeat por run; recuperação periódica; shutdown gracioso. |
| `schema/jsonschema_validator.py` | `JsonSchemaValidator` (Draft 2020-12). |

### dossiers

- **domain**: `Dossier(id: int, key, name, description, tenant_id, ingestion_status)`, `Document`, `Chunk`, `chunking.split_markdown(text, target_tokens=800, overlap=100) -> list[ChunkDraft]` (puro, por cabeçalho, `section_path`).
- **application**: portas `DossierRepository`, `DocumentRepository`, `ChunkRepository` (busca vetorial e textual **exigem** `dossier_ids` não vazio na assinatura), `EmbeddingGateway`, `Reranker`, `IngestionScheduler`; casos de uso `CreateDossier`, `AddDocument`, `GetDossier`, `SearchDossiers`, `IngestDocument`; `HybridSearch` (RRF k=60, rerank, fallback); `DossierRetrieverFacade` (implementa a porta do `orchestration` — a fachada fica no `dossiers.application` e o `bootstrap` a injeta).
- **infrastructure**: repos SQLAlchemy (SQL com `dossier_id = ANY(:ids)` sempre; `SET LOCAL hnsw.iterative_scan = relaxed_order` dentro da transação da busca — `SET LOCAL` é compatível com RDS Proxy), `CohereEmbeddingGateway`/`CohereReranker` (`cohere.AsyncClientV2`), fakes por hash, `InProcessIngestionScheduler` (tarefa asyncio + reprocessamento de `PENDING` no boot).

---

## Data Models — tabelas de lacuna (todas em `ai_crew`, prefixo `orch_`)

Prefixo `orch_` para não colidir com nada do `ai_crew` atual e deixar óbvio o dono. Lista única em `infrastructure/persistence/own_tables.py` (usada por `include_object`).

| Tabela | Colunas-chave | Constraints |
| --- | --- | --- |
| `orch_run` | `id uuid pk default uuidv7()`, `squad_id bigint fk squad`, `squad_version_id bigint fk squad_version`, `workflow_key text`, `workflow_version int`, `tenant_id text`, `status text`, `current_step_index int`, `dossier_ids bigint[]`, `input jsonb`, `limits jsonb`, `usage jsonb`, `version int`, `lease_owner text`, `lease_expires_at timestamptz`, `error jsonb`, `created_by text`, `client_request_id text`, timestamps, `finished_at` | `CHECK status IN (...)`; `UNIQUE(client_request_id)`; `ix(status, lease_expires_at)`; `ix(tenant_id, created_at)` |
| `orch_run_step` | `id uuid`, `run_id fk`, `sequence int`, `kind`, `workflow_step_key`, `status`, `idempotency_key`, `decision jsonb`, `participant_key`, `participant_version int`, `method_key`, `result_summary text`, `citations jsonb`, `artifact_id uuid`, `usage jsonb`, `attempts int`, `error jsonb`, `prompt_version text`, `started_at`, `finished_at` | `UNIQUE(run_id, sequence)`; `UNIQUE(idempotency_key)` |
| `orch_artifact` | `id`, `run_id`, `step_id`, `content_type`, `content jsonb`, `size_bytes`, `created_at` | `ix(run_id)` |
| `orch_human_request` | `id`, `run_id`, `step_id`, `question`, `answer`, `status`, `answered_by`, `created_at`, `answered_at` | `ix(run_id, status)` |
| `orch_expert_settings` | `expert_version_id bigint pk fk`, `system_prompt text null`, `max_tool_calls int null` | C-3 |
| `orch_method_settings` | `method_version_id bigint pk fk`, `output_schema jsonb null`, `instructions text null` | C-4 |
| `orch_phase_settings` | `(squad_version_id, phase_id) pk fk squad_phase`, `completion_criteria text null`, `max_delegations int null` | C-5 |
| `orch_dossier_ingestion` | `dossier_id bigint pk fk`, `status text`, `total_bytes bigint`, `updated_at` | C-6 |
| `orch_document` | `id uuid`, `dossier_id bigint fk`, `title`, `content_type`, `checksum`, `size_bytes`, `content text`, `status`, `created_at` | `UNIQUE(dossier_id, checksum)` |
| `orch_chunk` | `id uuid`, `dossier_id bigint`, `document_id uuid fk`, `ordinal`, `section_path text[]`, `content`, `token_count int`, `tsv tsvector GENERATED ALWAYS AS (to_tsvector('portuguese', content)) STORED`, `embedding vector(N)`, `embedding_model text`, `metadata jsonb` | HNSW `vector_cosine_ops`; GIN `tsv`; B-tree `dossier_id` |

`N` = `EMBEDDING_DIMENSIONS` lido **na geração** da migração e escrito literal nela (trocar exige migração nova). FKs de settings para versões publicadas: `ON DELETE CASCADE` não se aplica (versões publicadas não são apagadas); usar `RESTRICT`.

> Settings são por **versão** (não por identidade), porque `output_schema`/`system_prompt` mudam junto com a versão — mesma razão de o `ai_crew` pôr conteúdo na `*_version`. O `CatalogWriter` grava a linha de settings junto com a versão nova.

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto |
| --- | --- | --- |
| Erro de domínio na rota | Handler RFC 9457 (404/409/413/422) | `application/problem+json` |
| Decisão inválida do LLM | 2 retentativas com o erro no prompt → passo+run `FAILED` (`invalid_decision`) | Evento `run.failed` |
| `result` fora do schema | 1 retentativa → passo `FAILED`, run segue ao orquestrador com erro no resumo | Orquestrador decide |
| 429 / timeout LLM | Backoff com jitter (3×), depois conta como tentativa; `MAX_STEP_ATTEMPTS` → `FAILED` | — |
| Conflito de versão / lease perdida | Motor sai sem gravar; log `lease_lost` | Outra instância retoma |
| Redis fora | Breaker abre; notifier/eventos/cache/semáforo viram no-op; SSE 503; readiness `degraded` | Polling |
| Rerank falha | Ordem RRF + log `rerank_failed` | Busca segue |
| Ingestão falha | `orch_document.status=FAILED`, `orch_dossier_ingestion.status=FAILED` | `GET /dossiers/{id}` mostra |
| Postgres fora | `/health/ready` 503; rotas 503 | — |

---

## Tech Decisions (não óbvias) — irão para `docs/decisions.md`

| ID | Decisão | Escolha | Motivo |
| --- | --- | --- | --- |
| TD-1 | Verificação do token | `TokenVerifier` com **dois adaptadores**: `JwksTokenVerifier` (`JWKS_URL`) e `PemTokenVerifier` (`JWT_PUBLIC_KEY`, RS256). Um dos dois obrigatório se `AUTH_ENABLED`. | O api-auth assina RS256 com chave estática e **não publica JWKS** (gateway usa `AUTH_JWT_PUBLIC_KEY`). A FONTE pede JWKS; o PEM é o que existe hoje. |
| TD-2 | Escopos | O token não tem `scope`; escopos derivados de `realm_access.roles` por tabela configurável `ROLE_SCOPES` (JSON). Default: `mjv-admin` → todos; demais roles → `runs:read runs:write`. Se o token trouxer `scope`, ele é usado. | Sem mudar o emissor. |
| TD-3 | Tenant (D-4) | `TenantResolver`: claim `tenant_id`; para `mjv-admin` honra `x-customer-id`; `mjv-member` só com `x-customer-id` **se** atribuído — **MVP: `mjv-member` usa só o claim** (sem ler `public.mjv_customer_assignments`, que é de outro serviço). Sem tenant → 401. | Mantém o v4 desacoplado de tabelas do api-app; a atribuição de `mjv-member` é evolução quando houver gateway. |
| TD-4 | Ids | Catálogo/dossiê `int` (C-1); entidades novas UUID v7 gerado na app (`uuid6`/`uuid_utils`) + `server_default uuidv7()`. | Schema vence. |
| TD-5 | Alembic | `version_table="alembic_version_v4"` em `ai_crew`. | Não colidir com o Alembic do app atual (que usa outro schema/tabela). |
| TD-6 | Estimativa de tokens | `ceil(len(text)/4)` | Mais simples; sem tokenizer pesado. |
| TD-7 | Responses API | `client.responses.create` com `text.format={type: json_schema, strict: true}`; fallback para Chat Completions via `AZURE_OPENAI_USE_RESPONSES=false` | FONTE §12; confirmar suporte na versão de API do recurso. |
| TD-8 | Ingestão em segundo plano | Tarefa asyncio no processo + varredura de `PENDING` no boot (sem fila) | Restrição "sem fila externa". |
| TD-9 | Dossiês do `ai_crew` | `scripts/ingest_ai_crew_dossiers.py` vira cada `dossier_slice_version.body` publicada num `orch_document` | DOS-06 sem tocar nas tabelas existentes. |
| TD-10 | Python/uv | Python 3.13 (pyenv já tem); **`uv` não está instalado** — Execute começa com `pipx install uv` ou `brew install uv` | Pré-requisito do ambiente. |
| TD-11 | Porta HTTP | `API_PORT=5804` (5802/5803 já usadas) | Evitar colisão local. |

## Testing & Gates

| Gate | Comando (em `apps/api-ai-squad-v4`) | Quando |
| --- | --- | --- |
| quick | `uv run ruff check . && uv run mypy --strict app && uv run lint-imports && uv run pytest tests/unit -q` | toda task |
| full | quick + `uv run pytest tests/integration tests/e2e -q` (Docker obrigatório) | tasks de persistência, Redis, worker, rotas |
| coverage | `uv run pytest tests/unit --cov=app --cov-fail-under=85` restrito a `domain`+`application` | fechamento |

Unit: domínio, validador, limites, context builder, política de dossiê, motor com fakes. Integration: testcontainers `pgvector/pgvector:pg18` + `redis:7` com `tests/fixtures/ai_crew_schema.sql` aplicado antes do `alembic upgrade`. E2E: `httpx.AsyncClient` sobre o app com containers e LLM fake.

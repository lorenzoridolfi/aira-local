# api-ai-squad-v4 — API do Orquestrador de Squad de Agentes

> Fonte detalhada: [`source-spec.md`](source-spec.md) (referida como **FONTE §N**). Decisões de discuss e conflitos com o schema: [`context.md`](context.md) (**D-n**, **C-n**). Em conflito, vale `context.md` > esta spec > FONTE.

## Problem Statement

O `apps/api-ai-squad` atual executa squads com um motor de fases acoplado ao corpus `crew.crew_*`, sem estado por passo, sem retomada após queda e sem uso do acervo versionado `ai_crew`, que hoje tem CRUD (v3) mas nenhum consumidor em runtime. Precisamos de um serviço novo, hexagonal, que execute **runs** de squads do `ai_crew` com um orquestrador LLM, checkpoint por passo, leases no Postgres e RAG sobre dossiês.

## Goals

- [ ] Um run iniciado por `POST /api/v1/runs` de um squad publicado do `ai_crew` termina `COMPLETED` com LLM falso, e é retomado sem reexecutar passos após a queda de um worker.
- [ ] Nenhum objeto pré-existente do `ai_crew` é alterado por migração: `alembic upgrade head` e `downgrade base` mexem só nas tabelas do projeto.
- [ ] `ruff`, `mypy --strict`, import-linter e a suíte (unit + integration + e2e) passam; cobertura ≥ 85% em `domain` e `application`.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Alterar ou desligar o `apps/api-ai-squad` atual, o gateway ou o front | D-1: app lado a lado; a troca é outra feature |
| LangGraph/LangChain, fan-out paralelo, memória entre runs, RAG agêntico | FONTE §15 |
| PDF/DOCX/OCR, artefatos em S3, IAM auth no RDS | FONTE §15 |
| Multi-tenancy de infraestrutura | FONTE §15; só o isolamento de leitura da D-4 entra |
| IaC (CDK), pipeline/buildspec e deploy no ECS | FONTE §15; o app sai pronto para container, mas sem pipeline |
| Aplicar migração no RDS de dev | DDL no RDS compartilhado é do usuário (precedente da v3) |
| Chamar Azure OpenAI/Cohere reais nos testes | FONTE §14; só `@pytest.mark.external`, desligado |

---

## User Stories

### P1: Esqueleto, configuração e arquitetura ⭐ MVP

**User Story**: Como dev da plataforma, quero um app `apps/api-ai-squad-v4` em monólito modular hexagonal para que novos módulos entrem sem tocar nos existentes.

**Acceptance Criteria**:

1. WHEN o projeto é inspecionado THEN SHALL seguir a árvore da FONTE §4 em `apps/api-ai-squad-v4/`, com Python 3.13, `uv` (`pyproject.toml` + `uv.lock`) e as libs da FONTE §3 fixadas. (**ARCH-01**)
2. WHEN o import-linter roda THEN SHALL falhar se `domain`/`application` importarem FastAPI, SQLAlchemy, Redis, `openai`, `cohere` ou `pydantic`, ou se um módulo importar a infraestrutura de outro. (**ARCH-02**)
3. WHEN a aplicação sobe THEN `Settings` (pydantic-settings) SHALL validar todas as variáveis da FONTE §13; `DATABASE_URL` é o nome da conexão (regra do repo) com `DB_SECRET_ARN` como alternativa; segredos ARN são resolvidos no boot. (**ARCH-03**)
4. WHEN `AUTH_ENABLED=false` com `ENV≠local` THEN a aplicação SHALL recusar-se a iniciar. (**ARCH-04**)
5. WHEN `APP_MODE` é `api`, `worker` ou `all` THEN SHALL subir só rotas, só worker+recuperação, ou ambos (padrão `all`); `python -m app.worker` sobe o modo worker. (**ARCH-05**)
6. WHEN o projeto é entregue THEN SHALL conter `Dockerfile` multi-stage não-root, `docker-compose.yml` (pgvector pg18 + Redis + API, carregando o DDL do `ai_crew` antes das migrações), `Makefile` (`lint typecheck test migrate run seed`), `.env.example` completo, `README.md` e `docs/decisions.md`. (**ARCH-06**)

**Independent Test**: `make lint typecheck` verde; `docker compose up` sobe `/health/live` 200.

---

### P1: Mapeamento do `ai_crew` e persistência ⭐ MVP

**User Story**: Como dev, quero que a API se adapte ao `ai_crew` existente sem alterá-lo, para conviver com a v3 e o ingestor.

**Acceptance Criteria**:

1. WHEN o mapeamento é entregue THEN `docs/schema-mapping.md` SHALL listar, por conceito, tabela/colunas do `ai_crew`, diferenças e tratamento no mapper (conforme C-1..C-6), e o DDL de cada lacuna. (**PERS-01**)
2. WHEN o DDL real é necessário THEN `tests/fixtures/ai_crew_schema.sql` SHALL ser gerado por `pg_dump --schema-only --schema=ai_crew` (ou introspecção) do banco apontado por `DATABASE_URL`, nunca escrito à mão. (**PERS-02**)
3. WHEN os modelos ORM do `ai_crew` são definidos THEN SHALL espelhar nomes, tipos e constraints reais, com `schema="ai_crew"`, e nunca participar do `autogenerate` (`include_object` com lista única de tabelas próprias). (**PERS-03**)
4. WHEN `alembic upgrade head` roda sobre banco com `ai_crew` populado THEN SHALL criar só `CREATE EXTENSION IF NOT EXISTS vector` e as tabelas de lacuna (runs/controle, passos, artefatos, pendências humanas, extensões de catálogo, ingestão/documentos/chunks), com `version_table_schema="ai_crew"` e tabela de versão **própria** (não a `alembic_version` do app atual). (**PERS-04**)
5. WHEN `alembic downgrade base` roda THEN SHALL remover apenas o que o projeto criou; um diff do `pg_dump` dos objetos pré-existentes antes/depois SHALL ser vazio. (**PERS-05**)
6. WHEN o run é gravado com `version` desatualizada ou `lease_owner` diferente THEN o repositório SHALL lançar `ConcurrentModificationError` / `LeaseLostError` sem gravar. (**PERS-06**)
7. WHEN a aplicação inicializa THEN SHALL **não** rodar migrações. (**PERS-07**)

**Independent Test**: teste de integração com testcontainers `pgvector/pgvector:pg18` + fixture do `ai_crew`: upgrade → downgrade → diff vazio.

---

### P1: Domínio e casos de uso de run ⭐ MVP

**User Story**: Como cliente da API, quero iniciar, consultar e cancelar runs de um squad publicado.

**Acceptance Criteria**:

1. WHEN `POST /api/v1/runs` recebe `workflow_key` (slug do squad), `dossier_ids`, `input`, `limits?` THEN SHALL validar squad publicado e visível ao tenant (D-4) e dossiês visíveis, criar run `QUEUED` com `created_by` e `tenant_id` do token, notificar o worker e responder **202** com `run_id`, `status` e link, em < 300 ms. (**RUN-01**)
2. WHEN o mesmo `Idempotency-Key` é reenviado THEN SHALL devolver o mesmo `run_id` (Redis com TTL 24 h; sem Redis, `client_request_id` único no Postgres). (**RUN-02**)
3. WHEN `GET /runs`, `/runs/{id}`, `/runs/{id}/steps`, `/runs/{id}/artifacts/{aid}`, `/runs/{id}/human-requests` são chamados THEN SHALL responder conforme FONTE §10, paginação por cursor opaco (`limit` ≤ 100), filtrando pelo tenant do token. (**RUN-03**)
4. WHEN `POST /runs/{id}/cancel` é chamado em `QUEUED|RUNNING|WAITING_HUMAN` THEN SHALL marcar `CANCELLED` (202) e o motor SHALL parar antes do próximo passo; em run terminal → 409. (**RUN-04**)
5. WHEN uma transição de estado inválida é tentada THEN a entidade `Run` SHALL lançar erro de domínio; `current_step_index` nunca diminui; terminais são imutáveis (FONTE §5). (**RUN-05**)
6. WHEN um run de outro tenant é consultado THEN SHALL responder 404. (**RUN-06**)

**Independent Test**: unitários do `Run` + e2e `POST /runs` → 202 → `GET /runs/{id}`.

---

### P1: Motor de execução ⭐ MVP

**User Story**: Como operador, quero que o motor alterne orquestrador e participantes passo a passo, com checkpoint e limites, para que runs sejam auditáveis e seguros.

**Acceptance Criteria**:

1. WHEN `RunEngine.execute` roda THEN SHALL seguir o loop da FONTE §6: lease → carregar → por passo: limites, próximo turno pelo histórico, idempotência por `"{run_id}:{sequence}"`, `RunStep RUNNING` commitado, turno **fora de transação**, resultado + run + usage + evento numa transação, renovar lease. (**ENG-01**)
2. WHEN o turno do orquestrador roda THEN o `ContextBuilder` SHALL montar o contexto na ordem da FONTE §6 (só métodos permitidos na etapa, dossiês por id+nome, resumos até `ORCHESTRATOR_HISTORY_MAX_CHARS`, delegações restantes), cortando primeiro os resumos mais antigos. (**ENG-02**)
3. WHEN o orquestrador decide `DELEGATE` com par participante+método fora de `allowed_methods` da etapa (derivado conforme D-2) ou dossiê fora do run THEN `DecisionValidator` SHALL rejeitar, o motor SHALL refazer a chamada com o erro até 2 vezes e, persistindo, marcar passo e run `FAILED` — **nunca** executando a tarefa. (**ENG-03**)
4. WHEN a mesma delegação (hash de participante+método+instruções) excede `max_repeated_delegations` THEN o run SHALL ir a `FAILED` com motivo `loop_detected`. (**ENG-04**)
5. WHEN as delegações da etapa se esgotam THEN só `ADVANCE_STEP`, `REQUEST_HUMAN` e `FINISH` SHALL ser válidas. (**ENG-05**)
6. WHEN `ADVANCE_STEP` passa da última etapa ou `FINISH` é decidido THEN o run SHALL ir a `COMPLETED`. (**ENG-06**)
7. WHEN o turno do participante roda THEN SHALL usar só `system_prompt`, instruções do método, instruções da decisão e trechos delimitados `<trecho id>`; oferecer `search_dossier(query)` limitado a `max_tool_calls` e aos mesmos dossiês; exigir `result`/`summary`(≤800)/`citations`; validar `result` contra `output_schema` (1 retentativa); gravar `Artifact` e no passo só resumo, citações e `artifact_id`. (**ENG-07**)
8. WHEN o total de tokens dos dossiês da tarefa < `DOSSIER_FULL_CONTEXT_MAX_TOKENS` THEN o participante SHALL receber o dossiê inteiro. (**ENG-08**)
9. WHEN algum limite (`max_steps`, `max_total_tokens`, `max_cost_usd`, `MAX_STEP_ATTEMPTS`) é atingido THEN o run SHALL ir a `FAILED` com o motivo. (**ENG-09**)
10. WHEN um prompt é usado THEN o template (arquivo versionado em `engine/prompts/`, PT-BR) SHALL ter id de versão gravado no `RunStep`. (**ENG-10**)

**Independent Test**: motor completo com fakes em memória (`tests/fakes`), roteiros de LLM por teste.

---

### P1: Worker, leases, recuperação e encerramento ⭐ MVP

**User Story**: Como operador, quero que cada run rode em no máximo uma instância e seja retomado após quedas, sem fila externa.

**Acceptance Criteria**:

1. WHEN o worker reivindica runs THEN SHALL usar `UPDATE … FOR UPDATE SKIP LOCKED` gravando `RUNNING`, `lease_owner` (hostname+PID+UUID) e `lease_expires_at`, até `WORKER_MAX_CONCURRENT_RUNS`. (**WRK-01**)
2. WHEN duas instâncias concorrem por muitos runs THEN nenhum run SHALL ser executado por ambas. (**WRK-02**)
3. WHEN um run executa THEN o heartbeat SHALL renovar a lease a cada `LEASE_TTL/3`, inclusive durante chamada de LLM; toda escrita inclui `WHERE lease_owner = :me` (fencing). (**WRK-03**)
4. WHEN a lease expira THEN a recuperação (a cada `RECOVERY_INTERVAL_SECONDS` e no boot) SHALL devolver o run a `QUEUED`, e outra instância SHALL concluí-lo sem reexecutar passos `SUCCEEDED`. (**WRK-04**)
5. WHEN SIGTERM chega THEN SHALL parar de reivindicar, aguardar até `SHUTDOWN_GRACE_SECONDS`, devolver os não terminados a `QUEUED` e notificar. (**WRK-05**)

**Independent Test**: integração com dois workers sobre o mesmo Postgres de testcontainers.

---

### P1: Intervenção humana ⭐ MVP

**User Story**: Como usuário, quero responder a uma pendência do orquestrador e ver o run continuar.

**Acceptance Criteria**:

1. WHEN o orquestrador decide `REQUEST_HUMAN` THEN SHALL criar `HumanRequest`, pôr o run em `WAITING_HUMAN`, liberar a lease e publicar `human.requested`. (**HUM-01**)
2. WHEN `POST /runs/{id}/human-requests/{rid}/answer` é chamado THEN SHALL registrar resposta e `answered_by`, devolver o run a `QUEUED` (202) e notificar; a resposta entra no próximo contexto do orquestrador. (**HUM-02**)
3. WHEN a pendência já foi respondida ou o run não está `WAITING_HUMAN` THEN SHALL responder 409. (**HUM-03**)

**Independent Test**: e2e `REQUEST_HUMAN` → `WAITING_HUMAN` → answer → `COMPLETED`.

---

### P1: Dossiês e RAG ⭐ MVP

**User Story**: Como participante da squad, quero recuperar trechos relevantes só dos dossiês do run, com citações.

**Acceptance Criteria**:

1. WHEN `POST /api/v1/dossiers` é chamado THEN SHALL criar identidade em `ai_crew.dossier` (+ versão, conforme invariantes da v3) com `tenant_id` do token e status de ingestão `READY` sem documentos (201). (**DOS-01**)
2. WHEN `POST /dossiers/{id}/documents` recebe texto/Markdown THEN SHALL responder 202, ingerir em segundo plano (chunking por cabeçalhos ~800 tokens/~100 de sobreposição, `section_path`, embeddings Cohere `search_document` em lotes) e deduplicar por `(dossier_id, checksum)`. (**DOS-02**)
3. WHEN o total do dossiê excederia `DOSSIER_MAX_BYTES` (5 MB) THEN SHALL responder 413. (**DOS-03**)
4. WHEN uma busca é feita THEN SHALL ser híbrida (top 30 cosseno + top 30 `tsvector portuguese`, RRF até 40, rerank Cohere `top_k`; falha do rerank → ordem RRF + log), com filtro de `dossier_id` **obrigatório no SQL**, `hnsw.iterative_scan` ligado e recusa de chunks de outro `embedding_model`. (**DOS-04**)
5. WHEN uma busca filtra o dossiê A THEN SHALL **nunca** retornar trecho de B. (**DOS-05**)
6. WHEN um dossiê existente do `ai_crew` (com `dossier_slice_version.body`) é usado THEN SHALL ser possível ingeri-lo por script (`scripts/ingest_ai_crew_dossiers.py`) sem alterar as tabelas existentes. (**DOS-06**)
7. WHEN `GET /dossiers/{id}` e `POST /dossiers/{id}/search` são chamados THEN SHALL devolver dados+status e a busca de depuração com a mesma lógica do RAG. (**DOS-07**)

**Independent Test**: integração com pgvector real + `FakeEmbeddingGateway` (vetor por hash) + `FakeReranker`.

---

### P1: LLM e provedores ⭐ MVP

**User Story**: Como operador, quero o motor sobre Azure OpenAI e Cohere atrás de portas, com fakes para rodar sem custo.

**Acceptance Criteria**:

1. WHEN `LLM_PROVIDER=azure_openai` THEN `AzureOpenAiLlmGateway` SHALL usar `AsyncAzureOpenAI` (Responses API; se indisponível, Chat Completions registrado em `decisions.md`), Structured Outputs `strict`, function calling `strict`, deployment do orquestrador e por participante vindos da config, nada fixo no código. (**LLM-01**)
2. WHEN o provedor responde 429 THEN SHALL retentar 3 vezes com backoff+jitter respeitando `retry-after`; timeout 120 s conta como falha. (**LLM-02**)
3. WHEN qualquer chamada termina THEN `Usage` SHALL registrar deployment, tokens de entrada/saída/cache, latência e custo (`MODEL_PRICING`). (**LLM-03**)
4. WHEN várias instâncias chamam o LLM THEN `RedisLlmRateLimiter` SHALL limitar a `LLM_MAX_CONCURRENCY` global; sem Redis, só o limite local. (**LLM-04**)
5. WHEN `LLM_PROVIDER=fake` / `SEARCH_PROVIDER=fake` THEN SHALL usar `FakeLlmGateway` roteirizado, `FakeEmbeddingGateway` e `FakeReranker`. (**LLM-05**)
6. WHEN `LOG_LLM_PAYLOADS=false` (padrão) THEN nenhum prompt, trecho ou resposta SHALL ir para log. (**LLM-06**)

---

### P2: Catálogo administrativo (D-3)

**User Story**: Como admin, quero criar e publicar versões de participantes e squads pela API, preservando os invariantes da v3.

**Acceptance Criteria**:

1. WHEN `POST /catalog/participants` é chamado THEN SHALL criar nova versão de `expert_version` (+ `expert_method` e extensão de participante/método), respeitando rascunho único e imutabilidade da publicada (201). (**CAT-01**)
2. WHEN `POST /catalog/workflows` é chamado THEN SHALL criar nova versão de `squad_version` com `squad_phase`/`squad_role`/`squad_expert` e validar que todo par participante+método existe e é visível ao tenant; senão 422. (**CAT-02**)
3. WHEN `POST /catalog/workflows/{key}/versions/{version}/activate` é chamado THEN SHALL publicar a versão (se rascunho) e mover `squad.published_version_id`, invalidando o cache Redis (200). (**CAT-03**)
4. WHEN `GET /catalog/participants` e `GET /catalog/workflows/{key}` são chamados THEN SHALL listar ativos (não arquivados) visíveis ao tenant, e a versão ativa + histórico. (**CAT-04**)
5. WHEN o catálogo é lido pelo motor THEN SHALL vir do cache Redis (TTL 10 min) com fallback ao Postgres. (**CAT-05**)

---

### P2: Eventos SSE, saúde, auth, erros e observabilidade

**Acceptance Criteria**:

1. WHEN o motor avança THEN SHALL publicar no stream `run:{run_id}:events` (MAXLEN ~1000, TTL 24 h após fim) os eventos da FONTE §13 com `id`, `type`, `run_id`, `timestamp`, `data`. (**OBS-01**)
2. WHEN `GET /runs/{id}/events` é chamado THEN SHALL entregar SSE em ordem e retomar de `Last-Event-ID`; sem Redis → 503. (**OBS-02**)
3. WHEN `/health/ready` é chamado THEN SHALL falhar só sem Postgres e informar Redis `ok|degraded`. (**OBS-03**)
4. WHEN o Redis está indisponível THEN um run SHALL concluir via polling (`WORKER_POLL_INTERVAL_SECONDS`) e o adaptador SHALL entrar em circuit breaker com timeouts de 1 s; cliente `RedisCluster` com TLS quando `REDIS_CLUSTER_MODE=true`, cliente simples no local; chaves com prefixo `{APP_NAME}:{ENV}:` e hash tags por run. (**OBS-04**)
5. WHEN uma rota é chamada THEN SHALL exigir JWT Bearer validado pela porta `TokenVerifier` (JWKS da config) com escopos `runs:read`, `runs:write`, `catalog:admin`; o tenant vem do token. (**OBS-05**)
6. WHEN um erro de domínio escapa THEN o handler central SHALL responder RFC 9457 (`application/problem+json`): 404, 409, 422, 409 (versão). (**OBS-06**)
7. WHEN o motor loga THEN SHALL usar structlog JSON com `run_id`, `step_sequence`, `step_kind` e, quando houver, `participant_key`/`method_key`; spans OpenTelemetry para HTTP, SQLAlchemy, Redis e cada chamada de LLM (convenções GenAI). (**OBS-07**)
8. WHEN `/docs` é aberto THEN o OpenAPI SHALL descrever todas as rotas com exemplos. (**OBS-08**)

---

### P3: Seed local

1. WHEN `make seed` roda com `ENV=local` THEN `scripts/seed_catalog.py` SHALL inserir no `ai_crew` um squad de exemplo publicado com 2 etapas e 2 participantes (e recusar outro `ENV`). (**SEED-01**)

---

## Edge Cases

- WHEN o squad tem versão publicada mas o expert de uma etapa está arquivado THEN o par SHALL ficar fora de `allowed_methods`. Etapa sem nenhum par é válida (etapa só do orquestrador: só ADVANCE/REQUEST_HUMAN/FINISH); o `StartRun` SHALL responder 422 apenas se **nenhuma** etapa do workflow tiver par (MAP-1, `docs/schema-mapping.md`).
- WHEN `squad_phase.participants` referencia `role_id` sem `squad_expert` THEN o mapper SHALL ignorar o papel e registrar warning (não quebrar o run).
- WHEN `expert_version.model` traz um alias (ex.: `haiku`) THEN SHALL ser traduzido por `MODEL_ALIASES` (alias → deployment) com fallback para `AZURE_OPENAI_PARTICIPANT_DEPLOYMENT` (MAP-3).
- WHEN o `output_schema` de um método não está cadastrado na extensão THEN SHALL usar o schema genérico default (C-4).
- WHEN a renovação da lease falha THEN o motor SHALL sair sem gravar mais nada.
- WHEN o mesmo slug existe no acervo MJV e no tenant THEN o do tenant SHALL vencer (D-4).
- WHEN o `input` do run, o corpo ou o documento excedem os limites configurados THEN SHALL responder 413/422.

---

## Requirement Traceability

| Categoria | IDs | Story | Status |
| --- | --- | --- | --- |
| ARCH | 01–06 | P1 Esqueleto | Verified |
| PERS | 01–07 | P1 Persistência | Verified |
| RUN | 01–06 | P1 Runs | Verified |
| ENG | 01–10 | P1 Motor | Verified |
| WRK | 01–05 | P1 Worker | Verified |
| HUM | 01–03 | P1 Humano | Verified |
| DOS | 01–07 | P1 Dossiês/RAG | Verified |
| LLM | 01–06 | P1 LLM | Verified |
| CAT | 01–05 | P2 Catálogo | Verified |
| OBS | 01–08 | P2 SSE/saúde/auth/obs | Verified |
| SEED | 01 | P3 Seed | Verified |

**Coverage:** 64 requisitos, todos mapeados a T1–T37 e verificados (ver checklist dos 14 critérios em `apps/api-ai-squad-v4/README.md` e `docs/decisions.md`).

## Success Criteria

Os 14 critérios de aceite da FONTE §14, ajustados por D-1..D-4 (o seed carrega um **squad** de 2 etapas e 2 participantes; o fluxo roda sobre `apps/api-ai-squad-v4`).

# Tasks — `api-personas-quali`

> Design em [design.md](./design.md). `[P]` = paralelizável (sub-agente por task). Cada task tem **Done when** verificável + **Gate** (o que deve passar antes de commitar). Commits atômicos por task.
> **P1 detalhado abaixo.** P2/P3 são épicos — expandir em tarefas atômicas ao concluir a fase anterior (evita planejamento especulativo).

---

## Fase CORE — esqueleto hexagonal (base de tudo)

### T01 — Scaffold do projeto + pyproject + README
- **What**: Criar `apps/api-personas-quali/` com layout `src/personas_quali/{domain,ports,application,adapters}`, `tests/{unit,integration,e2e}`, `pyproject.toml` (deps async: fastapi[standard], sqlalchemy[asyncio], asyncpg, openai, redis, boto3, pydantic[email], pydantic-settings, fpdf2, pypdf, python-docx, openpyxl, pyjwt; dev: pytest, pytest-asyncio, httpx, alembic), `README.md`, `.env.example`, `.gitignore`.
- **Where**: `apps/api-personas-quali/`
- **Depends on**: —
- **Reuses**: `apps/myapp/pyproject.toml` (template), `.env.example` do original.
- **Done when**: `pip install -e ".[dev]"` resolve; `python -c "import personas_quali"` ok.
- **Gate**: instalação limpa em venv Python 3.13.

### T02 — `config.py` (pydantic-settings + AWS Secret loader) [P depois de T01]
- **What**: Portar `config.py` do original para `pydantic-settings`: bootstrap do ambiente + `_load_aws_secret` + validação Postgres; expor `get_settings()` (lru_cache). Nomes de env idênticos.
- **Where**: `src/personas_quali/config.py`
- **Depends on**: T01
- **Reuses**: `api-personas-sinteticas-quali/config.py`, `myapp/config.py`.
- **Done when**: com `.env` de dev, `get_settings()` resolve `DATABASE_URL`/`OPENAI_*`/`REDIS_*`/`SSE_*`; prefixo não-Postgres → erro.
- **Tests**: unit portando `tests/test_config.py` (branches env vs secret, defaults, sanitização).
- **Gate**: `pytest tests/unit/test_config.py` verde.

### T03 — `adapters/persistence/database.py` (async engine schema personas) [P depois de T02]
- **What**: `create_async_engine` com URL `postgresql+asyncpg`, pool/keepalives/timeouts equivalentes ao `_build_engine`; `async_sessionmaker(expire_on_commit=False)`. Helper de conversão de URL sync↔async.
- **Where**: `src/personas_quali/adapters/persistence/database.py`
- **Depends on**: T02
- **Reuses**: `myapp/adapters/persistence/database.py`, `database.py` do original.
- **Done when**: engine conecta num Postgres de teste; `SELECT 1` async ok.
- **Tests**: integration `test_database` (args de create_async_engine mockado; keepalives/pool_recycle).
- **Gate**: conexão async validada.

### T04 — `adapters/persistence/models.py` (ORM espelha `personas`)
- **What**: Portar TODOS os models do original (`GrupoPersona, Setting, Persona, Entrevista, RespostaEntrevista, SinteseEntrevista, SintesePergunta, SinteseGeralEntrevista, PreviewPersona, EntrevistaPersonaStatus`) para SQLAlchemy 2.0 async-compatível, `__table_args__={"schema":"personas"}`, mesmos nomes/índices/`DEV_TENANT_ID`/ARRAY[Text]. **DDL idêntica** (drop-in).
- **Where**: `src/personas_quali/adapters/persistence/models.py`
- **Depends on**: T03
- **Reuses**: `models.py` do original (cópia fiel de nomes).
- **Done when**: `Base.metadata` cria as tabelas num PG limpo idênticas às do original.
- **Tests**: integration comparando `metadata` com o schema gerado pelo Alembic head (drift check).
- **Gate**: nenhum drift de coluna/índice vs Alembic head.

### T05 — Migrations Alembic drop-in
- **What**: Copiar `alembic.ini`, `alembic/env.py` e `alembic/versions/*` do original **sem alterar revisions**; `env.py` usa engine **sync** (URL sem `+asyncpg`), `version_table_schema="personas"`. Documentar no README.
- **Where**: `apps/api-personas-quali/{alembic.ini,migrations/}`
- **Depends on**: T04
- **Reuses**: `alembic/` do original.
- **Done when**: `alembic upgrade head` num PG limpo produz o schema `personas`; `alembic current` == `j0e1f2a3b4c5`.
- **Gate**: upgrade+downgrade smoke ok.

### T06 — Domínio: entidades base + erros + `__init__`
- **What**: `domain/entities.py` (`Persona`, `GrupoPersona`, `PreviewPersona` para P1; demais em P2/P3), `domain/persona_dados.py` (estrutura de `dados` + normalização OCEAN + montagem do contrato de detalhe — porta `_normalize_ocean`/`_perfil_from_dados`/`_resumo_fields`), `domain/errors.py` (hierarquia da §2 do design). Zero import de framework.
- **Where**: `src/personas_quali/domain/`
- **Depends on**: T01
- **Reuses**: `models.py`/`schemas_personas.py`/`db.py` do original (lógica de normalização).
- **Done when**: `grep -rE "fastapi|sqlalchemy|openai" src/personas_quali/domain` retorna vazio; entidades instanciáveis.
- **Tests**: unit `test_entities`/`test_persona_dados` (OCEAN 0..1 de int v3 e float legado; contrato detalhe com fallbacks; badges).
- **Gate**: `pytest tests/unit/test_entities.py` verde + grep de pureza vazio.

### T07 — Ports: repositories + unit_of_work + llm
- **What**: `ports/repositories.py` (Protocols `PersonaRepository, GrupoRepository, PreviewRepository, UserDirectory` — assinaturas async da §3), `ports/unit_of_work.py`, `ports/llm.py` (`LLMClient`). Só Protocols + tipos de domínio.
- **Where**: `src/personas_quali/ports/`
- **Depends on**: T06
- **Reuses**: `myapp/ports/*`, superfícies de `db.py`/`auth_dependency.py`.
- **Done when**: import ok; grep de pureza vazio; mypy/pyright aceita os Protocols.
- **Gate**: type-check dos ports passa.

### T08 — `error_handlers.py` + `main.py` + `dependencies.py` (esqueleto) + health
- **What**: `adapters/http/error_handlers.py` (DomainError→status), `main.py` (`create_app`+lifespan+GZip, monta `health` sob raiz e `/personas`), `dependencies.py` (composition root com UoW factory), `routes/health.py` (liveness/readiness/db idênticos ao original).
- **Where**: `src/personas_quali/{main.py,dependencies.py,adapters/http/*}`
- **Depends on**: T03, T07
- **Reuses**: `myapp/main.py`/`error_handlers.py`, `routes/health.py` do original.
- **Done when**: `uvicorn personas_quali.main:app` sobe; `GET /health`→200, `/health/ready`→200/503.
- **Tests**: e2e `test_health` (portado).
- **Gate**: `pytest tests/e2e/test_health.py` + app sobe.

### T09 — Auth gateway-trust (`adapters/http/auth.py`) + `UserDirectory` adapter
- **What**: Portar `auth_dependency.py`: `get_current_user`, `get_current_user_id` (cache TTL email→user_id), `get_resolved_tenant_id`, `verify_internal_token`; a resolução cross-schema vai para `adapters/persistence/user_directory.py` (implementa port `UserDirectory` via raw SQL async).
- **Where**: `src/personas_quali/adapters/http/auth.py`, `adapters/persistence/user_directory.py`
- **Depends on**: T08
- **Reuses**: `auth_dependency.py` + funções `get_public_user_id_by_email`/`get_tenant_for_user`/`mjv_assigned`/`get_default_customer_for_mjv` do `db.py`.
- **Done when**: 401 sem `x-user-sub`; resolução por email com cache; 503 em OperationalError; tenant MJV/admin/member como hoje.
- **Tests**: unit/integration `test_auth`, `test_auth_dependency`, `test_tenant_resolver` (portados; PG p/ user_directory).
- **Gate**: os 3 arquivos de teste verdes.

---

## Fase P1 — personas + grupos + geração LLM (fatia vertical MVP)

### T10 — Port LLM: adapters OpenAI/Azure async + fábrica
- **What**: `adapters/llm/openai_client.py` (`AsyncOpenAI`) e `azure_client.py` (`AsyncAzureOpenAI`) implementando `LLMClient` (chat/structured async, roteamento reasoning/Responses API, `_strict_response_format`, retries). Fábrica `get_llm_client()` (ex-`get_llm_provider`) com validação 422. **Confirmar antes**: API async de `beta.chat.completions.parse`/`responses.parse` (Context7/docs OpenAI).
- **Where**: `src/personas_quali/adapters/llm/`
- **Depends on**: T07
- **Reuses**: `infra/llm_client.py` + `_llm_structured`/`_strict_response_format`/`is_reasoning_model` de `camada_psicografica.py`.
- **Done when**: `get_llm_client` devolve cliente OpenAI/Azure; `structured()` valida um Pydantic; 422 sem credenciais.
- **Tests**: unit `test_llm_client_provider` + `test_camada_structured_output` (roteamento por modelo/SDK) portados, com SDK async mockado.
- **Gate**: testes verdes; `FakeLLMClient` determinístico disponível para as demais tasks.

### T11 — Repos + UoW async (personas, grupos, preview) + mappers
- **What**: `adapters/persistence/{repositories.py,mappers.py,unit_of_work.py}` — portar de `db.py` as funções de personas/grupos/preview para repos async (SQLAlchemy 2.0 `select`, agregações `array_agg`/`count`/`max` em `listar_grupos`, parse tolerante JSON `dados`). Mappers ORM⇄domínio.
- **Where**: `src/personas_quali/adapters/persistence/`
- **Depends on**: T04, T07
- **Reuses**: `db.py` (personas/grupos/preview/bulk), `myapp` repos/UoW.
- **Done when**: CRUD + agregações de grupos + bulk + calibração funcionam contra PG isolado, isolados por user_id/tenant.
- **Tests**: integration `test_db` (subset personas/grupos/preview/bulk) portado; isolamento por usuário.
- **Gate**: integração PG verde.

### T12 — Motor psicográfico portado: `corpora.py` + `camada_psicografica.py` [P depois de T10]
- **What**: Portar `camada_psicografica.py` para `application/geracao/camada_psicografica.py`, trocando o `client` OpenAI cru pelo port `LLMClient`. **Copiar verbatim** corpora (`_FILLERS/_HEDGERS/_ESTILOS/_MOTIVACOES`), schemas v3 (→ `corpora.py`), helpers de normalização, prompts e etapas (v2+v3). `_llm_structured`/`_strict_response_format` delegam ao port. `RandomizationUtil`/`generate_psychological_profile` intactos.
- **Where**: `src/personas_quali/application/geracao/{camada_psicografica.py,corpora.py}`
- **Depends on**: T10
- **Reuses**: `camada_psicografica.py` + `schemas_personas.py` do original.
- **Done when**: `enriquecer_persona`/`construir_identidade_completa`/`gerar_prompt_simulacao`/métodos v3 mesclados rodam com `FakeLLMClient`.
- **Tests**: unit `test_camada_helper` + smokes das etapas v3 com fake determinístico.
- **Gate**: pipeline v3 completa sem tocar rede.

### T13 — Motor: `gerador_personas.py` + `progress.py` [P depois de T12]
- **What**: Portar `gerador_personas.py` (Etapa 1 Briefing v3 + Etapa 2 perfis, adapter V3→legado, `_validar_e_corrigir_perfis`, reconciliação de contagem/`PersonaCountError`) e `services/progress.py` (pesos/`calcular_progresso`/`evento_concluido`) para `application/geracao/`.
- **Where**: `src/personas_quali/application/geracao/{gerador_personas.py,progress.py}`
- **Depends on**: T12
- **Reuses**: `gerador_personas.py`, `services/progress.py`.
- **Done when**: gera N perfis exatos (reconciliação); progresso monotônico ≤99.9.
- **Tests**: unit `test_persona_count_reconciliation` + `test_progress` portados.
- **Gate**: ambos verdes.

### T14 — `PersonaService` + `GrupoService` + `PreviewService` (application)
- **What**: Casos de uso async orquestrando UoW + motor: CRUD personas/grupos/preview, `gerar_atributos`, `gerar_preview`, `confirmar_preview`, geração direta/automática. Paralelismo via `asyncio.Semaphore(PERSONAS_CONCURRENCY)`+`gather` (ex-ThreadPoolExecutor); geração emite `AsyncGenerator[str]` (SSE) usando `progress.py`. Regras 409 (persona em entrevista ativa) e 1..20 no domínio.
- **Where**: `src/personas_quali/application/{persona_service.py,grupo_service.py,preview_service.py}`
- **Depends on**: T11, T13
- **Reuses**: `services/persona.py` (CRUD, `_worker_persona`, `gerar_direto_sse`, `_construir_dados_persona`, `_aplicar_calibracao`), `services/camada_helper.py`.
- **Done when**: com `FakeUnitOfWork`+`FakeLLMClient`, geração produz personas persistidas e eventos de progresso corretos.
- **Tests**: unit `test_persona_service`, `test_parallel_persona`, `test_gerar_direto_parallel` (adaptados a async).
- **Gate**: unit verdes; progresso agregado monotônico.

### T15 — Rotas HTTP personas + grupos + schemas + SSE
- **What**: `adapters/http/routes/{personas.py,grupos.py}` 1:1 com o original (todos os endpoints do CODE_REFERENCE §3 personas/grupos, incl. `GET ""`+`GET "/"`, bulk, export JSON/ZIP, `_safe_persona_filename`); `adapters/http/schemas.py` (DTOs de `schemas.py`+`schemas_personas.py` de borda); `adapters/http/sse.py` (heartbeat/desconexão). Rotas usam `get_current_user_id`.
- **Where**: `src/personas_quali/adapters/http/`
- **Depends on**: T09, T14
- **Reuses**: `routes/personas.py`, `schemas.py`, `sse_streaming.py`.
- **Done when**: todos os endpoints personas/grupos respondem com paridade de path/shape/status.
- **Tests**: e2e `test_isolation`, `test_sse_streaming` (rota gerar-direto), smokes de bulk/export via ASGITransport + overrides.
- **Gate**: e2e P1 verdes; checagem de contrato vs serviço atual nos endpoints migrados.

### T16 — Fechamento P1: wiring, README, paridade e verificação
- **What**: Montar todos os routers P1 em `main.py` sob `/personas`; atualizar README (rodar/testar/migrations); rodar suíte P1 completa; comparar contrato endpoint-a-endpoint com o serviço atual; registrar gaps.
- **Where**: `apps/api-personas-quali/`
- **Depends on**: T15
- **Done when**: `pytest` (unit+integration+e2e) verde; app sobe e serve o fluxo P1 ponta-a-ponta; grep de pureza domain/ports vazio.
- **Gate**: **Fatia P1 demonstrável** (Success Criteria da spec) + code-review/verify.

---

## Fase P2 — entrevistas + síntese + PDF

### T17 — Domínio entrevistas + ports + UoW ext
Entidades `Entrevista, RespostaEntrevista, SinteseEntrevista, SintesePergunta, SinteseGeral, EntrevistaPersonaStatus` (dataclasses); constantes de status (processando/concluido/erro) + soft-delete; ports `EntrevistaRepository`, `SinteseRepository`; UoW ganha `entrevistas`/`sinteses`. Tests: unit entidades + ports. — PQ-P2-01.

### T18 — Repos + UoW async (entrevistas/sínteses/status)
Porta as 29 funções de `db.py` (CRUD entrevista, status por persona, respostas, sínteses bloco/pergunta/geral, citações, paginação, `get_entrevista_completa_para_pdf`, `grupos_da_entrevista`, isolamento por tenant/soft-delete). Tests: integração PG (`test_db` entrevistas, `test_entrevista_soft_delete`, `test_entrevista_edicao`). — PQ-P2-01.

### T19 — utils/roteiro + DTOs de roteiro
`parse_roteiro`, `parece_roteiro_estruturado`, `perguntas_de_roteiro_estruturado`, `montar_prompt_persona`; DTOs `BlocoRoteiroInput`/`RoteiroEstruturadoInput`/`IniciarEntrevistaV2Body`/`GerarEntrevistaBody`/`AtualizarEntrevistaPayload`/`EntrevistaDetalheResponse` + schemas de síntese. Tests: `test_roteiro_*`, `test_roteiro_estruturado_schema`. — PQ-P2-03.

### T20 — EntrevistaService (processamento paralelo + resultados)
`_processar_uma_persona` (async), jobs v1/v2 (asyncio.gather + INTERVIEW_MAX_WORKERS), `iniciar_entrevista`/`iniciar_entrevista_v2_stream` (SSE), `progresso`, `_agregar_resultados`/`_agregar_amostra`/`_ordenar_blocos_por_roteiro`, `resultados`/`resultados_por_persona`, CRUD (`excluir`/`obter_para_edicao`/`atualizar`/`listar`). Tests: `test_entrevista_parallel`, `test_entrevista_resultados`, `test_entrevista_iniciar_v2`, `test_entrevista_service_edicao`. — PQ-P2-02.

### T21 — SinteseService (SSE bloco/pergunta/geral)
`_sintetizar_entrevista_events`/`sintetizar_entrevista_stream`, `_gerar_sintese_geral`, `gerar_entrevista_stream`, `_llm_call`/`_llm_call_json`. Tests: síntese com FakeLLM. — PQ-P2-02.

### T22 — Adapter PDF
`adapters/pdf/pdf_export.py` (FPDF; `clean_text`/`gerar_pdf_entrevista`/`nome_arquivo_pdf`) rodado via `run_in_executor` (CPU-bound); `exportar_pdf`. Tests: geração PDF (bytes não-vazio). — PQ-P2-03.

### T23 — Rotas entrevistas + wiring
`routes/entrevistas.py` (12 endpoints: v1 multipart, v2 iniciar/gerar SSE, progresso/resultados/resultados-por-persona/sintetizar SSE/pdf/CRUD/listar) + DTOs + montagem em main. Tests: e2e `test_entrevista_rotas_edicao`, `test_entrevista_iniciar_v2`. — PQ-P2-03.

*(Testes portados: `test_entrevista_*`, `test_roteiro_*`.)*

## Fase P3 — orquestração + tempo-real + settings/processar

### T24 — Ports messaging + adapters Redis/SQS
`ports/messaging.py` (OrchestrationQueue, JobStore, EventBus, TicketStore);
adapters `messaging/redis_provider.py` (singletons async lru_cache), `redis_pubsub.py`
(EventBus grupos), `redis_ticket.py` (ticket JWT uso único), `redis_job_store.py`
(persona_job_store), `sqs_queue.py` (OrchestrationQueue). Tests: unit com fakes/mocks. — PQ-P3-01.

### T25 — Orquestração assíncrona + callback interno
`orquestracao_service` (solicitar via SQS→job_id; status via JobStore) +
`persistir_personas_geradas`; rotas `orquestracao.py` (POST 202 / GET status) e
`interno.py` (callback lambda, verify_internal_token) + wiring. Tests:
`test_routes_orquestracao/interno`, `test_persistir/job_store/request`. — PQ-P3-02.

### T26 — Grupos em tempo real (SSE)
`grupos_stream_service` (emitir/validar ticket + stream_eventos via pub/sub);
rota `personas_grupos_stream.py` (SEM guard global, auth por ticket) + montar em
main; ligar `publicar_mudanca` nas rotas CRUD de grupos. Tests:
`test_persona_grupos_stream`, `test_routes_personas_grupos_stream`. — PQ-P3-02.

### T27 — Questionário via IA
`questionario_service` (LLM structured→RoteiroEstruturadoInput) + rota
`questionarios.py` (502 em erro). Tests: `test_questionario_service/route/schema`. — PQ-P3-03.

### T28 — Settings + processar/perguntas
`settings_service` (params LLM do DB; **corta export/import SQLite**),
`processar_service` (arquivo/respostas), rotas `settings.py`/`processar.py`/
`perguntas.py` + wiring. Tests: `test_settings_service`, processar smoke. — PQ-P3-03.

---

## Ordem de execução P1 (dependências)

```
T01 ─┬─ T02 ── T03 ── T04 ── T05
     └─ T06 ── T07 ─┬─ T08 ── T09
                    └─ T10 ─┬─ T12 ── T13 ─┐
              T04,T07 ── T11 ───────────────┴─ T14 ── T15 ── T16
```
`[P]` reais: {T12} paralelo a {T11} após T10; T02/T06 paralelos após T01.

## Rastreabilidade → requisitos

| Task | Requisitos |
|---|---|
| T01–T05 | PQ-CORE-01, PQ-CORE-02 |
| T06–T07 | PQ-P1-01 |
| T08 | PQ-CORE-04 |
| T09 | PQ-CORE-03 |
| T10 | PQ-P1-03 |
| T11 | PQ-P1-02 |
| T12–T13 | PQ-P1-04 |
| T14 | PQ-P1-01/05, PQ-P1-06 |
| T15–T16 | PQ-P1-05, PQ-P1-06 |

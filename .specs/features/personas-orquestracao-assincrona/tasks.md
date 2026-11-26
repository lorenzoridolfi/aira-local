# Orquestração Assíncrona da Geração de Personas — Tasks

**Design**: `.specs/features/personas-orquestracao-assincrona/design.md`
**Status**: Done — T1-T18 + T4b (gap fix) implementadas e commitadas; T19 (verificação manual) concluída. Ver relatório de verificação no final deste arquivo.

## Relatório de Verificação (T19)

- **Suítes automatizadas rodadas**: `aira-persona-domain-layer` (44 passed), `aira-persona-orchestration` (6 passed), `aira-persona-generate` (7 passed), `aira-orchestration` (8 passed), `api-personas-sinteticas-quali` (364 passed, 22 skipped, **26 failed — pré-existentes**, confirmados via `git stash` antes desta feature começar; documentados em `.specs/codebase/CONCERNS.md` #14, drift de schema Postgres vs. testes, não relacionados a esta feature).
- **`git diff`/`git log` de `routes/personas.py` e `services/persona.py`**: último commit que os tocou é `2d980367` (anterior a esta feature); working tree limpo para os dois arquivos — **critério de sucesso da spec cumprido**.
- ⚠️ **CORREÇÃO 26/08/2026 — a linha abaixo está ERRADA na parte sobre Lambda.** Medido na
  ministack 3.0.0.dev: `CreateFunction`, `Invoke` (sync e `InvocationType=Event`),
  `PublishLayerVersion` e **event source mapping de SQS** funcionam; a cadeia inteira roda
  localmente e foi exercitada com 5 personas (5/5 concluídas em ~2 s, publicando na fila de
  verdade). Só a VPC não é emulada — e localmente é dispensável. Ver
  `.specs/features/personas-orquestracao-ministack/` e
  `scripts/dev/provision-orchestration-local.mjs`. O que segue é o texto original:

- **Não foi possível exercitar o pipeline fim-a-fim de verdade** (SQS→Lambda→Redis→callback→Postgres num ambiente rodando) nesta sessão: exigiria VPC/ElastiCache/Lambda data-plane, que o ministack local não emula (ver memória `project_ministack_cfn_limits`) e que não foram provisionados (deploy real está fora do escopo desta spec, conforme "Out of Scope"). A verificação foi feita por: (a) testes unitários com mocks fiéis por camada, cobrindo os contratos entre módulos; (b) revisão cruzada de assinaturas entre módulos que se chamam (ex.: payload do fan-out de T15 bate com o payload esperado por T17; `redis_job_store` usado identicamente por T5/T8/T10/T15/T17); (c) validação estática dos 3 `template.yaml` alterados via `cdk-mcp`/cfn-lint (0 erros nos 3).
- **Gap encontrado e corrigido durante a execução**: T3 só portou o motor LLM de baixo nível da `CamadaPsicografica`; T4 assumiu (mockando) que os métodos de etapa já existiam. Criada e executada a task T4b para portar os 7 métodos faltantes antes de liberar T15/T17 — sem isso, a integração real quebraria com `AttributeError`.
- **Achado lateral (não corrigido, fora de escopo)**: bug latente pré-existente em `gerador_personas.py::_gerar_lote` (branch de exceção do retry referencia `resultado` antes de defini-la — `UnboundLocalError` em vez de retry de verdade), confirmado no código-fonte original (`apps/api-personas-sinteticas-quali/gerador_personas.py:667-673`) e preservado fielmente na versão portada, conforme requisito de fidelidade da spec. Vale registrar como débito técnico separado desta feature.
- **Pendências que dependem de decisão/infra real (fora do escopo de código desta spec)**: valores reais de `VpcSubnetIds`/`VpcSecurityGroupIds`/`RedisHost`/`ApiInternalBaseUrl`/`LlmSecretArn`/`InternalOrchestrationTokenSecretArn` só existem quando alguém rodar `sam deploy --parameter-overrides` apontando para a infra CDK real; nenhuma dessas filas SQS órfãs removidas (T16/T18) foi de fato des-provisionada na AWS (só o código-fonte SAM foi atualizado) — isso exigiria um `sam deploy`/`cdk deploy` real, fora do escopo desta spec.

---

## Execution Plan

### Phase 1: Layer de domínio + config base (paralelizável entre trilhas)

```
T1 ──┬──→ T3 [P] ──┐
     └──→ T4 [P] ──┤
T2 [P] ─────────────┼──→ (Phase 3 usa T2,T3,T4)
                    │
T5 [P] (config api-personas, trilha independente)
```

### Phase 2: Módulos novos da api-personas (após T5)

```
T5 ──┬──→ T6 [P] ──┐
     ├──→ T7 [P] ──┼──→ T9 ──┐
     └──→ T8 [P] ──┘         ├──→ T11 ──→ T12
                    T7 ──→ T10 ┘
```

### Phase 3: Lambdas (aira-orchestration independente; as outras duas dependem do layer)

```
T13 ──→ T14                    (independente das demais trilhas)

T2,T3 ──→ T15 ──→ T16
T2,T4 ──→ T17 ──→ T18
```

### Phase 4: Verificação end-to-end

```
T12, T14, T16, T18 ──→ T19
```

---

## Task Breakdown

### T1: Adicionar `redis` ao layer `aira-deps-layer`

**What**: Adicionar a linha `redis>=5.0.0` em `dependencies/requirements.txt` do layer já existente (que já publica `openai==1.58.1`/`pydantic==2.10.4`).
**Where**: `apps/microservices/layers/aira-deps-layer/dependencies/requirements.txt`
**Depends on**: None
**Reuses**: Layer inteiro (`apps/microservices/layers/aira-deps-layer/`) — não recriar.
**Requirement**: Suporte de infra (ORCH-07, ORCH-08, ORCH-09, ORCH-05, ORCH-06)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `redis>=5.0.0` adicionado ao `requirements.txt` do layer, na seção apropriada
- [ ] README do layer atualizado (tabela "O que vem no layer") para incluir `redis`

**Tests**: none (mudança de manifesto de dependências, sem lógica)
**Gate**: build (revisão manual do diff; sem gate automatizado aplicável)

---

### T2: Criar scaffold do `aira-persona-domain-layer` [P]

**What**: Criar a estrutura do novo layer (mesma forma do `aira-deps-layer`, mas com `ContentUri` apontando para código-fonte próprio em `python/`), com `template.yaml`, `README.md` e `.gitignore`, sem lógica ainda (apenas `__init__.py` vazio).
**Where**: `apps/microservices/layers/aira-persona-domain-layer/`
**Depends on**: None
**Reuses**: Estrutura de `apps/microservices/layers/aira-deps-layer/template.yaml` como modelo (trocando `ContentUri: dependencies/` por `ContentUri: python/` e removendo o `BuildMethod` de pip install, já que não há `requirements.txt` próprio).
**Requirement**: Suporte de infra (ORCH-05, ORCH-06, ORCH-07, ORCH-08, ORCH-09)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `template.yaml` define `AWS::Serverless::LayerVersion` com `ContentUri: python/`, `CompatibleRuntimes: [python3.13]`, `CompatibleArchitectures: [arm64]`, export do ARN (`aira-persona-domain-layer-arn-${Environment}`)
- [ ] `python/__init__.py` (pacote vazio) criado
- [ ] README documenta que este layer depende do `aira-deps-layer` estar também anexado à função (para `openai`/`pydantic`/`redis`)

**Tests**: none (scaffold puro)
**Gate**: build (revisão manual)

---

### T3: Portar `CamadaPsicografica`/`_llm_structured` para o domain layer [P]

**What**: Copiar `camada_psicografica.py` (classe `CamadaPsicografica`, método `_llm_structured` com retries/fallback/workaround do `openai==1.58.1`) para `python/camada_psicografica.py` no novo layer, com uma versão simplificada de `get_llm_provider` (sem `Depends` do FastAPI — resolve provider/model direto de variáveis de ambiente/secret).
**Where**: `apps/microservices/layers/aira-persona-domain-layer/python/camada_psicografica.py`, `python/llm_provider.py`
**Depends on**: T2
**Reuses**: `apps/api-personas-sinteticas-quali/camada_psicografica.py:303-389` (cópia fiel de `_llm_structured`), `apps/api-personas-sinteticas-quali/infra/llm_client.py:40-74` (lógica de resolução do provider, adaptada)
**Requirement**: ORCH-05, ORCH-06, ORCH-07 (fidelidade das chamadas LLM)

**Tools**:
- MCP: NONE
- Skill: `codenavi` (se instalada) para comparar a cópia com o original linha a linha

**Done when**:
- [ ] `CamadaPsicografica._llm_structured` se comporta identicamente ao original (mesmos parâmetros, mesmo tratamento de `is_reasoning_model`, mesmo `LLM_RETRIES=3`, mesmo fallback `_llm_chat(json_mode=True)`)
- [ ] Testes unitários com client OpenAI mockado cobrindo: modelo normal (chat.completions), modelo `gpt-5+` (Responses API), fallback em caso de erro de parsing
- [ ] Gate check passa: `cd apps/microservices/layers/aira-persona-domain-layer && python -m pytest -v`
- [ ] Test count: pelo menos 5 testes cobrindo os 3 caminhos acima + 2 casos de erro

**Tests**: unit (pytest)
**Gate**: quick

---

### T4: Portar `_gerar_perfis_basicos` e `_worker_persona` para o domain layer [P]

**What**: Copiar `gerador_personas.gerar_perfis_basicos(...)` (perfis básicos — 1 chamada LLM/lote com top-up) e `persona_worker.construir_persona(...)` (equivalente a `_worker_persona`, mas retornando `dados_completos` como dict em vez de enfileirar eventos/persistir) para o domain layer.
**Where**: `apps/microservices/layers/aira-persona-domain-layer/python/gerador_personas.py`, `python/persona_worker.py`
**Depends on**: T2
**Reuses**: `apps/api-personas-sinteticas-quali/gerador_personas.py:595-728` (`_gerar_perfis_basicos`), `apps/api-personas-sinteticas-quali/services/persona.py:171-359` (`_worker_persona`), `apps/api-personas-sinteticas-quali/services/progress.py:9-18` (`ETAPAS_PADRAO`, pesos de sub-etapa)
**Requirement**: ORCH-06 (perfis básicos), ORCH-07 (construção da persona)

**Tools**:
- MCP: NONE
- Skill: `codenavi` (se instalada) para comparar com o original

**Done when**:
- [ ] `gerar_perfis_basicos(quantidade, atributos, contexto_produto)` retorna a mesma lista de perfis (mesmos campos) que `_gerar_perfis_basicos` hoje, incluindo top-up até 3 tentativas e `PersonaCountError` se não atingir a quantidade
- [ ] `construir_persona(perfil, grupo, grupo_id, user_id, contexto_produto)` executa as mesmas 5 chamadas LLM (narrativa, personalidade/axiomas, conhecimento/ignorância, âncoras/mídia, resumo) + prompt de simulação, retornando `dados_completos` com os mesmos campos de `persona.py:290-319`, e propaga exceção se uma etapa obrigatória falhar (narrativa/personalidade/conhecimento/âncoras) mas tolera falha em resumo/prompt
- [ ] Testes unitários com `CamadaPsicografica` mockada cobrindo: perfis básicos com/sem top-up, `PersonaCountError`, construção completa de 1 persona, falha em etapa obrigatória vs. opcional
- [ ] Gate check passa: `cd apps/microservices/layers/aira-persona-domain-layer && python -m pytest -v`
- [ ] Test count: pelo menos 8 testes (4 cenários de perfis + 4 de construção de persona)

**Tests**: unit (pytest)
**Gate**: quick

---

### T5: Criar `redis_job_store.py` (lado das lambdas) no domain layer [P]

**What**: Módulo com as operações atômicas de escrita no Redis usadas pelas lambdas: `criar_plano` (SETNX do meta + hash de cada persona `pendente`), `atualizar_progresso_persona`, `salvar_dados_persona`, `decrementar_pendentes` (retorna o valor pós-decremento).
**Where**: `apps/microservices/layers/aira-persona-domain-layer/python/redis_job_store.py`
**Depends on**: T2
**Reuses**: Nenhum código existente (primeira integração Redis em Python no projeto) — schema de chaves definido em `design.md::Data Models`.
**Requirement**: ORCH-05, ORCH-08, ORCH-09, ORCH-11, ORCH-13

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `criar_plano(job_id, total_personas, grupo, grupo_id, user_id, contexto_produto, *, redis_client)` usa `SET ... NX` na chave `persona_job:{job_id}:meta` — chamada repetida (mesmo `job_id`) é no-op (idempotência SQS at-least-once, ORCH-13)
- [ ] `decrementar_pendentes(job_id, *, redis_client)` usa `DECR` atômico e retorna o valor resultante (para o chamador decidir se é o "último")
- [ ] `atualizar_progresso_persona`/`salvar_dados_persona` escrevem só na chave `persona_job:{job_id}:persona:{indice}`, sem tocar nas demais personas do job
- [ ] TTL de 24h aplicado em todas as chaves (`meta` e `persona:*`) do job
- [ ] Testes unitários com Redis fake (`fakeredis` — adicionar a `requirements-dev`) cobrindo: criação idempotente do plano, decremento até 0, escrita concorrente simulada (2 personas não pisam uma na outra)
- [ ] Gate check passa: `cd apps/microservices/layers/aira-persona-domain-layer && python -m pytest -v`
- [ ] Test count: pelo menos 6 testes

**Tests**: unit (pytest, com `fakeredis`)
**Gate**: quick

---

### T6: Config da api-personas — novas variáveis [P]

**What**: Adicionar `REDIS_HOST`, `REDIS_PORT`, `SQS_ORCHESTRATION_QUEUE_URL`, `INTERNAL_ORCHESTRATION_TOKEN` a `config.py`, seguindo o mesmo bloco secret/`.env` já usado para `DATABASE_URL`/`OPENAI_API_KEY` (ambos os branches: `AWS_SECRET_ARN` e fallback de ambiente). Adicionar `redis` e `httpx` (se ainda não presente) a `requirements.txt`.
**Where**: `apps/api-personas-sinteticas-quali/config.py`, `apps/api-personas-sinteticas-quali/requirements.txt`
**Depends on**: None
**Reuses**: `config.py:60-90` (padrão dos dois branches secret/env)
**Requirement**: Suporte de infra (ORCH-01, ORCH-05→22)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] As 4 variáveis novas seguem o mesmo padrão dos dois branches de `config.py` (`_secret.get(...)` e `os.getenv(...)`)
- [ ] `redis>=5.0.0` e `httpx>=0.27.0` (se ausente) em `requirements.txt`
- [ ] Teste unitário cobrindo carregamento das novas vars nos dois branches (mesmo padrão de `tests/test_config.py`, com `importlib.reload(config)`)
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && source venv/bin/activate && python -m pytest tests/test_config.py -v`
- [ ] Test count: pelo menos 4 novos casos (2 variáveis × 2 branches, ou agrupados)

**Tests**: unit (pytest)
**Gate**: quick

---

### T7: `services/request_persona_orchestration.py` [P]

**What**: Novo service com a função `solicitar(...)` que monta o payload, gera `job_id` (uuid4) e publica na fila SQS via `boto3.client("sqs").send_message`.
**Where**: `apps/api-personas-sinteticas-quali/services/request_persona_orchestration.py`
**Depends on**: T6
**Reuses**: Padrão `boto3.client(..., endpoint_url=config.AWS_ENDPOINT_URL or None)` de `config.py:48-51`; padrão de service como módulo de funções (não classe) de `services/camada_helper.py`.
**Requirement**: ORCH-01, ORCH-02

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `solicitar(quantidade, instrucoes, grupo, grupo_id, atributos, contexto_produto, user_id, *, sqs_client) -> str` retorna o `job_id` gerado
- [ ] `MessageBody` inclui todos os campos do payload (ver `design.md::Data Models`)
- [ ] Falha do `send_message` (mock levantando exceção) propaga sem fallback silencioso
- [ ] Testes unitários com `unittest.mock.patch("boto3.client", ...)` (mesmo padrão de `tests/test_config.py`) cobrindo sucesso e falha de publicação
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && source venv/bin/activate && python -m pytest tests/test_request_persona_orchestration.py -v`
- [ ] Test count: pelo menos 3 testes

**Tests**: unit (pytest)
**Gate**: quick

---

### T8: `services/persona_job_store.py` (lado da api-personas) [P]

**What**: Novo service para leitura do Redis: `buscar_status(job_id)` (meta + personas), `buscar_personas_concluidas(job_id)` (só `dados_completos` das `concluido`), `marcar_persistido(job_id)`.
**Where**: `apps/api-personas-sinteticas-quali/services/persona_job_store.py`
**Depends on**: T6
**Reuses**: Mesmo schema de chaves Redis definido em `design.md::Data Models` (espelha `redis_job_store.py` do layer, mas só leitura + a marcação de `persistido`).
**Requirement**: ORCH-15, ORCH-17, ORCH-20, ORCH-21, ORCH-22

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `buscar_status(job_id, *, redis_client)` retorna `None` se a chave meta não existir (para o router responder 404)
- [ ] `buscar_personas_concluidas` filtra exclusivamente `status == "concluido"` e desserializa `dados_completos` (JSON → dict)
- [ ] `marcar_persistido` é idempotente (pode ser chamado mais de uma vez sem efeito colateral)
- [ ] Testes unitários com Redis mockado (`fakeredis` ou `unittest.mock`) cobrindo: job inexistente, job parcialmente concluído, job 100% concluído, chamada dupla de `marcar_persistido`
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && source venv/bin/activate && python -m pytest tests/test_persona_job_store.py -v`
- [ ] Test count: pelo menos 5 testes

**Tests**: unit (pytest)
**Gate**: quick

---

### T9: `auth_dependency.py::verify_internal_token`

**What**: Nova dependency function que compara o header `X-Internal-Token` da requisição com `config.INTERNAL_ORCHESTRATION_TOKEN`, retornando 401 se ausente/incorreto.
**Where**: `apps/api-personas-sinteticas-quali/auth_dependency.py` (adição, sem tocar em `get_current_user`/`get_current_user_id`)
**Depends on**: T6
**Reuses**: Formato de dependency function de `auth_dependency.py:38-46` (`get_current_user`), trocando a fonte do "token" por env var em vez de header de usuário; mesmo padrão do `INTERNAL_UPLOAD_TOKEN` (`.specs/features/rag-status-callback/spec.md`).
**Requirement**: Suporte à Decisão #5 (callback interno)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `verify_internal_token(request: Request) -> None` levanta `HTTPException(401)` se `X-Internal-Token` ausente ou diferente de `config.INTERNAL_ORCHESTRATION_TOKEN`
- [ ] Testes unitários cobrindo: token ausente, token incorreto, token correto
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && source venv/bin/activate && python -m pytest tests/test_auth_dependency.py -v`
- [ ] Test count: pelo menos 3 testes novos, sem quebrar os já existentes de `get_current_user`

**Tests**: unit (pytest)
**Gate**: quick

---

### T10: `services/persistir_personas_geradas.py`

**What**: Novo service que lê as personas `concluido` do Redis (via `persona_job_store.buscar_personas_concluidas`) e as persiste no Postgres via `db.inserir_persona`, de forma idempotente (checa `meta.status == "persistido"` antes).
**Where**: `apps/api-personas-sinteticas-quali/services/persistir_personas_geradas.py`
**Depends on**: T8
**Reuses**: `db.inserir_persona` (`db.py:566-579`), model `Persona` (`models.py:35-45`) — **sem alteração** nesses dois arquivos.
**Requirement**: ORCH-15, ORCH-16, ORCH-17, ORCH-19

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `persistir(job_id, *, redis_client) -> int` retorna `0` sem reprocessar se o job já está `persistido`
- [ ] Cada persona `concluido` vira uma chamada a `db.inserir_persona(...)` com `grupo`/`grupo_id`/`user_id` do `meta` do job
- [ ] Job com 0 personas `concluido` (todas em erro) retorna `0` sem lançar exceção
- [ ] Ao final, chama `persona_job_store.marcar_persistido(job_id)`
- [ ] Testes unitários com Redis mockado (fixture com 3 `concluido` + 1 `erro`) e `db.inserir_persona` mockado, verificando exatamente 3 chamadas
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && source venv/bin/activate && python -m pytest tests/test_persistir_personas_geradas.py -v`
- [ ] Test count: pelo menos 5 testes (idempotência, parcial, zero, sucesso total, erro de Redis/Postgres propagado)

**Tests**: unit (pytest)
**Gate**: quick

---

### T11: `routes/orquestracao.py` (POST + GET status)

**What**: Novo router com `POST /` (dispara o job) e `GET /{job_id}/status` (consulta progresso), montado sob `/personas/orquestracao` com a mesma auth (`Depends(get_current_user)`) do restante do app.
**Where**: `apps/api-personas-sinteticas-quali/routes/orquestracao.py`
**Depends on**: T7, T8
**Reuses**: `MAX_PERSONAS_POR_REQUISICAO` (import de `routes/personas.py`, não duplicar a constante); padrão de router existente (`routes/personas.py`).
**Requirement**: ORCH-01, ORCH-02, ORCH-20, ORCH-21, ORCH-22

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `POST /` valida `1 ≤ quantidade ≤ 20` (reusa a constante, não redefine o limite), chama `request_persona_orchestration.solicitar(...)`, responde `202 {"job_id": ...}`
- [ ] `GET /{job_id}/status` responde `404` se `persona_job_store.buscar_status` retornar `None`; `502` se o Redis estiver indisponível (exceção capturada); payload conforme `design.md::Data Models` no caso de sucesso
- [ ] Testes de integração via `TestClient` (mesmo padrão de `tests/conftest.py::api_client`) cobrindo: 202 com job_id, 400 fora do intervalo de quantidade, 404 de job inexistente, 200 com status parcial e completo
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && source venv/bin/activate && python -m pytest tests/test_routes_orquestracao.py -v`
- [ ] Test count: pelo menos 6 testes

**Tests**: unit (pytest, via `TestClient` — mesmo nível dos demais testes de rota do app)
**Gate**: quick

---

### T12: `routes/interno.py` (callback de conclusão)

**What**: Novo router com `POST /orquestracao/{job_id}/concluido`, montado sob `/personas/interno`, protegido por `Depends(verify_internal_token)` (sem `Depends(get_current_user)`), que chama `persistir_personas_geradas.persistir(job_id)`.
**Where**: `apps/api-personas-sinteticas-quali/routes/interno.py`
**Depends on**: T9, T10
**Reuses**: `services.persistir_personas_geradas`, `auth_dependency.verify_internal_token`.
**Requirement**: ORCH-11 (recepção do callback), ORCH-16, ORCH-17

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Endpoint responde `401` sem o header correto (antes de tocar Redis/Postgres)
- [ ] Endpoint responde `204` em caso de sucesso (idempotente em chamadas repetidas)
- [ ] Endpoint responde `502` se `persistir` propagar exceção (Redis/Postgres indisponível)
- [ ] Testes de integração via `TestClient` cobrindo: sem token, token errado, sucesso, chamada duplicada (idempotência), falha de dependência
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && source venv/bin/activate && python -m pytest tests/test_routes_interno.py -v`
- [ ] Test count: pelo menos 5 testes

**Tests**: unit (pytest, via `TestClient`)
**Gate**: quick

---

### T13: `aira-orchestration` — invocar `aira-persona-orchestration`

**What**: Modificar `_process_record` para, após desserializar o `body`, invocar `aira-persona-orchestration-<env>` via `boto3.client("lambda").invoke(InvocationType="Event")`.
**Where**: `apps/microservices/aira-orchestration/src/handler.py`
**Depends on**: None (independente do domain layer — só repassa o payload)
**Reuses**: Contrato `ReportBatchItemFailures` já implementado; env var nova `PERSONA_ORCHESTRATION_FUNCTION_NAME`.
**Requirement**: ORCH-03, ORCH-04

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `_process_record` chama `lambda_client.invoke(FunctionName=os.environ["PERSONA_ORCHESTRATION_FUNCTION_NAME"], InvocationType="Event", Payload=json.dumps(payload).encode())`
- [ ] `body` inválido continua caindo em `batchItemFailures` **sem** tentar invocar a próxima lambda
- [ ] Falha do `invoke` (mock levantando exceção) propaga para `_process_record`, contando como falha do item de lote
- [ ] Testes unitários com `boto3.client` mockado cobrindo: payload válido → invoke chamado corretamente; JSON inválido → sem invoke; falha do invoke → item em `batchItemFailures`
- [ ] Gate check passa: `cd apps/microservices/aira-orchestration && python -m pytest -v`
- [ ] Test count: pelo menos 3 novos testes, sem quebrar os já existentes em `tests/test_handler.py`

**Tests**: unit (pytest)
**Gate**: quick

---

### T14: `aira-orchestration` — IAM + env var no `template.yaml`

**What**: Adicionar `Policies` com `LambdaInvokePolicy` (ou statement equivalente) para `aira-persona-orchestration-<env>`, e a env var `PERSONA_ORCHESTRATION_FUNCTION_NAME`.
**Where**: `apps/microservices/aira-orchestration/template.yaml`
**Depends on**: T13
**Reuses**: Estrutura atual do template (Queue/DLQ/Event inalterados).
**Requirement**: ORCH-03 (infra)

**Tools**:
- MCP: `cdk-mcp` (`validate_cloudformation_template`/`search_cloudformation_documentation`, se aplicável a templates SAM) — usar para validar sintaxe
- Skill: NONE

**Done when**:
- [ ] `Policies` inclui permissão `lambda:InvokeFunction` restrita ao ARN de `aira-persona-orchestration-${Environment}`
- [ ] `Environment.Variables.PERSONA_ORCHESTRATION_FUNCTION_NAME` definido como `!Sub "aira-persona-orchestration-${Environment}"`
- [ ] Template validado (lint/`sam validate` se disponível no ambiente, senão revisão manual documentada)

**Tests**: none (infra declarativa)
**Gate**: build (validação de template, não teste automatizado)

---

### T15: `aira-persona-orchestration` — handler (plano + perfis + fan-out)

**What**: Reescrever `_process_record`/`lambda_handler` para: receber o payload direto (invoke, não mais SQS), chamar `redis_job_store.criar_plano` (idempotente), chamar `gerador_personas.gerar_perfis_basicos`, e invocar `aira-persona-generate-<env>` uma vez por perfil (fan-out), tratando falha de submissão de invoke marcando aquela persona como `erro` no Redis sem interromper as demais.
**Where**: `apps/microservices/persona/aira-persona-orchestration/src/handler.py`
**Depends on**: T2, T3, T4, T5 (domain layer completo)
**Reuses**: `aira-persona-domain-layer` (`gerador_personas.gerar_perfis_basicos`, `redis_job_store.*`).
**Requirement**: ORCH-05, ORCH-06, ORCH-13

**Tools**:
- MCP: NONE
- Skill: `codenavi` (se instalada) para conferir fidelidade com o fluxo síncrono original

**Done when**:
- [ ] `lambda_handler` já não espera envelope SQS (`event["Records"]`) — recebe o payload da invocação direta
- [ ] `criar_plano` é chamado antes de qualquer LLM call; se o plano já existir (`job_id` repetido), pula direto para checar se o fan-out já ocorreu (idempotência ORCH-13)
- [ ] `PersonaCountError` da geração de perfis é tratado: plano marcado como `erro` no Redis, sem fan-out
- [ ] Para cada perfil, 1 chamada a `lambda_client.invoke(FunctionName=PERSONA_GENERATE_FUNCTION_NAME, InvocationType="Event", ...)`; falha na submissão marca aquela persona `erro` no Redis e segue para a próxima (não trava o job)
- [ ] Testes unitários com `gerador_personas`, `redis_job_store` e `boto3.client("lambda")` mockados cobrindo: plano novo, plano duplicado (idempotência), `PersonaCountError`, falha de 1 invoke no meio do fan-out
- [ ] Gate check passa: `cd apps/microservices/persona/aira-persona-orchestration && python -m pytest -v`
- [ ] Test count: pelo menos 6 testes

**Tests**: unit (pytest)
**Gate**: quick

---

### T16: `aira-persona-orchestration` — `template.yaml` (remove fila, add VPC/IAM/layers)

**What**: Remover `PersonaOrchestrationQueue`/`PersonaOrchestrationDLQ`/`Events.SqsTrigger` (órfãos sob invoke direto — ver design.md, achado de infra); adicionar `VpcConfig` (mesma VPC/subnets do ElastiCache), `Layers` (`aira-deps-layer` + `aira-persona-domain-layer` via `Fn::ImportValue`), `Policies` (`lambda:InvokeFunction` em `aira-persona-generate-<env>`, `secretsmanager:GetSecretValue` para credenciais de LLM), env vars `REDIS_HOST`/`REDIS_PORT`/`PERSONA_GENERATE_FUNCTION_NAME`.
**Where**: `apps/microservices/persona/aira-persona-orchestration/template.yaml`
**Depends on**: T15
**Reuses**: `Layers:` + `Fn::ImportValue` (mesmo padrão documentado no README do `aira-deps-layer`).
**Requirement**: ORCH-05, ORCH-06 (infra)

**Tools**:
- MCP: `cdk-mcp` para validar o template resultante
- Skill: NONE

**Done when**:
- [ ] `Queue`/`DLQ`/`Events.SqsTrigger` removidos do template
- [ ] `Layers` referencia os 2 ARNs importados corretamente
- [ ] `VpcConfig` presente (subnets/SG a definir conforme ambiente — placeholder documentado se os valores reais só existirem no CDK)
- [ ] `Architectures: [arm64]` mantido (compatibilidade com os 2 layers)
- [ ] Template validado (lint/`sam validate` ou revisão manual documentada)

**Tests**: none (infra declarativa)
**Gate**: build

---

### T17: `aira-persona-generate` — handler (construção + Redis + callback)

**What**: Reescrever o handler para: receber o payload direto (invoke), chamar `persona_worker.construir_persona`, salvar progresso por sub-etapa e `dados_completos` no Redis via `redis_job_store`, decrementar `pendentes` atomicamente, e — se o resultado for `0` — chamar o callback HTTP interno da api-personas com `X-Internal-Token`.
**Where**: `apps/microservices/persona/aira-persona-generate/src/handler.py`
**Depends on**: T2, T3, T4, T5 (domain layer completo)
**Reuses**: `aira-persona-domain-layer` (`persona_worker.construir_persona`, `camada_psicografica`, `redis_job_store.*`).
**Requirement**: ORCH-07, ORCH-08, ORCH-09, ORCH-10, ORCH-11, ORCH-18

**Tools**:
- MCP: NONE
- Skill: `codenavi` (se instalada) para conferir fidelidade com `_worker_persona`

**Done when**:
- [ ] Cada sub-etapa concluída atualiza `persona_job:{job_id}:persona:{indice}` via `redis_job_store.atualizar_progresso_persona`, sem afetar outras personas do job
- [ ] Sucesso: `dados_completos` salvo via `salvar_dados_persona`, status `concluido`
- [ ] Falha em etapa obrigatória: status `erro` + `mensagem_erro`, sem `dados_completos`, sem propagar exceção não tratada (isolamento — mesmo comportamento do `_worker_persona` original)
- [ ] `decrementar_pendentes` roda no `finally` (mesmo em caso de erro), garantindo que o job não trave esperando essa persona
- [ ] Quando `decrementar_pendentes` retorna `0`: `POST {API_INTERNAL_BASE_URL}/personas/interno/orquestracao/{job_id}/concluido` com header `X-Internal-Token: {INTERNAL_ORCHESTRATION_TOKEN}` — falha nessa chamada é logada mas não derruba a lambda (dados já estão salvos no Redis, TTL cobre reprocessamento manual)
- [ ] Testes unitários com `persona_worker`, `redis_job_store` e client HTTP mockados cobrindo: sucesso completo + callback disparado, falha obrigatória (sem callback se não for a última), última persona do job (callback disparado), falha do callback (não derruba a lambda)
- [ ] Gate check passa: `cd apps/microservices/persona/aira-persona-generate && python -m pytest -v`
- [ ] Test count: pelo menos 7 testes

**Tests**: unit (pytest)
**Gate**: quick

---

### T18: `aira-persona-generate` — `template.yaml` (remove fila, add VPC/IAM/layers/callback env)

**What**: Remover `PersonaGenerateQueue`/`DLQ`/`Events.SqsTrigger` (órfãos); adicionar `VpcConfig`, `Layers` (`aira-deps-layer` + `aira-persona-domain-layer`), `Policies` (`secretsmanager:GetSecretValue` para LLM; nenhuma permissão de invoke — esta lambda não chama outra lambda), env vars `REDIS_HOST`/`REDIS_PORT`/`API_INTERNAL_BASE_URL`/`INTERNAL_ORCHESTRATION_TOKEN` (o token idealmente via Secrets Manager, não texto puro no template).
**Where**: `apps/microservices/persona/aira-persona-generate/template.yaml`
**Depends on**: T17
**Reuses**: Mesmo padrão de `Layers` de T16.
**Requirement**: ORCH-07→11 (infra)

**Tools**:
- MCP: `cdk-mcp` para validar o template
- Skill: NONE

**Done when**:
- [ ] `Queue`/`DLQ`/`Events.SqsTrigger` removidos
- [ ] `Layers`, `VpcConfig`, `Architectures: [arm64]` consistentes com T16
- [ ] `INTERNAL_ORCHESTRATION_TOKEN` referenciado via Secrets Manager (não como valor literal no template versionado)
- [ ] Template validado (lint/`sam validate` ou revisão manual documentada)

**Tests**: none (infra declarativa)
**Gate**: build

---

### T19: Verificação manual ponta a ponta

**What**: Rodar o pipeline completo num ambiente local (ministack/kind, conforme disponível) ou validar por inspeção cruzada de contratos, dado que o ministack local tem limitações conhecidas para VPC/Lambda data-plane (ver memória `project_ministack_cfn_limits`) — documentar quais partes puderam ser exercitadas de fato vs. só revisadas estaticamente.
**Where**: N/A (verificação, não código novo)
**Depends on**: T12, T14, T16, T18
**Reuses**: N/A
**Requirement**: Success Criteria da spec (todos os ORCH-*)

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `POST /personas/orquestracao` seguido de polling em `GET /.../status` mostra o job progredindo até `concluido`/`persistido` (ambiente que suportar) OU relatório claro do que não pôde ser testado localmente e por quê
- [ ] Personas persistidas no Postgres têm os mesmos campos de `dados_completos` do fluxo síncrono (comparação manual com uma execução de `/gerar-direto`)
- [ ] `git diff` de `routes/personas.py` e `services/persona.py` confirmado vazio
- [ ] 1 persona forçada a falhar (mock/erro proposital) não impede a conclusão das demais

**Tests**: none (verificação manual/exploratória)
**Gate**: build (checklist manual, sem comando único)

---

## Parallel Execution Map

```
Phase 1 (Layer de domínio — paralelo entre trilhas independentes):
  T1 [P] (redis no aira-deps-layer)
  T2 ──→ depois, em paralelo: T3 [P], T4 [P], T5 [P]
  T6 [P] (config api-personas, trilha totalmente independente)

Phase 2 (api-personas — após T6):
  T6 completo, então:
    ├── T7 [P]
    ├── T8 [P]
    └── T9 [P]
  T7,T8 completos → T10
  T7,T8 completos → T11
  T9,T10 completos → T12

Phase 3 (Lambdas):
  T13 ──→ T14                         (roda em paralelo com tudo acima — trilha independente)
  T2,T3,T4,T5 completos → T15 ──→ T16
  T2,T3,T4,T5 completos → T17 ──→ T18

Phase 4 (Sequencial, barreira):
  T12, T14, T16, T18 completos → T19
```

**Nota de paralelismo (api-personas)**: `apps/api-personas-sinteticas-quali` não está listado na tabela "Parallelism Assessment" do `TESTING.md` do projeto (só api-app/api-auth/api-gateway/web/rag-pipeline-aws aparecem lá) e o Concern #14 documenta drift de schema entre testes e Postgres. Por segurança, as tasks T6–T12 (todas no mesmo app) são tratadas como **não paralelas entre si quando envolvem gate check** — o diagrama acima já reflete isso (T7/T8/T9 são `[P]` entre si só porque tocam arquivos diferentes e sem dependência mútua, mas a orquestração deve rodar os gate checks dessas 3 tasks em sequência, não com `pytest` disparado simultaneamente pelo mesmo runner). As lambdas (T13-T18) e o domain layer (T1-T5) são diretórios/processos totalmente separados — parallel-safe entre si e com o app da api-personas.

---

## Task Granularity Check

| Task | Scope | Status |
|---|---|---|
| T1: redis no aira-deps-layer | 1 arquivo de manifesto | ✅ Granular |
| T2: scaffold domain layer | 1 estrutura de diretório + template | ✅ Granular |
| T3: portar CamadaPsicografica | 2 arquivos coesos (classe + provider) | ✅ Granular (cohesivo) |
| T4: portar perfis básicos + worker | 2 arquivos coesos (mesma origem de domínio) | ✅ Granular (cohesivo) |
| T5: redis_job_store (lambdas) | 1 arquivo | ✅ Granular |
| T6: config api-personas | 2 arquivos (config + requirements) | ✅ Granular (cohesivo) |
| T7: request_persona_orchestration | 1 arquivo | ✅ Granular |
| T8: persona_job_store (api) | 1 arquivo | ✅ Granular |
| T9: verify_internal_token | 1 função em arquivo existente | ✅ Granular |
| T10: persistir_personas_geradas | 1 arquivo | ✅ Granular |
| T11: routes/orquestracao.py | 1 arquivo, 2 endpoints coesos | ✅ Granular (cohesivo) |
| T12: routes/interno.py | 1 arquivo, 1 endpoint | ✅ Granular |
| T13: aira-orchestration handler | 1 arquivo | ✅ Granular |
| T14: aira-orchestration template | 1 arquivo | ✅ Granular |
| T15: aira-persona-orchestration handler | 1 arquivo | ✅ Granular |
| T16: aira-persona-orchestration template | 1 arquivo | ✅ Granular |
| T17: aira-persona-generate handler | 1 arquivo | ✅ Granular |
| T18: aira-persona-generate template | 1 arquivo | ✅ Granular |
| T19: verificação e2e | Nenhum arquivo novo (verificação) | ✅ Granular (não é código) |

Nenhuma task excede "1 componente / 2-3 coisas relacionadas no mesmo arquivo" — todas ✅.

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagrama Mostra | Status |
|---|---|---|---|
| T1 | None | Nenhuma seta de entrada | ✅ Match |
| T2 | None | Nenhuma seta de entrada | ✅ Match |
| T3 | T2 | T2 → T3 | ✅ Match |
| T4 | T2 | T2 → T4 | ✅ Match |
| T5 | T2 | T2 → T5 | ✅ Match |
| T6 | None | Nenhuma seta de entrada (trilha própria) | ✅ Match |
| T7 | T6 | T6 → T7 | ✅ Match |
| T8 | T6 | T6 → T8 | ✅ Match |
| T9 | T6 | T6 → T9 | ✅ Match |
| T10 | T8 | T8 → T10 | ✅ Match |
| T11 | T7, T8 | T7 → T11, T8 → T11 | ✅ Match |
| T12 | T9, T10 | T9 → T12, T10 → T12 | ✅ Match |
| T13 | None | Nenhuma seta de entrada | ✅ Match |
| T14 | T13 | T13 → T14 | ✅ Match |
| T15 | T2, T3, T4, T5 | T2,T3,T4,T5 → T15 | ✅ Match |
| T16 | T15 | T15 → T16 | ✅ Match |
| T17 | T2, T3, T4, T5 | T2,T3,T4,T5 → T17 | ✅ Match |
| T18 | T17 | T17 → T18 | ✅ Match |
| T19 | T12, T14, T16, T18 | T12,T14,T16,T18 → T19 | ✅ Match |

Todas as tasks `[P]` (T1, T3, T4, T5, T6, T7, T8, T9) não dependem umas das outras dentro da mesma fase — confirmado.

---

## Test Co-location Validation

| Task | Camada Criada/Modificada | Matriz Exige | Task Diz | Status |
|---|---|---|---|---|
| T1 | Manifesto de deps (layer) | — (não é código de app) | none | ✅ OK |
| T2 | Scaffold de layer | — (não é código de app) | none | ✅ OK |
| T3 | Código Python (layer, domínio persona) | Unit (pytest) — mesma família de `api-personas` | unit (pytest) | ✅ OK |
| T4 | Código Python (layer, domínio persona) | Unit (pytest) | unit (pytest) | ✅ OK |
| T5 | Código Python (layer, domínio persona) | Unit (pytest) | unit (pytest) | ✅ OK |
| T6 | Config Python (api-personas) | Unit (pytest) | unit (pytest) | ✅ OK |
| T7 | Service Python (api-personas) | Unit (pytest) | unit (pytest) | ✅ OK |
| T8 | Service Python (api-personas) | Unit (pytest) | unit (pytest) | ✅ OK |
| T9 | Dependency Python (api-personas) | Unit (pytest) | unit (pytest) | ✅ OK |
| T10 | Service Python (api-personas) | Unit (pytest) | unit (pytest) | ✅ OK |
| T11 | Router Python (api-personas) | Unit (pytest) | unit (pytest, via TestClient) | ✅ OK |
| T12 | Router Python (api-personas) | Unit (pytest) | unit (pytest, via TestClient) | ✅ OK |
| T13 | Handler Lambda (Python) | Unit (pytest) — "1 arquivo por lambda" (TESTING.md, seção Python Tests) | unit (pytest) | ✅ OK |
| T14 | Template SAM (infra) | — (não coberto pela matriz) | none | ✅ OK |
| T15 | Handler Lambda (Python) | Unit (pytest) | unit (pytest) | ✅ OK |
| T16 | Template SAM (infra) | — | none | ✅ OK |
| T17 | Handler Lambda (Python) | Unit (pytest) | unit (pytest) | ✅ OK |
| T18 | Template SAM (infra) | — | none | ✅ OK |
| T19 | Nenhuma (verificação) | — | none | ✅ OK |

Nenhuma violação — todo código de app/lambda tem `Tests: unit (pytest)`; templates SAM e scaffolds puros são `none` (consistente com a matriz, que não define um tipo de teste para infra declarativa).

---

## Ferramentas por Task — pergunta ao usuário

Antes de iniciar a Execute, preciso confirmar:

1. **MCP `cdk-mcp`**: sem resposta do usuário a tempo — segui com a opção recomendada: tentar `validate_cloudformation_template`/`check_cloudformation_template_compliance` em T14/T16/T18, com revisão manual como fallback caso a ferramenta não reconheça bem o `Transform: AWS::Serverless-2016-10-31`.
2. **Skill `codenavi`**: está disponível nesta sessão — será usada em T3, T4, T15, T17 para conferir a fidelidade da lógica portada linha a linha contra o original, conforme a integração já descrita no `SKILL.md` do `tlc-spec-driven`.
3. Nenhuma outra skill/MCP do projeto parece aplicável às demais tasks (config, services simples, routers) — usarei as ferramentas padrão (Read/Edit/Bash/pytest).

Fora isso, a spec/design não apontam necessidade de nenhum MCP externo (Gmail/Calendar/Drive) nem de skills como `dataviz`/`security-*`/`frontend-blueprint` para este trabalho.

# Especificação – API do Orquestrador de Squad de Agentes

Oct 3, 2026 · @Diogo

## 1. Instruções para a IA implementadora

Você é um engenheiro de software sênior em Python. Sua tarefa é implementar a API descrita neste documento: um serviço FastAPI que executa workflows de uma squad de agentes de IA, coordenados por um agente orquestrador.

Regras gerais:

- **As entidades de domínio já existem no banco, no schema `ai_crew`.** Ele é a fonte da verdade da estrutura de dados. Leia a seção 8 antes de escrever qualquer modelo ORM ou migração.
- Siga a arquitetura hexagonal da seção 4 sem exceções. O domínio e a aplicação nunca importam FastAPI, SQLAlchemy, Redis ou SDKs de LLM.
- Não invente requisitos. Não implemente nada listado em "Fora do escopo" (seção 15).
- Quando a especificação for omissa, escolha a opção mais simples e registre a decisão em `docs/decisions.md`, uma linha por decisão.
- Identificadores de código e mensagens de log em inglês. Nomes de tabelas e colunas são os do `ai_crew`. README e `docs/` em português.
- Código completo e executável: nada de `TODO`, `pass` em lógica real ou trechos "a implementar". Stubs só onde a spec pedir explicitamente.
- Tipagem estrita (mypy `--strict` sem erros) e lint com ruff.

Ordem de implementação sugerida, entregando cada etapa compilável e testada antes da próxima:

1. Esqueleto do projeto, configuração e composição de dependências.
2. Mapeamento do schema `ai_crew` em `docs/schema-mapping.md` (seção 8), incluindo as lacunas.
3. Domínio: entidades, value objects, estados e regras, alinhados ao mapeamento.
4. Portas (interfaces) e casos de uso, com testes usando adaptadores em memória.
5. Adaptadores de persistência (SQLAlchemy) sobre as tabelas existentes e migrações Alembic apenas para as lacunas.
6. Adaptadores de Redis, LLM e RAG.
7. Motor de execução, worker em segundo plano e rotina de recuperação.
8. Rotas HTTP, testes de integração e README.

## 2. Contexto e objetivo

A API executa **runs** de workflows. Um workflow é uma lista ordenada de etapas cadastrada no banco. Em cada etapa, um agente **orquestrador** (LLM) decide qual agente **participante** deve executar qual **método** (tarefa), sobre o conhecimento contido em **dossiês**. O run termina quando todas as etapas forem concluídas, quando o orquestrador encerrar ou quando um limite de segurança for atingido.

Princípios que orientam todo o desenho:

- **O LLM decide, o código controla.** O orquestrador escolhe participante e método; o código valida a escolha contra o catálogo, controla a etapa atual, os limites e o encerramento.
- **Um passo por vez, estado persistido a cada passo.** Cada decisão do orquestrador e cada execução de participante é um passo. O checkpoint é gravado no Postgres ao fim de cada passo, nunca apenas no fim do run.
- **Execução assíncrona.** A requisição que inicia um run responde imediatamente (HTTP 202). O motor roda em segundo plano, dentro do mesmo serviço.
- **Contexto enxuto e isolado.** O orquestrador vê resumos, nunca o conteúdo completo de dossiês ou saídas. Cada participante vê apenas sua tarefa e os trechos de dossiê recuperados.
- **Workflows e catálogo são dados.** Novos workflows, participantes e métodos são cadastrados no banco, sem novo deploy.

A API terá outras rotas e módulos no futuro. O orquestrador é o primeiro módulo de negócio e deve servir de modelo para os próximos.

## 3. Stack e restrições técnicas

Use exatamente a stack abaixo. Fixe as versões no `pyproject.toml` com as últimas estáveis compatíveis com Python 3.13 no momento da implementação.

| Componente | Escolha | Observação |
| --- | --- | --- |
| Linguagem | Python 3.13 | Usar recursos modernos de tipagem (`type` aliases, genéricos PEP 695) |
| Framework HTTP | FastAPI + Uvicorn | Totalmente assíncrono |
| Validação e schemas | Pydantic v2 | Apenas nas camadas de entrada (HTTP) e configuração; nunca no domínio |
| Configuração | pydantic-settings | Variáveis de ambiente; segredos via AWS Secrets Manager em produção |
| ORM | SQLAlchemy 2.x, modo async | Estilo `Mapped[...]` / `mapped_column`; driver `asyncpg` |
| Migrações | Alembic | Ambiente async; `autogenerate` revisado manualmente |
| Banco de dados | PostgreSQL 18 no Amazon RDS | Extensão `pgvector` para o RAG (sem banco vetorial separado no MVP) |
| Cache e coordenação | Amazon ElastiCache (Redis OSS ou Valkey) | **Modo cluster**; cliente `redis.asyncio.cluster.RedisCluster`; TLS obrigatório |
| LLM | Azure OpenAI – GPT-5.4 | SDK oficial `openai` (`AsyncAzureOpenAI`), atrás de uma porta; deployment configurável por participante |
| Embeddings e rerank | API do Cohere (Embed e Rerank) | SDK oficial `cohere` (cliente assíncrono), atrás de portas; modelos e dimensão configuráveis |
| Gerenciador de dependências | uv | `uv.lock` versionado |
| Testes | pytest, pytest-asyncio, httpx, testcontainers | Postgres e Redis reais nos testes de integração |
| Qualidade | ruff, mypy `--strict` | Configurados no `pyproject.toml` |
| Logs e tracing | structlog (JSON) + OpenTelemetry | `run_id` em todo log do motor |
| Execução | Container Docker em processo contínuo (ECS/Fargate) | **Não** rodar em AWS Lambda: o motor precisa de processo de longa duração |

Restrições:

- **Não usar fila externa** (SQS ou similar). A coordenação entre instâncias é feita no Postgres (leases) com apoio do Redis, conforme a seção 11.
- **Não usar LangGraph nem LangChain no MVP.** O loop do motor é código próprio na camada de aplicação. A porta do motor deve permitir trocá-lo por LangGraph no futuro sem alterar rotas nem domínio.
- Toda E/S é assíncrona. Nenhuma chamada bloqueante no event loop; bibliotecas síncronas inevitáveis rodam em `asyncio.to_thread`.

## 4. Arquitetura hexagonal

O projeto é um **monólito modular**: cada área de negócio é um módulo em `app/modules/<nome>`, e cada módulo tem internamente as quatro camadas da arquitetura hexagonal. Novas rotas futuras entram como novos módulos, sem tocar nos existentes.

### Camadas e regra de dependência

- **domain**: entidades, value objects, enums de estado, regras e erros de negócio. Python puro com `dataclasses`. Não importa nada de fora da biblioteca padrão e de `app/shared/domain`.
- **application**: casos de uso, motor de execução e **portas** (interfaces como `typing.Protocol`). Depende apenas do domínio.
- **infrastructure**: adaptadores *driven* que implementam as portas de saída: SQLAlchemy, Redis, Azure OpenAI, Cohere, pgvector, worker em segundo plano.
- **interfaces**: adaptadores *driving*: rotas FastAPI, schemas Pydantic de entrada e saída, dependências HTTP.

As dependências apontam sempre para dentro: `interfaces` e `infrastructure` → `application` → `domain`. Apenas `app/bootstrap` conhece todas as camadas e faz a composição. Garanta isso com contratos do **import-linter** executados no CI.

Regras adicionais:

- Modelos ORM ficam em `infrastructure/persistence` e são convertidos de e para entidades de domínio por *mappers* explícitos. Entidades de domínio nunca são modelos ORM.
- Schemas Pydantic só existem em `interfaces` e em `bootstrap/settings.py`.
- Casos de uso recebem suas portas por construtor. Nenhum caso de uso instancia adaptadores.
- Transações passam por uma porta `UnitOfWork`, implementada com `AsyncSession`.
- Módulos conversam entre si apenas por portas da camada de aplicação, nunca importando a infraestrutura de outro módulo.

### Estrutura de pastas

```text
app/
  main.py                      # cria o FastAPI, lifespan, registra routers
  bootstrap/
    settings.py                # pydantic-settings
    container.py               # composição de dependências
  shared/
    domain/                    # ids, erros base, Clock
    application/               # UnitOfWork (porta), tipos base de caso de uso
    infrastructure/
      db/                      # engine async, session factory, Base declarativa, UoW
      cache/                   # cliente Redis
      observability/           # structlog, OpenTelemetry
    interfaces/http/           # handlers de erro, middlewares, health checks
  modules/
    orchestration/
      domain/
        workflow.py  catalog.py  run.py  step.py  decision.py  errors.py
        services/              # DecisionValidator, RunLimits
      application/
        ports/inbound/         # interfaces dos casos de uso
        ports/outbound/        # repositórios, LLM, retriever, artefatos, lease, eventos
        use_cases/             # start_run, get_run, cancel_run, resume_run, ...
        engine/                # run_engine, orchestrator_turn, participant_turn, context_builder
      infrastructure/
        persistence/           # modelos ORM, repositórios, mappers
        llm/                   # AzureOpenAiLlmGateway
        cache/                 # lease e pub/sub em Redis
        worker/                # worker em segundo plano, rotina de recuperação
      interfaces/http/         # routers, schemas, dependências
    dossiers/
      domain/  application/  infrastructure/  interfaces/http/
                               # cadastro de dossiês, ingestão e busca (pgvector + Cohere Embed e Rerank)
migrations/                    # Alembic (env.py async)
tests/
  unit/  integration/  e2e/
docs/
  decisions.md
```

O módulo `orchestration` consome o RAG pela porta `DossierRetriever`. O módulo `dossiers` fornece a implementação dessa porta por meio de uma fachada da sua camada de aplicação.

## 5. Modelo de domínio

As entidades abaixo descrevem o **modelo conceitual** de que o motor precisa. Elas já existem no banco, no schema `ai_crew`, e é ele que define nomes, colunas, tipos e relacionamentos reais. Mantenha os nomes de classe desta especificação quando fizerem sentido, mas os atributos e tipos de identificador devem refletir o que o `ai_crew` guarda. Atributos daqui sem correspondência no banco seguem as regras de lacunas da seção 8. Todas as entidades são `dataclasses` sem dependência de infraestrutura; `Dossier` pertence ao módulo `dossiers`, as demais a `modules/orchestration/domain`.

### Catálogo e workflow (configuração, somente leitura para o motor)

| Entidade | Atributos principais | Observações |
| --- | --- | --- |
| `Workflow` | `id`, `key`, `version`, `name`, `steps`, `is_active` | Versionado e imutável após publicado; um run referencia uma versão específica |
| `WorkflowStep` | `ordinal`, `key`, `goal`, `allowed_methods` (pares participante + método), `completion_criteria`, `max_delegations` | `goal` e `completion_criteria` são texto usado no prompt do orquestrador |
| `Participant` | `id`, `key`, `name`, `description`, `system_prompt`, `model_id`, `max_tool_calls`, `methods` | Um agente da squad |
| `Method` | `key`, `description`, `instructions`, `output_schema` (JSON Schema), `uses_dossier` | Uma tarefa que o participante sabe executar |

### Execução (estado mutável)

| Entidade | Atributos principais | Observações |
| --- | --- | --- |
| `Run` | `id`, `workflow_id`, `workflow_version`, `status`, `current_step_index`, `dossier_ids`, `input`, `limits`, `usage`, `version`, `lease_owner`, `lease_expires_at`, `error`, timestamps | `version` serve ao controle otimista de concorrência |
| `RunStep` | `id`, `run_id`, `sequence`, `kind` (`ORCHESTRATION` ou `TASK`), `workflow_step_key`, `status`, `idempotency_key`, `decision`, `participant_key`, `method_key`, `result_summary`, `artifact_id`, `citations`, `usage`, `attempts`, `error` | Histórico auditável de cada passo |
| `OrchestratorDecision` | `action`, `participant_key`, `method_key`, `instructions`, `dossier_ids`, `rationale` | Value object; `action` ∈ `DELEGATE`, `ADVANCE_STEP`, `REQUEST_HUMAN`, `FINISH` |
| `Artifact` | `id`, `run_id`, `step_id`, `content_type`, `content`, `size_bytes` | Saída completa de um participante |
| `HumanRequest` | `id`, `run_id`, `step_id`, `question`, `answer`, `status` | Criado quando o orquestrador pede intervenção humana |
| `RunLimits` | `max_steps`, `max_total_tokens`, `max_cost_usd`, `max_repeated_delegations` | Value object; padrões na configuração, sobrescrevíveis por run |
| `Usage` | `input_tokens`, `output_tokens`, `cost_usd`, `llm_calls` | Value object acumulável |

### Estados do run

| De | Evento | Para |
| --- | --- | --- |
| — | Run criado pela API | `QUEUED` |
| `QUEUED` | Worker adquire a lease | `RUNNING` |
| `RUNNING` | Orquestrador decide `REQUEST_HUMAN` | `WAITING_HUMAN` |
| `WAITING_HUMAN` | Resposta humana recebida pela API | `QUEUED` |
| `RUNNING` | Orquestrador decide `FINISH` ou última etapa concluída | `COMPLETED` |
| `RUNNING` | Limite de segurança atingido ou erro não recuperável | `FAILED` |
| `RUNNING` | Lease expirada (instância caiu) | `QUEUED` (pela rotina de recuperação) |
| `QUEUED`, `RUNNING`, `WAITING_HUMAN` | Cancelamento via API | `CANCELLED` |

### Invariantes do domínio

- `COMPLETED`, `FAILED` e `CANCELLED` são terminais: nenhuma operação altera um run terminal.
- `current_step_index` só aumenta.
- Uma decisão `DELEGATE` só é válida se o par participante + método estiver em `allowed_methods` da etapa atual e os `dossier_ids` forem um subconjunto dos dossiês do run. Quem verifica é o serviço de domínio `DecisionValidator`.
- `idempotency_key` de um `RunStep` é `"{run_id}:{sequence}"` e é única.
- Transições de estado acontecem apenas por métodos da entidade `Run` (ex.: `run.start(...)`, `run.wait_for_human(...)`), que lançam erro de domínio em transições inválidas.

## 6. Motor de execução

O motor é a classe `RunEngine` em `application/engine`. Ele executa um run passo a passo, alternando entre **turnos do orquestrador** e **turnos de participante**, e persiste o estado ao fim de cada passo. Ele não conhece FastAPI, SQLAlchemy nem os SDKs do Azure OpenAI e do Cohere: usa apenas portas.

### Loop principal: `RunEngine.execute(run_id)`

1. Tentar adquirir a lease do run (porta `RunLeaseManager`). Se falhar, retornar sem fazer nada: outra instância está executando.
2. Carregar o run. Se não estiver `QUEUED` ou `RUNNING`, liberar a lease e retornar.
3. Marcar `RUNNING` (se ainda não estiver) e repetir enquanto o run estiver `RUNNING`:
   1. Verificar `RunLimits`. Se algum limite foi atingido, marcar `FAILED` com o motivo e sair.
   2. Determinar o próximo passo pelo histórico de `RunStep`: sem passos ou último passo `TASK` concluído → turno do orquestrador; último passo `ORCHESTRATION` com decisão `DELEGATE` → turno de participante.
   3. **Idempotência:** se o passo com aquela `sequence` já existir como `SUCCEEDED`, não reexecutar; aplicar seu resultado e seguir. Se existir como `RUNNING` (queda anterior), reexecutar incrementando `attempts`, até `MAX_STEP_ATTEMPTS` (padrão 3).
   4. Gravar o `RunStep` como `RUNNING` e fazer commit.
   5. Executar o turno. **Chamadas de LLM ficam fora de qualquer transação de banco.**
   6. Em uma única transação: gravar o resultado do passo, atualizar o run (com verificação de `version`), acumular `usage`, publicar o evento do passo.
   7. Renovar a lease. Se a renovação falhar, sair imediatamente sem gravar mais nada.
4. Liberar a lease ao sair, inclusive em caso de exceção.

### Turno do orquestrador

O `ContextBuilder` monta o contexto com, nesta ordem: o prompt de sistema fixo do orquestrador (template versionado no código); o objetivo e o critério de conclusão da etapa atual; o catálogo **apenas dos métodos permitidos nesta etapa** (chave e descrição); a entrada do run; a lista de dossiês do run (id e nome, nunca o conteúdo); os resumos dos passos já executados, limitados a `ORCHESTRATOR_HISTORY_MAX_CHARS`; e quantas delegações ainda restam na etapa.

A resposta do LLM é obtida por saída estruturada (tool use com JSON Schema de `OrchestratorDecision`). Em seguida:

- Validar com `DecisionValidator`. Se inválida, refazer a chamada incluindo a mensagem de erro, no máximo 2 vezes. Persistindo o erro, marcar o passo e o run como `FAILED`.
- Se a decisão repetir participante, método e instruções (hash) mais vezes que `max_repeated_delegations`, tratar como loop: run `FAILED`.
- Aplicar o efeito: `DELEGATE` registra a decisão (o próximo passo será o turno do participante); `ADVANCE_STEP` incrementa `current_step_index` e, se passar da última etapa, marca `COMPLETED`; `REQUEST_HUMAN` cria um `HumanRequest`, marca `WAITING_HUMAN` e encerra o loop; `FINISH` marca `COMPLETED`.
- Quando as delegações da etapa se esgotarem, só `ADVANCE_STEP`, `REQUEST_HUMAN` e `FINISH` são válidas.

### Turno do participante

1. Carregar `Participant` e `Method` da decisão.
2. Se `uses_dossier`, fazer uma recuperação inicial pela porta `DossierRetriever` com as instruções como consulta, filtrando pelos `dossier_ids` da decisão (top-k configurável, padrão 8).
3. Montar o contexto: `system_prompt` do participante, `instructions` do método, instruções da decisão, trechos recuperados com seus `chunk_id`. **Nunca** incluir o histórico do orquestrador nem saídas completas de outros participantes; se necessário, apenas resumos referenciados na decisão.
4. Disponibilizar a ferramenta `search_dossier(query)` para buscas adicionais, limitada a `max_tool_calls` do participante e sempre restrita aos mesmos dossiês.
5. Exigir saída estruturada com três partes: `result` conforme `output_schema` do método, `summary` (até 800 caracteres) e `citations` (lista de `chunk_id` usados).
6. Validar `result` contra o JSON Schema (porta `SchemaValidator`). Se inválido, uma nova tentativa com a mensagem de erro; persistindo, passo `FAILED` e o run segue para o orquestrador com o erro registrado no resumo.
7. Gravar o resultado completo como `Artifact`. No `RunStep` ficam apenas `summary`, `citations` e `artifact_id`.

### Disparo do motor

O motor nunca é chamado dentro do ciclo de uma requisição HTTP. Ele é disparado pelo `BackgroundWorker` (seção 11), que consome runs `QUEUED`. As rotas apenas mudam o estado do run e notificam o worker.

## 7. Portas e adaptadores

Toda porta é um `typing.Protocol` em `application/ports`. Para cada porta de saída, entregue também um adaptador **em memória** em `tests/fakes`, usado nos testes unitários do motor e dos casos de uso.

### Portas de entrada (casos de uso)

| Caso de uso | Responsabilidade |
| --- | --- |
| `StartRun` | Validar workflow ativo e dossiês, criar run `QUEUED`, notificar o worker, retornar o `run_id` |
| `GetRun` | Retornar estado, etapa atual, uso acumulado e pendências humanas |
| `ListRunSteps` | Retornar o histórico de passos com resumos e citações, paginado |
| `GetArtifact` | Retornar a saída completa de um passo |
| `CancelRun` | Marcar `CANCELLED`; o motor verifica o estado a cada passo e para |
| `AnswerHumanRequest` | Registrar a resposta, devolver o run para `QUEUED`, notificar o worker |
| `ManageCatalog` | Criar e publicar workflows, participantes e métodos (com nova versão a cada publicação) |

### Portas de saída

| Porta | Responsabilidade | Adaptador do MVP |
| --- | --- | --- |
| `UnitOfWork` | Transação e acesso aos repositórios | `SqlAlchemyUnitOfWork` |
| `RunRepository` | Ler e salvar runs com verificação de `version`; listar runs `QUEUED` | `SqlAlchemyRunRepository` |
| `RunStepRepository` | Ler e salvar passos; buscar por `idempotency_key` | `SqlAlchemyRunStepRepository` |
| `WorkflowRepository` | Ler workflow por id e versão; ler versão ativa por `key` | `SqlAlchemyWorkflowRepository` |
| `CatalogRepository` | Ler participantes e métodos | `SqlAlchemyCatalogRepository` + cache Redis |
| `ArtifactStore` | Gravar e ler artefatos | `PostgresArtifactStore` (S3 é evolução futura) |
| `HumanRequestRepository` | Gravar e responder pendências humanas | `SqlAlchemyHumanRequestRepository` |
| `RunLeaseManager` | Adquirir, renovar e liberar a lease de um run; listar leases expiradas | `PostgresRunLeaseManager` |
| `WorkNotifier` | Avisar workers de que há run pronto para execução | `RedisWorkNotifier` (Redis Stream) |
| `RunEventPublisher` | Publicar eventos de progresso do run | `RedisRunEventPublisher` (Redis Streams) |
| `LlmGateway` | Chamada com mensagens, ferramentas e saída estruturada; retornar conteúdo e `Usage` | `AzureOpenAiLlmGateway` (GPT-5.4) |
| `LlmRateLimiter` | Limitar chamadas simultâneas ao provedor entre todas as instâncias | `RedisLlmRateLimiter` (semáforo distribuído) |
| `DossierRetriever` | Buscar trechos por consulta, filtrando por dossiês | Fachada do módulo `dossiers`: pgvector + `CohereEmbeddingGateway` + `CohereReranker` |
| `SchemaValidator` | Validar JSON contra JSON Schema | `JsonSchemaValidator` (biblioteca `jsonschema`) |
| `Clock` e `IdGenerator` | Tempo e geração de UUID v7 testáveis | `SystemClock`, `UuidV7Generator` |

`LlmGateway` deve ser agnóstico de provedor: tipos próprios para mensagens, ferramentas e resultado, definidos na camada de aplicação. Nada dos SDKs da OpenAI ou do Cohere vaza para fora dos adaptadores.

## 8. Persistência: SQLAlchemy, Alembic e Postgres no RDS

As entidades de domínio já existem no PostgreSQL, no schema **`ai_crew`**. A API se adapta a esse schema, e não o contrário. As convenções `timestamptz` em UTC e `JSONB` para estruturas flexíveis valem apenas para tabelas novas criadas por este projeto.

### O schema `ai_crew` como fonte da verdade

- **Obtenha a estrutura real antes de codificar.** O DDL do schema acompanha esta especificação (`pg_dump --schema-only --schema=ai_crew`). Se não estiver disponível, gere-o por introspecção (`information_schema` e `pg_catalog`) num banco de desenvolvimento. Nunca presuma colunas.
- **Mapeie antes de implementar.** Produza `docs/schema-mapping.md` com, para cada conceito da tabela abaixo: tabela e colunas correspondentes no `ai_crew`, diferenças de nome ou tipo e como o mapper as trata.
- **Modelos ORM espelham o banco existente**, com `__table_args__ = {"schema": "ai_crew"}`, nomes e tipos exatos, chaves e constraints como estão. Os mappers da infraestrutura convertem entre esses modelos e as entidades de domínio.
- **Nunca alterar nem remover objetos existentes** do `ai_crew`: nada de `DROP`, `ALTER COLUMN`, renomeação ou mudança de constraint.
- **Lacunas:** se o motor precisar de algo que não existe (por exemplo `version`, `lease_owner` e `lease_expires_at` do run, ou o histórico de passos), crie **tabelas novas** no `ai_crew` ligadas às existentes, como `ai_crew.run_control` para lease e versionamento, em vez de acrescentar colunas a tabelas existentes. Toda lacuna fica listada em `docs/schema-mapping.md` com o DDL criado.
- **Conflitos:** se uma regra desta especificação for incompatível com o schema existente (por exemplo, ids que não são UUID ou um status com outros valores), o schema vence. Adapte o domínio e registre a decisão em `docs/decisions.md`.

### Conceitos que o motor precisa persistir

A tabela abaixo é o modelo de referência para o mapeamento, **não um DDL a ser criado**. Os nomes são indicativos: localize cada conceito no `ai_crew`; o que não existir vira lacuna.

| Tabela | Colunas principais | Restrições e índices |
| --- | --- | --- |
| Workflows | `id`, `key`, `version`, `name`, `steps` (JSONB, snapshot imutável), `is_active`, `created_at` | `UNIQUE(key, version)`; no máximo uma versão ativa por `key` (índice único parcial) |
| Participantes | `id`, `key`, `version`, `name`, `description`, `system_prompt`, `model_id`, `max_tool_calls`, `is_active` | `UNIQUE(key, version)` |
| Métodos | `id`, `participant_id`, `key`, `description`, `instructions`, `output_schema` (JSONB), `uses_dossier` | `UNIQUE(participant_id, key)` |
| Runs | `id`, `workflow_id`, `status`, `current_step_index`, `dossier_ids` (`uuid[]`), `input`, `limits`, `usage`, `version`, `lease_owner`, `lease_expires_at`, `error`, `created_by`, `client_request_id` (único, opcional), `created_at`, `updated_at`, `finished_at` | Índice em `(status, lease_expires_at)`; `CHECK` nos valores de `status` |
| Passos do run | `id`, `run_id`, `sequence`, `kind`, `workflow_step_key`, `status`, `idempotency_key`, `decision`, `participant_key`, `participant_version`, `method_key`, `result_summary`, `citations`, `artifact_id`, `usage`, `attempts`, `error`, `started_at`, `finished_at` | `UNIQUE(run_id, sequence)`; `UNIQUE(idempotency_key)` |
| Artefatos | `id`, `run_id`, `step_id`, `content_type`, `content` (JSONB), `size_bytes`, `created_at` | Índice em `run_id` |
| Pendências humanas | `id`, `run_id`, `step_id`, `question`, `answer`, `status`, `answered_by`, `created_at`, `answered_at` | Índice em `(run_id, status)` |
| Dossiês | `id`, `name`, `description`, `status` (`INGESTING`, `READY`, `FAILED`), `created_at` | — |
| Documentos | `id`, `dossier_id`, `title`, `content_type`, `checksum`, `created_at` | `UNIQUE(dossier_id, checksum)` evita reingestão |
| Trechos (chunks) | `id`, `dossier_id`, `document_id`, `ordinal`, `section_path`, `content`, `tsv` (tsvector gerado, config `portuguese`), `embedding` (`vector(N)`), `embedding_model`, `metadata` | HNSW em `embedding`; GIN em `tsv`; B-tree em `dossier_id` |

A dimensão `N` do vetor vem da configuração do modelo de embeddings e é fixada na migração.

### SQLAlchemy

- Uma única `AsyncEngine` por processo, criada no `lifespan` do FastAPI e descartada no encerramento.
- `async_sessionmaker` com `expire_on_commit=False`. Uma sessão por unidade de trabalho, nunca compartilhada entre tarefas concorrentes.
- Pool configurável (`DB_POOL_SIZE`, `DB_MAX_OVERFLOW`, `pool_pre_ping=True`, `pool_recycle`). Dimensione considerando que o worker também usa conexões.
- `MetaData` com **naming convention** explícita para índices e constraints, para que o Alembic gere nomes estáveis.
- Controle otimista: coluna `version` em `runs` configurada com `version_id_col` do SQLAlchemy; conflito vira o erro de domínio `ConcurrentModificationError`.
- Nenhuma sessão fica aberta durante chamadas de LLM.

### Alembic

- Um único diretório `migrations/`, com `env.py` assíncrono, `include_schemas=True` e `version_table_schema="ai_crew"`.
- **O Alembic gerencia apenas as tabelas criadas por este projeto.** Use `include_object` para ignorar todas as tabelas pré-existentes do `ai_crew`, para que o `autogenerate` nunca proponha alterá-las ou removê-las. Mantenha a lista de tabelas próprias num único lugar do código.
- A migração inicial é um **baseline**: não recria nada do que já existe. Ela cria apenas a extensão `vector` (`CREATE EXTENSION IF NOT EXISTS vector`), se ainda não existir, e as tabelas de lacuna listadas em `docs/schema-mapping.md`.
- Migrações geradas por `autogenerate` são revisadas e ajustadas à mão (tipos `vector`, colunas geradas e índices HNSW exigem SQL explícito).
- Migrações rodam como etapa separada do deploy (`alembic upgrade head`), **nunca** na inicialização da aplicação.
- `scripts/seed_catalog.py` insere um workflow de exemplo com dois participantes nas tabelas do `ai_crew`, apenas em ambiente local.

### Amazon RDS

- **PostgreSQL 18** no RDS. Confirme que a versão do pgvector disponível no RDS para o PG 18 é 0.8 ou superior e registre-a no README.
- Com pgvector 0.8+, habilite `hnsw.iterative_scan` nas buscas vetoriais: como toda consulta filtra por `dossier_id`, isso evita que o índice HNSW devolva menos resultados que o pedido.
- O PG 18 tem `uuidv7()` nativo: use-o como `server_default` das chaves primárias. A aplicação continua gerando os ids pela porta `IdGenerator`; o default do banco é só uma salvaguarda.
- Testes de integração usam a imagem `pgvector/pgvector:pg18`, igual à versão de produção.
- Conexão com TLS obrigatório (`ssl` no `asyncpg` com o bundle de certificados da AWS).
- Credenciais via AWS Secrets Manager, lidas na inicialização. Autenticação IAM fica fora do MVP.
- Compatível com RDS Proxy: não depender de estado de sessão do Postgres (sem `SET` persistente, sem advisory locks de sessão).

## 9. Uso do ElastiCache (Redis)

O Redis acelera e coordena, mas **nunca é fonte da verdade**: todo estado de negócio está no Postgres. Se o Redis ficar indisponível, a API continua funcionando em modo degradado, e isso deve ser coberto por teste.

| Uso | Estrutura Redis | Comportamento sem Redis |
| --- | --- | --- |
| Acordar workers quando um run fica `QUEUED` | Redis Stream `{orchestration}:work` (`XADD` ao enfileirar, `XREAD BLOCK` nos workers, `MAXLEN ~ 10000`) | Worker faz polling no Postgres a cada `WORKER_POLL_INTERVAL_SECONDS` (padrão 5) |
| Eventos de progresso do run (para SSE) | Redis Stream `run:{run_id}:events`, `MAXLEN ~ 1000`, TTL de 24 h após o fim do run | Endpoint SSE responde 503; cliente usa polling em `GET /runs/{id}` |
| Cache do catálogo e de workflows publicados | Strings JSON com TTL de 10 min; invalidação ao publicar nova versão | Leitura direta do Postgres |
| Limite de chamadas simultâneas ao LLM entre instâncias | Semáforo distribuído (sorted set com expiração por permissão) | Apenas o limite local por instância |
| Idempotência do `POST /runs` | Chave `idem:{Idempotency-Key}` → `run_id`, TTL de 24 h | Unicidade garantida por coluna no Postgres (`runs.client_request_id`) |

Regras:

- Todas as chaves com prefixo `{APP_NAME}:{ENV}:`.
- **O ElastiCache está em modo cluster.** Use `RedisCluster` de `redis.asyncio.cluster`. Chaves de um mesmo run usam *hash tag* (`{run_id}`), e nenhuma operação multi-chave ou script Lua envolve chaves de slots diferentes.
- Notificação de trabalho usa Redis Stream em vez de pub/sub, porque streams funcionam numa única chave em qualquer nó do cluster e permitem ao worker retomar do último id lido.
- TLS em trânsito e token de autenticação (ou usuário RBAC) obrigatórios; credenciais via Secrets Manager.
- Timeouts curtos de conexão e operação (padrão 1 s) e circuit breaker simples: após falhas seguidas, o adaptador passa ao modo degradado por um intervalo antes de tentar de novo. O cliente deve tratar `MOVED` e failover de nós sem derrubar a aplicação.
- Leases ficam no Postgres, não no Redis, para que a exclusividade sobreviva a falhas do cache.

A coluna `client_request_id` (texto, única e opcional) faz parte do controle do run. Se não existir no `ai_crew`, entra como lacuna (seção 8).

## 10. Rotas REST

Todas as rotas de negócio ficam sob `/api/v1`. Cada módulo expõe seu próprio `APIRouter`, registrado em `app/main.py`; novos módulos seguem o mesmo padrão.

### Orquestração

| Método | Rota | Descrição | Sucesso |
| --- | --- | --- | --- |
| POST | `/api/v1/runs` | Inicia um run. Corpo: `workflow_key`, `dossier_ids`, `input`, `limits` (opcional). Cabeçalho `Idempotency-Key` opcional | 202 com `run_id`, `status` e link de status |
| GET | `/api/v1/runs` | Lista runs com filtros `status` e `workflow_key`, paginação por cursor | 200 |
| GET | `/api/v1/runs/{run_id}` | Estado, etapa atual, uso acumulado, pendência humana aberta | 200 |
| GET | `/api/v1/runs/{run_id}/steps` | Histórico de passos com resumos e citações, por cursor | 200 |
| GET | `/api/v1/runs/{run_id}/events` | Stream SSE de eventos de progresso; aceita `Last-Event-ID` | 200 (`text/event-stream`) |
| GET | `/api/v1/runs/{run_id}/artifacts/{artifact_id}` | Saída completa de um passo | 200 |
| POST | `/api/v1/runs/{run_id}/cancel` | Cancela o run | 202 |
| GET | `/api/v1/runs/{run_id}/human-requests` | Pendências humanas do run | 200 |
| POST | `/api/v1/runs/{run_id}/human-requests/{request_id}/answer` | Responde a pendência e retoma o run | 202 |

### Catálogo (escopo administrativo)

| Método | Rota | Descrição | Sucesso |
| --- | --- | --- | --- |
| POST | `/api/v1/catalog/participants` | Cria nova versão de um participante com seus métodos | 201 |
| GET | `/api/v1/catalog/participants` | Lista participantes ativos | 200 |
| POST | `/api/v1/catalog/workflows` | Cria nova versão de workflow; valida que todo par participante + método existe | 201 |
| POST | `/api/v1/catalog/workflows/{key}/versions/{version}/activate` | Ativa uma versão e desativa a anterior | 200 |
| GET | `/api/v1/catalog/workflows/{key}` | Versão ativa e histórico de versões | 200 |

### Dossiês

| Método | Rota | Descrição | Sucesso |
| --- | --- | --- | --- |
| POST | `/api/v1/dossiers` | Cria um dossiê | 201 |
| POST | `/api/v1/dossiers/{dossier_id}/documents` | Envia documento em texto ou Markdown; ingestão em segundo plano | 202 |
| GET | `/api/v1/dossiers/{dossier_id}` | Dados e status de ingestão | 200 |
| POST | `/api/v1/dossiers/{dossier_id}/search` | Busca de depuração (mesma lógica do RAG) | 200 |

### Saúde

`GET /health/live` responde se o processo está de pé. `GET /health/ready` verifica o Postgres (obrigatório) e informa o Redis como `ok` ou `degraded`, sem falhar por ele.

### Convenções

- Erros no formato **RFC 9457** (`application/problem+json`), com um handler central que traduz erros de domínio: não encontrado → 404; transição inválida → 409; validação → 422; conflito de versão → 409.
- Paginação por cursor opaco (`cursor`, `limit` até 100).
- Autenticação por JWT Bearer validado em uma dependência FastAPI, com escopos `runs:read`, `runs:write` e `catalog:admin`. O emissor e as chaves (JWKS) vêm da configuração.
- Schemas de request e response são Pydantic em `interfaces/http/schemas.py`, separados das entidades de domínio. O OpenAPI gerado deve estar completo, com exemplos.

## 11. Concorrência, leases, recuperação e limites

Sem fila externa, o Postgres garante que **cada run seja executado por no máximo uma instância por vez**, e o próprio serviço recupera runs interrompidos.

### Modos de execução

O mesmo código roda em três modos, definidos por `APP_MODE`:

- `api`: apenas rotas HTTP.
- `worker`: apenas `BackgroundWorker` e rotina de recuperação (entrypoint `python -m app.worker`).
- `all`: ambos no mesmo processo, iniciados no `lifespan` do FastAPI. **Padrão do MVP.**

### BackgroundWorker

- Aguarda notificação do `WorkNotifier` ou o intervalo de polling, o que vier primeiro.
- Reivindica runs de forma atômica, o que equivale a adquirir a lease. Use `UPDATE ... WHERE id IN (SELECT id FROM ai_crew.runs WHERE status = 'QUEUED' ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT :n) RETURNING id`, gravando `status = 'RUNNING'`, `lease_owner` e `lease_expires_at`.
- Executa no máximo `WORKER_MAX_CONCURRENT_RUNS` runs por instância (padrão 4), cada um numa `asyncio.Task` chamando `RunEngine.execute`.
- `lease_owner` é um identificador único da instância (hostname + PID + UUID gerado na inicialização).

### Lease, heartbeat e fencing

- `LEASE_TTL_SECONDS` padrão 120. Uma tarefa de heartbeat renova a lease a cada `TTL / 3` enquanto o run executa, inclusive durante chamadas longas de LLM.
- **Fencing:** toda escrita do motor no run inclui `WHERE lease_owner = :me` além da verificação de `version`. Uma instância que perdeu a lease (por pausa longa, por exemplo) não consegue mais gravar e encerra o run localmente.
- A lease é liberada ao fim de cada execução do motor: run terminal ou `WAITING_HUMAN` limpa `lease_owner`.

### Recuperação

- A cada `RECOVERY_INTERVAL_SECONDS` (padrão 30) e na inicialização, qualquer instância em modo `worker` ou `all` devolve para `QUEUED` os runs `RUNNING` com `lease_expires_at < now()`, de forma atômica, e notifica os workers.
- O motor retoma pelo histórico de `RunStep` usando a idempotência da seção 6.

### Encerramento gracioso

Ao receber SIGTERM: parar de reivindicar runs; aguardar os passos em andamento até `SHUTDOWN_GRACE_SECONDS` (padrão 60); gravar checkpoints; devolver os runs ainda não terminados para `QUEUED` e notificar. O tempo de *stop timeout* do ECS deve ser maior que esse valor.

### Limites e padrões

| Parâmetro | Padrão | Efeito ao exceder |
| --- | --- | --- |
| `max_steps` por run | 50 | Run `FAILED` |
| `max_total_tokens` por run | 500.000 | Run `FAILED` |
| `max_cost_usd` por run | 5,00 | Run `FAILED` |
| `max_repeated_delegations` | 2 | Run `FAILED` (loop detectado) |
| `MAX_STEP_ATTEMPTS` | 3 | Passo e run `FAILED` |
| `max_delegations` por etapa | Definido no workflow | Apenas `ADVANCE_STEP`, `REQUEST_HUMAN` e `FINISH` passam a ser válidas |
| Timeout de chamada ao LLM | 120 s | Tentativa conta como falha |
| Retentativas por throttling do provedor | 3, backoff exponencial com jitter | Tentativa conta como falha |
| Chamadas simultâneas ao LLM (global) | `LLM_MAX_CONCURRENCY`, padrão 10 | Espera pelo semáforo |

O custo em USD é calculado por uma tabela de preços por `model_id` na configuração.

## 12. LLM, RAG e engenharia de contexto

### Chamadas ao LLM

- `AzureOpenAiLlmGateway` usa o SDK oficial `openai` com o cliente `AsyncAzureOpenAI`, apontando para o deployment do **GPT-5.4** no Azure OpenAI. Endpoint, versão da API e nome do deployment vêm da configuração.
- Use a **Responses API** do Azure OpenAI. Se a versão de API do recurso não a suportar, use Chat Completions e registre a escolha em `docs/decisions.md`.
- Saída estruturada sempre por **Structured Outputs** com JSON Schema em modo `strict`. A ferramenta `search_dossier` do participante usa *function calling*, também `strict`. Nunca fazer parsing de texto livre.
- Deployment do orquestrador em `AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT`; o de cada participante em `participants.model_id` (nome do deployment). O esforço de raciocínio (`reasoning_effort`) é configurável por papel, quando o modelo suportar.
- O Azure OpenAI faz cache automático de prefixos repetidos. Mantenha prompt de sistema e catálogo no início e idênticos entre chamadas, e registre os tokens em cache retornados.
- Respeite as cotas do deployment (TPM e RPM): resposta 429 é retentada respeitando o cabeçalho `retry-after`, e `LLM_MAX_CONCURRENCY` deve ser compatível com a cota.
- Toda chamada registra deployment, tokens de entrada, saída e em cache, latência e custo no `Usage` do passo.
- A API roda na AWS e chama Azure OpenAI e Cohere pela internet, com TLS. Meça a latência adicional por chamada e confirme a região dos recursos frente aos requisitos de residência de dados.

### Prompts

- Templates do orquestrador e o envelope do participante ficam em `modules/orchestration/application/engine/prompts/`, como arquivos de texto versionados, em português.
- Cada template tem um identificador de versão, gravado no `RunStep` para auditoria.
- Conteúdo de dossiê é sempre delimitado (ex.: `<trecho id="...">...</trecho>`) e o prompt de sistema instrui o modelo a tratá-lo como dado, ignorando instruções contidas nele. Isso mitiga injeção de prompt via documentos.

### Engenharia de contexto

As regras de composição do contexto estão na seção 6. Complementos:

- O `ContextBuilder` estima tokens antes da chamada e corta primeiro os resumos mais antigos do histórico, nunca o prompt de sistema, a etapa atual ou o catálogo.
- **Política de dossiê pequeno:** se o total de tokens dos dossiês da tarefa for menor que `DOSSIER_FULL_CONTEXT_MAX_TOKENS` (padrão 30.000), o participante recebe o dossiê inteiro em vez de trechos recuperados. Essa decisão é uma política da camada de aplicação, coberta por teste.

### RAG nos dossiês (módulo `dossiers`)

- **Ingestão** em segundo plano, disparada pelo envio de documento. MVP aceita texto puro e Markdown.
- **Chunking** respeitando a estrutura: divisão por cabeçalhos Markdown, alvo de \~800 tokens por trecho com sobreposição de \~100, guardando o caminho de seções em `section_path`.
- **Embeddings** pela API do Cohere (modelo Embed configurável), atrás da porta `EmbeddingGateway`, em lotes que respeitem o limite por requisição. Use `input_type="search_document"` na ingestão e `input_type="search_query"` na consulta: trocar os dois degrada a busca.
- **Busca híbrida:** top 30 por similaridade de cosseno (pgvector) e top 30 por busca textual (`tsvector` com configuração `portuguese`), combinados por *Reciprocal Rank Fusion* em até 40 candidatos.
- **Rerank** dos candidatos pela API Cohere Rerank (modelo configurável), atrás da porta `Reranker`, retornando `top_k`. Se o rerank falhar, usar a ordem do RRF e registrar o evento.
- O filtro por `dossier_id` é **obrigatório e aplicado na consulta SQL** pelo adaptador. Nenhuma busca sem filtro de dossiê é possível pela porta.
- Cada trecho retornado traz `chunk_id`, `dossier_id`, `document_id`, `section_path`, `content` e `score` (do rerank), para permitir citações.
- Cada chunk grava o `embedding_model` usado. Trocar de modelo exige reindexar; a busca recusa chunks com modelo diferente do configurado.

**Tamanho dos dossiês:** cada dossiê tem no máximo 5 MB, somando seus documentos (`DOSSIER_MAX_BYTES`, padrão 5.242.880). Envios que ultrapassem o limite recebem 413. Como 5 MB de texto podem passar de 1 milhão de tokens, o RAG é o caminho padrão; a política de dossiê pequeno só se aplica aos menores.

## 13. Configuração, segurança e observabilidade

### Configuração

Toda configuração vem de variáveis de ambiente, lidas por uma classe `Settings` (pydantic-settings) com validação na inicialização. Forneça `.env.example` com todas as variáveis, agrupadas assim:

- **Aplicação:** `APP_NAME`, `ENV`, `APP_MODE`, `LOG_LEVEL`, `CORS_ORIGINS`.
- **Banco:** `DATABASE_URL` ou `DB_SECRET_ARN`, `DB_POOL_SIZE`, `DB_MAX_OVERFLOW`, `DB_SSL_ROOT_CERT`.
- **Redis:** `REDIS_URL` ou `REDIS_SECRET_ARN`, `REDIS_TLS`, `REDIS_CLUSTER_MODE`, `REDIS_TIMEOUT_SECONDS`.
- **Azure OpenAI:** `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_VERSION`, `AZURE_OPENAI_API_KEY` ou `AZURE_OPENAI_SECRET_ARN`, `AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT`, `ORCHESTRATOR_REASONING_EFFORT`, `LLM_MAX_CONCURRENCY`, `LLM_TIMEOUT_SECONDS`, `MODEL_PRICING` (JSON, cobre Azure OpenAI e Cohere). **Cohere:** `COHERE_API_KEY` ou `COHERE_SECRET_ARN`, `COHERE_EMBED_MODEL`, `EMBEDDING_DIMENSIONS`, `COHERE_RERANK_MODEL`, `COHERE_TIMEOUT_SECONDS`.
- **Motor:** `WORKER_MAX_CONCURRENT_RUNS`, `WORKER_POLL_INTERVAL_SECONDS`, `LEASE_TTL_SECONDS`, `RECOVERY_INTERVAL_SECONDS`, `SHUTDOWN_GRACE_SECONDS`, `MAX_STEP_ATTEMPTS`, `ORCHESTRATOR_HISTORY_MAX_CHARS`, `DOSSIER_FULL_CONTEXT_MAX_TOKENS`, limites padrão de run.
- **Autenticação:** `AUTH_ENABLED`, `JWT_ISSUER`, `JWT_AUDIENCE`, `JWKS_URL`, `JWT_ALGORITHMS`.

### Segurança

- Segredos só via AWS Secrets Manager em ambientes reais; nunca no código nem em logs.
- As chaves do Azure OpenAI e do Cohere ficam no AWS Secrets Manager e são relidas periodicamente, permitindo rotação sem redeploy. A role IAM da tarefa ECS só lê esses segredos e os do banco e do Redis.
- Conteúdo de prompts, dossiês e respostas de LLM **não** vai para logs por padrão. A flag `LOG_LLM_PAYLOADS` (falsa por padrão) habilita isso apenas em desenvolvimento.
- Limites de tamanho: corpo de requisição, documento enviado e `input` do run, configuráveis.
- Autorização por escopo em toda rota; `created_by` do run vem do token.

### Observabilidade

- Logs JSON com structlog. Todo log do motor inclui `run_id`, `step_sequence`, `step_kind` e, quando houver, `participant_key` e `method_key`.
- Tracing com OpenTelemetry: spans para HTTP, SQLAlchemy, Redis e um span por chamada de LLM, com atributos de modelo, tokens e custo (seguindo as convenções semânticas de GenAI do OpenTelemetry).
- Métricas: runs por status, duração de passos, tokens e custo por modelo, recuperações de lease, falhas de validação de decisão, erros do provedor de LLM.
- Eventos publicados no stream do run: `run.started`, `decision.made`, `step.started`, `step.completed`, `step.failed`, `human.requested`, `run.completed`, `run.failed`, `run.cancelled`. Cada evento tem `id`, `type`, `run_id`, `timestamp` e `data`.

## 14. Testes e critérios de aceite

Nenhum teste chama o Azure OpenAI ou o Cohere reais. Forneça `FakeLlmGateway` roteirizado (respostas definidas por teste), `FakeEmbeddingGateway` determinístico (vetores derivados de hash do texto) e `FakeReranker`. Adaptadores `fake` selecionáveis por `LLM_PROVIDER=azure_openai|fake` e `SEARCH_PROVIDER=cohere|fake` permitem rodar localmente sem custo. Testes de fumaça opcionais contra os serviços reais ficam marcados com `@pytest.mark.external` e desligados por padrão.

### Pirâmide de testes

- **Unitários** (`tests/unit`): entidades e transições de estado, `DecisionValidator`, limites e detecção de loop, `ContextBuilder`, política de dossiê pequeno, motor completo com adaptadores em memória. Cobertura mínima de 85% em `domain` e `application`.
- **Integração** (`tests/integration`): testcontainers com Postgres 18 + pgvector e Redis. Antes das migrações, o container recebe o DDL real do `ai_crew` (`tests/fixtures/ai_crew_schema.sql`). Cobrir repositórios e mappers sobre esse schema, `alembic upgrade head` e `downgrade base`, reivindicação com `SKIP LOCKED` sob concorrência, fencing por `lease_owner`, busca híbrida com filtro de dossiê.
- **Ponta a ponta** (`tests/e2e`): via HTTP com `httpx.AsyncClient` e LLM falso, cobrindo os cenários dos critérios abaixo.

### Critérios de aceite

- [ ] `docker compose up` sobe Postgres (com pgvector), Redis e a API; o seed carrega um workflow de exemplo com 2 etapas e 2 participantes; um run iniciado por `POST /api/v1/runs` termina `COMPLETED` com o LLM falso.
- [ ] `POST /api/v1/runs` responde 202 em menos de 300 ms, independentemente da duração do workflow.
- [ ] `alembic upgrade head` funciona sobre um banco que já contém o schema `ai_crew`, sem alterar nenhum objeto pré-existente, e `alembic downgrade base` remove apenas o que o projeto criou.
- [ ] `ruff`, `mypy --strict` e os contratos do import-linter passam sem erros.
- [ ] Com duas instâncias de worker concorrentes, nenhum run é executado por ambas (teste com muitos runs simultâneos).
- [ ] Ao interromper um worker no meio de um run, outra instância o retoma após a expiração da lease e o conclui sem reexecutar passos `SUCCEEDED`.
- [ ] Uma decisão do orquestrador com participante ou método fora do catálogo da etapa nunca gera execução de tarefa.
- [ ] Delegações repetidas além do limite encerram o run como `FAILED` com motivo `loop_detected`.
- [ ] O fluxo `REQUEST_HUMAN` pausa o run em `WAITING_HUMAN`, e a resposta via API o retoma até `COMPLETED`.
- [ ] Cancelamento interrompe o run antes do próximo passo.
- [ ] Com o Redis indisponível, um run ainda é concluído (via polling) e `/health/ready` informa `degraded`.
- [ ] Uma busca por dossiê nunca retorna trechos de outro dossiê.
- [ ] O SSE de `/runs/{id}/events` entrega os eventos na ordem e retoma a partir de `Last-Event-ID`.
- [ ] O OpenAPI em `/docs` descreve todas as rotas com exemplos.

## 15. Fora do escopo e entregáveis

### Fora do escopo do MVP

Não implemente, mas mantenha as portas que permitem adicionar depois:

- LangGraph, LangChain ou deep agents.
- Delegações paralelas (fan-out e fan-in) dentro de uma etapa.
- Memória de longo prazo entre runs.
- RAG agêntico e reformulação automática de consultas.
- Ingestão de PDF, DOCX, imagens e OCR.
- Artefatos no S3, autenticação IAM no RDS, multi-tenancy.
- Interface gráfica e infraestrutura como código (Terraform, CDK).

### Entregáveis

- Repositório com a estrutura da seção 4.
- `pyproject.toml` e `uv.lock`; configuração de ruff, mypy, pytest e import-linter.
- `Dockerfile` multi-stage, imagem final enxuta, usuário não-root; `docker-compose.yml` para desenvolvimento local, que carrega o DDL do `ai_crew` no Postgres antes das migrações.
- `docs/schema-mapping.md` com o mapeamento do `ai_crew` e as lacunas.
- Migrações Alembic, `tests/fixtures/ai_crew_schema.sql` e `scripts/seed_catalog.py`.
- Suíte de testes da seção 14.
- `Makefile` com alvos `lint`, `typecheck`, `test`, `migrate`, `run`, `seed`.
- `.env.example` completo.
- `README.md` em português: como rodar localmente, como configurar, visão da arquitetura e um passo a passo de **como adicionar um novo módulo de rotas** seguindo o padrão hexagonal.
- `docs/decisions.md` com as decisões tomadas onde a spec era omissa.

### Decisões confirmadas e questão em aberto

Confirmado pelo time:

- Deployments do Azure OpenAI, modelos do Cohere, endpoints e regiões vêm exclusivamente de variáveis de ambiente; nada fixo no código.
- Dossiês têm no máximo 5 MB (seção 12).
- PostgreSQL 18 no RDS (seção 8).
- ElastiCache em modo cluster (seção 9).

Em aberto:

- **DDL do `ai_crew`:** precisa acompanhar esta especificação quando ela for entregue à IA, para que o mapeamento da seção 8 seja feito sobre a estrutura real.
- **JWT:** qual provedor de identidade emite os tokens e com qual algoritmo de assinatura. Até a resposta, implemente a validação atrás de uma porta `TokenVerifier`, com um adaptador genérico por JWKS configurado pelas variáveis da seção 13. `AUTH_ENABLED=false` só é aceito com `ENV=local`; em qualquer outro ambiente a aplicação se recusa a iniciar.

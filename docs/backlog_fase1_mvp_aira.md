# Backlog — Fase 1: MVP

**Aira Plataforma · Meses 1 a 3 · Beta fechado com 15 times de pesquisa**

---

## Contexto e objetivo

O MVP valida a proposta de valor central da Aira: **gerar personas sintéticas coerentes e conduzir entrevistas qualitativas automatizadas com elas, dentro de workspaces colaborativos com base de conhecimento (RAG)**. A plataforma substitui parte do ciclo de pesquisa tradicional — recrutamento, entrevista, análise — por um fluxo assistido por IA, mantendo rastreabilidade das decisões do pesquisador.

Não são escopo da Fase 1: geração automática de relatórios executivos, integração com ferramentas externas (Notion/Miro/Figma), marketplace de personas, versões multilíngues do app, e agentes autônomos de síntese sem revisão humana.

O critério de saída do MVP é: cada tenant beta conduziu ≥ 1 pesquisa completa (audiência → personas → entrevistas → síntese → creation publicada), NPS ≥ 40 e retenção semanal (W4) ≥ 50%.

---

## Estado atual do projeto (baseline)

Observado no repositório em 2026-04-14:

- **Monorepo Turborepo + pnpm** com 4 apps (`web`, `api-gateway`, `api-app`, `api-ia`) e pacotes compartilhados (`shared-types`, `eslint-config`, `tsconfig`, `web/aira-ui`, `web/aira-design-tokens`).
- **Web (React 19 + Vite 6 + Tailwind v4):** UI navegável com ~70 componentes e 11 áreas funcionais (`audience`, `creations`, `home`, `library`, `research`, `review`, `settings`, `setup`, `synthetic-users`, `users`, `workspaces`) — **toda a camada de dados é mockada** (`src/mocks/`). Nenhuma chamada real à API.
- **api-gateway (Fastify):** apenas `/health` e proxy configurado para `/api/app/*` e `/api/ia/*`. Sem autenticação edge, rate limit ou tenant guard.
- **api-app (NestJS):** apenas `/health`. Sem Prisma, sem entidades, sem controllers de negócio.
- **api-ia (FastAPI):** apenas `/health`. Sem SDK Anthropic/OpenAI, sem prompts, sem endpoints de geração.
- **Infra:** `docker-compose.yml` com `postgres` e `keycloak` funcionais; containers de apps comentados. Sem Redis, sem schema de banco, sem realm configurado.
- **shared-types:** apenas `HealthStatus`.
- **Testes:** unitário trivial em `App.spec.tsx` e smoke test no gateway. Nenhuma cobertura real.

> Todo o backlog abaixo parte dessa linha de base. Qualquer US assume que a infraestrutura da seção seguinte já está entregue.

---

## Arquitetura cloud alvo (AWS)

Referência: [Diagrama de arquitetura Cloud.svg](Diagrama%20de%20arquitetura%20Cloud.svg).

Componentes declarados no diagrama e como cada um se liga aos apps do monorepo:

| Componente no diagrama                   | Tecnologia AWS                          | Mapeamento no repo                                                                                                                                  |
| ---------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **API Gateway (HTTPS)**                  | Amazon API Gateway REST/HTTP            | Borda do `apps/api-gateway` (Fastify container no ECS Fargate por trás do APIGW, ou Lambda adapter)                                                 |
| **API Gateway (WebSocket)**              | Amazon API Gateway WebSocket            | Canal realtime para chat do workspace, progresso de geração e de entrevistas (substitui SSE)                                                        |
| **APP API**                              | ECS Fargate (ou Lambda container)       | `apps/api-app` (NestJS) — regras de negócio, persistência RDS                                                                                       |
| **Upload API**                           | Lambda + API Gateway                    | Serviço dedicado que assina URL pré-assinada S3 e valida MIME/tamanho antes de aceitar o upload                                                     |
| **AI API**                               | ECS Fargate                             | `apps/api-ia` (FastAPI) — orquestra prompts, streaming para WebSocket e chama Bedrock/Anthropic                                                     |
| **RDS DB**                               | Amazon RDS for PostgreSQL 16 (Multi-AZ) | Banco transacional único; pgvector **não** é mais necessário — embeddings vão para S3 Vectors                                                       |
| **S3**                                   | Amazon S3 (bucket `aira-assets-{env}`)  | Documentos brutos da biblioteca de conhecimento e exportações de pesquisa                                                                           |
| **AWS S3 Vectors**                       | S3 Vectors                              | Armazena embeddings dos chunks e metadados para busca semântica — substitui pgvector da proposta anterior                                           |
| **SQS**                                  | Amazon SQS (fila padrão)                | Mensageria geral entre serviços (eventos de domínio, ativação, cleanup) — substitui BullMQ/Redis                                                    |
| **AI SQS**                               | Amazon SQS dedicada a IA                | Fila com concorrência controlada para jobs de LLM (geração de persona, entrevista, síntese) — isola rate limit do Anthropic do restante do sistema  |
| **Lambda AI Document**                   | AWS Lambda (trigger S3 `ObjectCreated`) | Chama AI API para fazer parse → chunk → embed → gravar em S3 Vectors                                                                                |
| **Step Functions — Vectorization**       | AWS Step Functions                      | Orquestra o pipeline de indexação de assets (parse → chunk → embed em lotes → upsert em S3 Vectors → marcar asset como `ready`) com retry por etapa |
| **Step Functions — Synthetic Personals** | AWS Step Functions                      | Orquestra a geração de lote de personas (fan-out para AI SQS, coleta dos resultados, deduplicação, persistência em RDS)                             |
| **Webhook**                              | API Gateway + Lambda                    | Entrada de eventos externos (Stripe, provedores de e-mail) e saída de eventos para os tenants (alertas de ativação para Slack)                      |
| **Trigger / Triggered**                  | EventBridge + SQS                       | Eventos de domínio (`ORDER_CLOSED`, `FIRST_PERSONAS_GENERATED` etc.) propagados via EventBridge para consumidores desacoplados                      |

**Diretrizes derivadas da arquitetura:**

1. **Nenhum acesso direto web → APP API.** O web fala somente com o API Gateway, que rotea para APP API, Upload API ou AI API conforme o caminho. É a mesma regra já registrada em [best-practices §1](best-practices.md).
2. **Streaming e realtime usam WebSocket API**, não SSE. Todos os endpoints `stream:*` e `dashboard:*` do backlog original são entregues pelo canal WebSocket com rota `$default` roteando por `action`.
3. **Upload nunca passa pela APP API.** Cliente pede URL pré-assinada para Upload API, envia bytes direto ao S3, e o `ObjectCreated` dispara `Lambda AI Document` → `Step Functions Vectorization`.
4. **Embeddings vivem em S3 Vectors**, não em `pgvector`. O schema do Postgres não precisa mais da extensão. O RDS guarda `KnowledgeAsset` e `KnowledgeChunk` (metadados e texto) mas **não** o vetor — a referência é um `vector_id` em S3 Vectors.
5. **Jobs assíncronos usam SQS.** `BullMQ + Redis` e `Bull Board` **não** serão adotados. O NestJS consome `AI SQS` e `SQS` via `@ssut/nestjs-sqs` ou SDK direto. Retentativas configuradas por fila (DLQ com alerta no CloudWatch + Sentry).
6. **Step Functions são a fonte única de orquestração multi-etapa.** Qualquer fluxo com ≥ 2 chamadas LLM sequenciais, fan-out/fan-in ou verificação de timeout é um state machine, não código ad-hoc.
7. **Observabilidade:** CloudWatch Logs + CloudWatch Metrics para infra AWS; Sentry para erros de aplicação; X-Ray habilitado no APP API e AI API para correlação de traces entre API Gateway → Lambda → Step Functions.
8. **Secrets:** AWS Secrets Manager para `ANTHROPIC_API_KEY`, `KEYCLOAK_GATEWAY_CLIENT_SECRET` e credenciais de banco. `config/env.ts` lê do Secrets Manager em produção e do `.env` em dev.

---

## Pré-requisito: Infraestrutura base (Semanas 1–3)

> Executado antes de qualquer história de produto. Sem essas tarefas nenhuma US pode ser iniciada.
> A infra tem duas frentes **obrigatórias e paralelas**: (a) **stack local em Docker Compose** que todo dev roda com `docker compose up` para ter um mini-Aira funcional na máquina (inclui LocalStack simulando S3, SQS, Step Functions, Lambda e API Gateway); (b) **módulos Terraform** versionados em `infra/terraform/` que provisionam cada componente do diagrama em AWS (staging e prod).

**Stack local (Docker Compose + LocalStack)**

> O objetivo é que qualquer pessoa clone o repo, rode um comando e tenha: Postgres, Keycloak, LocalStack (S3 + SQS + Step Functions + Lambda + API Gateway), api-gateway, api-app, api-ia, upload-api e web funcionando de ponta a ponta com os mesmos contratos de produção. Sem isso, o fluxo completo só pode ser testado depois do deploy em staging — inaceitável.

- [ ] Atualizar `docker-compose.yml` na raiz com os serviços: `postgres` (já existe), `keycloak` (já existe), `localstack` (image `localstack/localstack:3`), `redis` (para cache local opcional), `api-gateway`, `api-app`, `api-ia`, `upload-api`, `web`, `mailhog` (captura e-mails do Resend em dev)
- [ ] Habilitar no LocalStack os serviços `s3,sqs,stepfunctions,lambda,apigateway,apigatewayv2,dynamodb,secretsmanager,sns,cloudwatch,logs,iam,sts` via variável `SERVICES`; persistir estado em volume `localstack-data`
- [ ] **S3 Vectors não existe no LocalStack** — em dev, o `s3-vectors.adapter.ts` cai em modo `local-embedded` que persiste vetores em uma tabela Postgres auxiliar (`local_vector_store(vector_id, tenant_id, metadata jsonb, embedding vector(1024))`) com a extensão `pgvector` ligada **apenas no container local**; em staging/prod a flag `VECTOR_BACKEND=s3vectors` seleciona o adapter real. Esse é o único lugar onde o pgvector sobrevive, e está restrito ao compose de desenvolvimento
- [ ] Script `scripts/dev/bootstrap-local.sh` que, após o `docker compose up`, usa `awslocal` para: criar buckets `aira-assets-local` e `aira-exports-local`, criar filas `sqs-events-local`, `sqs-ai-local`, `sqs-websocket-dispatch-local` e suas DLQs, registrar as 3 state machines (ASL JSON de `infra/stepfunctions/*.asl.json`), empacotar e publicar as Lambdas (`ai-document`, `websocket-authorizer`, `websocket-dispatcher`) e criar o realm `aira` no Keycloak via Admin REST
- [ ] Script `scripts/dev/teardown-local.sh` equivalente que limpa volumes e zera o estado do LocalStack
- [ ] Makefile na raiz com alvos `make up`, `make down`, `make logs`, `make seed`, `make test-e2e` apontando para os scripts acima — barreira mínima de entrada para devs novos
- [ ] `apps/*/Dockerfile.dev` com hot-reload (Fastify `--watch`, NestJS `start:dev`, FastAPI `--reload`, Vite dev server); volumes montando `src/` para edição sem rebuild
- [ ] Dockerfile dedicado para `upload-api` (Fastify em modo Lambda adapter no staging/prod; servidor HTTP normal no dev, escutando na mesma porta que a Lambda do LocalStack)
- [ ] Healthchecks no compose: cada serviço expõe `/health`; `depends_on` com `condition: service_healthy` para que `api-app` espere Postgres, LocalStack e Keycloak antes de subir
- [ ] `.env.example` da raiz com todas as variáveis apontando para os endpoints locais (`AWS_ENDPOINT_URL=http://localstack:4566`, `S3_BUCKET=aira-assets-local`, `DATABASE_URL=postgresql://aira:aira@postgres:5432/aira`, `KEYCLOAK_BASE_URL=http://keycloak:8080`, `VECTOR_BACKEND=local-embedded`)
- [ ] Documento `docs/local-dev.md` explicando: pré-requisitos (Docker Desktop, Node 20, pnpm 9, uv), primeiro boot (`make up && make seed`), como checar logs, como acessar Keycloak Admin e Bull UI equivalente (não temos Bull, mas expor `awslocal stepfunctions list-executions` via alvo `make sfn-list`)
- [ ] Smoke test E2E em `e2e/local.spec.ts` que: cadastra tenant → faz upload de PDF → valida que o Step Functions `VectorizeAsset` concluiu no LocalStack → faz pergunta no chat → valida citação — roda no CI antes de qualquer deploy

**Infraestrutura como código (Terraform)**

> A arquitetura cloud definida no [Diagrama de arquitetura Cloud.svg](Diagrama%20de%20arquitetura%20Cloud.svg) é provisionada **exclusivamente via Terraform**. Mudanças manuais no console AWS são proibidas após o go-live — qualquer alteração entra por PR no módulo Terraform correspondente.

- [ ] Estruturar `infra/terraform/` com layout `modules/` (reutilizáveis) e `envs/{dev,staging,prod}/` (composição por ambiente)
- [ ] Configurar **backend remoto** S3 + DynamoDB lock: bucket `aira-tfstate-{account}` versionado e criptografado (KMS), tabela `aira-tfstate-locks` — criada uma vez manualmente e documentada como bootstrap; dali em diante todo `tfstate` versionado
- [ ] Pipeline CI `.github/workflows/terraform.yml`: em PR roda `terraform fmt -check`, `terraform validate`, `tflint`, `checkov` e `terraform plan` (comentando o plan no PR); em merge para `main` roda `terraform apply` em staging e, com aprovação manual, em prod
- [ ] Proibir recursos sem `tags = local.common_tags` (enforçado por `tflint`); tags obrigatórias: `Project=aira`, `Environment`, `ManagedBy=terraform`, `CostCenter`
- [ ] Versões travadas: `required_version = "~> 1.9"`, `hashicorp/aws = "~> 5.60"`; atualizado sob demanda via PR dedicado

**Repositório e tooling**

- [ ] Revisar `turbo.json` garantindo pipelines `dev`, `build`, `lint`, `typecheck`, `test` com dependências corretas entre apps e pacotes
- [ ] Configurar ESLint + Prettier seguindo [docs/best-practices.md](best-practices.md): kebab-case em arquivos TS, PascalCase para classes, camelCase para funções; CI falha se lint não passar
- [ ] Criar `.env.example` na raiz e em cada app (sem valores); garantir `.env` em todos os `.gitignore`
- [ ] Adicionar GitHub Actions com pipeline: `pnpm install → typecheck → lint → test → build`; bloquear merge em `main` sem aprovação
- [ ] Configurar `@aira/shared-types` como fonte única de DTOs — todo novo endpoint exporta schema Zod + tipo inferido aqui; web e APIs importam desta lib

**Banco de dados (RDS Postgres 16)**

- [ ] **Terraform — `modules/rds`**: `aws_db_subnet_group`, `aws_security_group` (ingress 5432 só da SG das APIs), `aws_db_instance` com `engine_version = "16"`, `multi_az = true`, `storage_encrypted = true`, `backup_retention_period = 7`, `deletion_protection = true`, `performance_insights_enabled = true`; outputs: endpoint, ARN e security group id
- [ ] **Terraform — `modules/secrets-db`**: `aws_secretsmanager_secret` + `aws_secretsmanager_secret_rotation` (Lambda rotator oficial) com rotação a cada 30 dias
- [ ] Instância inicial por ambiente: dev N/A (usa container), staging `db.t4g.medium`, prod `db.t4g.large` com read replica
- [ ] Adicionar Prisma em `apps/api-app` com `schema.prisma` contendo as entidades base: `Tenant`, `User`, `Workspace`, `WorkspaceMember`, `Audience`, `Persona`, `Research`, `Interview`, `InterviewResponse`, `Creation`, `KnowledgeAsset`
- [ ] Habilitar extensões `pgcrypto` e `uuid-ossp` no RDS. **`pgvector` não é mais necessário** — embeddings são armazenados em S3 Vectors (ver abaixo). `KnowledgeChunk` guarda apenas `content`, `ordinal` e `vector_id` (string referenciando o índice em S3 Vectors)
- [ ] Todas as tabelas com `tenant_id` não-nulo (exceto `Tenant`); índices compostos com `tenant_id` como primeira coluna
- [ ] Implementar Row-Level Security: policies por tabela usando `current_setting('app.tenant_id')`; middleware Prisma injeta `SET LOCAL app.tenant_id = ?` antes de cada query
- [ ] Script separado `scripts/db-indexes.ts` para índices `CREATE INDEX CONCURRENTLY` (Prisma Migrate roda em transação e não suporta `CONCURRENTLY` inline)
- [ ] Teste de isolamento de tenant obrigatório em todo PR: dois tenants, dados em cada, query como tenant A retorna 0 registros do tenant B
- [ ] Credenciais de banco em AWS Secrets Manager com rotação automática a cada 30 dias; APP API e Lambdas lêem via IAM role, nunca via `.env`

**Storage e busca vetorial (S3 + S3 Vectors)**

- [ ] **Terraform — `modules/s3-buckets`**: `aws_s3_bucket` para `aira-assets-{env}`, `aira-exports-{env}`, `aira-backups-{env}`; `aws_s3_bucket_versioning` enabled nos dois primeiros; `aws_s3_bucket_server_side_encryption_configuration` com KMS; `aws_s3_bucket_public_access_block` bloqueando tudo; `aws_s3_bucket_lifecycle_configuration` movendo > 180 dias para Glacier Deep Archive; `aws_s3_bucket_notification` disparando Lambda `ai-document` em `ObjectCreated:*` no prefixo `tenant/*/assets/*`
- [ ] **Terraform — `modules/s3-vectors`**: recurso do provider AWS para índice em S3 Vectors (quando disponível no Terraform AWS provider; enquanto não houver resource nativo, usar `null_resource` com `local-exec` chamando `aws s3vectors create-index` e guardar o ARN como data source); dimensão fixada em 1024 (Voyage-3); IAM policy permitindo upsert/query apenas das roles das APIs
- [ ] Módulo `infrastructure/vectors/s3-vectors.adapter.ts` na APP API e AI API com as operações `upsert(vectorId, embedding, metadata)`, `query(tenantId, embedding, k, minScore)`, `delete(vectorId)`
- [ ] Toda metadata do vetor carrega `tenant_id`, `workspace_id`, `asset_id`, `chunk_ordinal` — `query` filtra por `tenant_id` **obrigatoriamente** (defesa em profundidade, mesmo que o índice seja por tenant)
- [ ] Teste de isolamento vetorial: query embutindo `tenantId = A` nunca retorna chunks de `tenantId = B`, mesmo com embedding idêntico

**Keycloak — Realm `aira`**

> Configuração manual por ambiente via Admin UI (`http://localhost:8080` em dev). Executada uma vez. Sem isso o `JwtAuthGuard` rejeita todos os tokens.

_Realm e clients_

- [ ] Criar Realm `aira`; desabilitar "User registration" público — cadastro sempre via `RegisterTenantUseCase`
- [ ] Client `aira-gateway`: Client authentication **ON**, Standard Flow **OFF**, Direct Access Grants **ON**, Service accounts roles **ON** → guardar secret em `KEYCLOAK_GATEWAY_CLIENT_SECRET`
- [ ] Client `aira-web`: Client authentication **OFF**, Standard Flow **ON**, PKCE **S256** → Redirect URIs `http://localhost:5173/*` e Web origins `http://localhost:5173`
- [ ] Client `aira-admin-cli`: Client authentication **ON**, Service accounts roles **ON** → role `realm-admin` do client `realm-management` atribuída ao service account → guardar secret em `KEYCLOAK_ADMIN_CLIENT_SECRET`

_User Profile (obrigatório no Keycloak 17+)_

- [ ] `PUT /admin/realms/aira/users/profile` liberando atributos customizados `tenant_id` e `app_role` — sem isso o Keycloak silenciosamente descarta os atributos ao criar usuários
- [ ] Protocol Mappers no client `aira-gateway`: `tenant_id` (User Attribute) e `app_role` (User Attribute) adicionados ao access token

_Token lifespan_

- [ ] Client `aira-web`: Access Token 7 dias, Refresh Token 30 dias

**Estrutura de código (api-app)**

- [ ] Criar `src/domain/`, `src/application/`, `src/infrastructure/`, `src/presentation/` conforme [best-practices §3](best-practices.md)
- [ ] `src/config/constants.ts` com `QUEUES`, `EVENTS`, `CACHE_KEYS`, `FEATURE_FLAGS` como `const` tipado — proibido nome de fila ou evento em string literal fora deste arquivo
- [ ] `src/config/env.ts` com schema Zod validando todas as variáveis; `process.exit(1)` em startup se inválido
- [ ] `src/domain/errors/domain-error.ts` com `DomainError` abstrato + `NotFoundError`, `ValidationError`, `ConflictError`, `ForbiddenError` concretos; `DomainExceptionFilter` em `presentation/` converte para HTTP padronizado

**api-gateway (Fastify) + Amazon API Gateway**

- [ ] **Terraform — `modules/apigateway-http`**: `aws_apigatewayv2_api` (HTTP), `aws_apigatewayv2_integration` (VPC Link + ALB do ECS), rotas `/api/{proxy+}` com `$default`; `aws_wafv2_web_acl` com managed rules (AWSManagedRulesCommonRuleSet, AWSManagedRulesKnownBadInputsRuleSet); throttling global 2000 req/s, burst 5000; `aws_acm_certificate` + `aws_route53_record` para o domínio custom
- [ ] **Terraform — `modules/apigateway-websocket`**: `aws_apigatewayv2_api` (WebSocket) com rotas `$connect`, `$disconnect`, `$default`; `aws_apigatewayv2_authorizer` apontando para Lambda `websocket-authorizer`; `aws_dynamodb_table` `websocket_connections` com PK `connection_id` e TTL 2h em `expires_at`
- [ ] Lambda `websocket-authorizer` valida JWT do Keycloak e grava `connection_id → (tenant_id, user_id, expires_at)` na tabela DynamoDB
- [ ] Plugin `@fastify/jwt` com verificação JWKS do Keycloak (`GET /realms/aira/protocol/openid-connect/certs`)
- [ ] Plugin `@fastify/rate-limit` como segunda camada (defesa em profundidade) — 100 req/min por usuário em rotas de IA
- [ ] Middleware `tenantContext` que extrai `tenant_id` e `app_role` do JWT e propaga como headers `X-Tenant-Id` e `X-App-Role` para os serviços downstream
- [ ] Proxy para `api-app` (`/api/app/*`), `api-ia` (`/api/ia/*`) e `upload-api` (`/api/upload/*`) com timeouts explícitos (15s app, 120s ia, 10s upload)
- [ ] Broker WebSocket: serviços internos publicam em `websocket:dispatch` (SQS) com payload `{ tenantId, userId?, channel, event, data }`; Lambda consumidora usa a tabela DynamoDB de conexões e `@AWS-SDK/client-apigatewaymanagementapi` para entregar ao cliente correto

**Upload API (Lambda dedicada)**

- [ ] **Terraform — `modules/lambda-upload-api`**: `aws_lambda_function` (runtime nodejs20.x, arm64, handler `dist/lambda.handler`), `aws_iam_role` com policy mínima (`s3:PutObject` no prefixo `tenant/*/assets/*`, `dynamodb:PutItem` em tabela de idempotência), `aws_lambda_alias` `live` apontada pelo API Gateway; `aws_apigatewayv2_integration` do módulo `apigateway-http` roteando `/api/upload/*` para esta Lambda
- [ ] Novo serviço `apps/upload-api` em Node (Fastify Lambda adapter) com 2 endpoints: `POST /uploads/sign` (recebe nome, mime, tamanho; valida; retorna URL pré-assinada e `asset_id`) e `POST /uploads/confirm` (chamado pelo cliente após PUT do S3 — persiste `KnowledgeAsset` com `status='queued'`)
- [ ] Validação rígida no backend: MIME allowlist (`application/pdf`, `text/markdown`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `text/csv`, `text/plain`), tamanho ≤ 20 MB, nome sanitizado
- [ ] URL pré-assinada com TTL de 5 minutos e `Content-Length-Range` para bloquear upload maior que o declarado
- [ ] IAM role da Upload API só permite `s3:PutObject` no prefixo `tenant/{tenantId}/assets/` — nunca bucket inteiro

**api-ia (FastAPI + uv)**

- [ ] Adicionar `anthropic>=0.39` em `pyproject.toml` e configurar `ANTHROPIC_API_KEY` via `pydantic-settings`
- [ ] Módulo `app/services/llm_client.py` com wrapper tipado sobre o SDK Anthropic, habilitando **prompt caching** (`cache_control: {type: 'ephemeral'}`) em system prompt e persona profile — reduz custo em ~70% nas chamadas repetidas dentro de uma sessão de entrevista
- [ ] Middleware que valida header `X-Tenant-Id` repassado pelo gateway; 401 se ausente
- [ ] Logging JSON estruturado via `python-json-logger` com campos `tenant_id`, `user_id`, `request_id`

**Filas (SQS) e orquestração (Step Functions)**

- [ ] **Terraform — `modules/sqs`**: `aws_sqs_queue` para `sqs-events-{env}`, `sqs-ai-{env}` (visibility timeout 120s), `sqs-websocket-dispatch-{env}`; cada fila com DLQ dedicada e `redrive_policy` (maxReceiveCount=3); `aws_cloudwatch_metric_alarm` em `ApproximateNumberOfMessagesVisible > 0` nas DLQs com notificação SNS
- [ ] **Terraform — `modules/stepfunctions`**: `aws_sfn_state_machine` para `VectorizeAsset`, `GenerateSyntheticPersonas`, `RunResearch` (definição ASL em `infra/stepfunctions/*.asl.json`); `aws_iam_role` dedicada por máquina com permissões mínimas; logging habilitado em CloudWatch com `include_execution_data = true`
- [ ] **Terraform — `modules/lambda-ai-document`**: `aws_lambda_function` para o trigger S3 → inicia execução da state machine `VectorizeAsset`; event source `aws_lambda_permission` + notification do bucket (definido no módulo s3-buckets)
- [ ] **Terraform — `modules/lambda-websocket-dispatcher`**: Lambda consumidora de `sqs-websocket-dispatch`; lê DynamoDB de conexões e envia via `@AWS-SDK/client-apigatewaymanagementapi`
- [ ] NestJS consome via SDK `@aws-sdk/client-sqs` encapsulado em `infrastructure/queue/sqs.consumer.ts`; poller com long polling (`WaitTimeSeconds: 20`)
- [ ] Constantes em `config/constants.ts`: `QUEUES = { EVENTS, AI, WEBSOCKET_DISPATCH }` e `EVENT_NAMES = { PERSONA_BATCH_REQUESTED, INTERVIEW_REQUESTED, SYNTHESIS_REQUESTED, ASSET_UPLOADED, TENANT_REGISTERED, ... }` — nunca string literal fora daqui
- [ ] **Step Functions — `VectorizeAsset`**: estados `ParseDocument → ChunkText → EmbedChunks (Map com concorrência 5) → UpsertS3Vectors → MarkAssetReady`; retry exponencial (3 tentativas) por estado; falha terminal grava `KnowledgeAsset.status = 'failed'` com mensagem
- [ ] **Step Functions — `GenerateSyntheticPersonas`**: recebe `{ audienceId, count, requestedBy }`; estados `LoadAudience → FanOutToAiSqs (Map: 1 mensagem por persona com concorrência 5) → WaitForAllInterviews (callback pattern com TaskToken) → DeduplicateBatch → PersistPersonas → EmitEvent`
- [ ] **Step Functions — `RunResearch`**: fan-out de entrevistas para AI SQS; após todas concluírem, encadeia `SynthesizeResearch` automaticamente
- [ ] Triggers: `ObjectCreated` do S3 em `aira-assets-*` → Lambda AI Document → inicia execução da state machine `VectorizeAsset`

**Observabilidade e deploy (AWS via Terraform)**

- [ ] **Terraform — `modules/network`**: `aws_vpc`, subnets públicas e privadas em 3 AZs, NAT Gateways, `aws_security_group` por tier (ALB, ECS, RDS), VPC endpoints para S3, SQS e Secrets Manager (reduz custo de NAT)
- [ ] **Terraform — `modules/ecs-cluster`**: `aws_ecs_cluster` Fargate; `aws_ecr_repository` para `api-app`, `api-gateway`, `api-ia`, `keycloak-custom`; lifecycle policy mantendo últimas 10 imagens
- [ ] **Terraform — `modules/ecs-service`** (reutilizável por app): `aws_ecs_task_definition`, `aws_ecs_service`, `aws_lb_target_group`, autoscaling `aws_appautoscaling_target` (CPU 70% / memória 80%); secrets injetados via `aws_secretsmanager_secret_version`
- [ ] **Terraform — `modules/keycloak`**: serviço ECS Fargate + RDS Postgres dedicado (schema separado do aplicativo) + ALB interno; provisioning do realm `aira` via `keycloak_realm` provider (mozilla-iam/keycloak) em vez de passos manuais
- [ ] **Terraform — `modules/web-cloudfront`**: bucket S3 `aira-web-{env}`, `aws_cloudfront_distribution` com OAC, certificado ACM em us-east-1, `aws_route53_record` do domínio
- [ ] **Terraform — `modules/dynamodb`**: tabelas `websocket_connections`, `idempotency_keys`, `feature_flag_cache` (se Redis não for adotado)
- [ ] **Terraform — `modules/observability`**: CloudWatch Log Groups por serviço com retenção de 30 dias, X-Ray `aws_xray_sampling_rule`, `aws_cloudwatch_dashboard` por ambiente (latência p95, erros, profundidade de fila, custo LLM por hora)
- [ ] Pipeline de CI separado para imagens: build + push ao ECR + `aws ecs update-service --force-new-deployment`; Terraform **não** gerencia tag de imagem (apenas a task definition com `container_definitions` referenciando `${var.image_tag}`)
- [ ] Sentry nos 3 backends e no web com `SENTRY_RELEASE` sincronizado ao git SHA no CI
- [ ] X-Ray habilitado em APP API, AI API e Upload API; traces correlacionam API Gateway → ECS/Lambda → Step Functions → SQS
- [ ] CloudWatch Dashboards por ambiente: latência p95 por endpoint, taxa de erro SQS, profundidade de DLQ, custo de Bedrock/Anthropic por hora
- [ ] Pipeline de CI roda `prisma migrate deploy` antes do deploy da api-app em staging e produção
- [ ] Ambientes: `dev` (LocalStack + docker-compose do repo), `staging` (conta AWS dedicada), `prod` (conta AWS isolada com MFA)

---

## Épico 1 — Autenticação e setup de tenant

### US-001 · Cadastro de workspace (tenant)

**Como** novo usuário
**Quero** criar uma conta informando nome do time e e-mail
**Para que** eu acesse a plataforma sem etapas de configuração inicial

**Critérios de aceite:**

- Formulário com 3 campos: nome do time, e-mail, senha
- Slug do tenant gerado automaticamente a partir do nome; colisão resolve com sufixo numérico
- Após cadastro: 1 workspace padrão "Meu primeiro workspace" criado + dados de exemplo (1 audiência, 3 personas, 1 pesquisa concluída com 3 respondentes)
- Verificação de e-mail enviada mas **não** bloqueia o primeiro acesso
- Tempo total do fluxo: ≤ 90 segundos

**Notas técnicas:**

- Multi-tenancy via RLS no Postgres; `tenant_id` extraído do JWT
- Dados de exemplo têm `is_example = true` e são removidos na primeira criação real de cada tipo

**Atividades:**

_Backend (api-app)_

- [ ] `RegisterTenantUseCase` em `src/application/use-cases/register-tenant/` — controller delega e retorna; nenhuma regra no controller
- [ ] Schema Zod `RegisterTenantSchema` em `@aira/shared-types` consumido pelo `ZodValidationPipe` do NestJS e pelo React Hook Form
- [ ] `SlugDomainService` em `src/domain/services/` com teste unitário cobrindo colisões
- [ ] `KeycloakAdminAdapter.createUser()` define `tenant_id` e `app_role = 'admin'` nos atributos do usuário (atenção ao bug do `keycloak-admin` v1.x — usar REST puro ou `@keycloak/keycloak-admin-client`)
- [ ] Erro tipado `EmailAlreadyRegisteredError extends ConflictError` (409)
- [ ] Enfileirar job `QUEUES.SEED_EXAMPLE_DATA` após criação do tenant; retornar 201 imediatamente (não bloquear no seed)
- [ ] Endpoint `GET /tenants/me` retornando `{ id, name, slug, has_example_data, created_at }`

_Frontend (web)_

- [ ] Página `/register` com os 3 campos e validação usando `RegisterTenantSchema` de `@aira/shared-types`
- [ ] Loading state no botão e bloqueio contra duplo envio
- [ ] Redirect automático para `/home` após sucesso
- [ ] Toast semântico para `409` (e-mail duplicado) e `422` (validação)

_Testes_

- [ ] **Unitário** (`RegisterTenantUseCase`): com `InMemoryTenantRepository` e `InMemoryUserRepository`; caminho feliz + `EmailAlreadyRegisteredError`
- [ ] **Integração** (Prisma): tenant + user + workspace padrão persistidos; dados de exemplo aparecem com `is_example = true`
- [ ] **Integração (RLS)**: query como tenant A não vê nenhum registro de tenant B

---

### US-002 · Login e sessão

**Como** usuário cadastrado
**Quero** entrar com e-mail e senha e manter a sessão ativa
**Para que** eu não precise logar a cada acesso

**Critérios de aceite:**

- Access Token 7 dias, Refresh Token 30 dias (config do client `aira-web`)
- Refresh silencioso 30s antes da expiração
- Logout encerra a sessão em todos os dispositivos
- Tela de "esqueci minha senha" dispara reset via Keycloak

**Atividades:**

_Backend (api-gateway)_

- [ ] Endpoint `POST /api/auth/login` que proxy-a `grant_type=password` para o client `aira-gateway` (ROPC) — frontend nunca é redirecionado ao Keycloak (melhor UX para SaaS)
- [ ] Endpoint `POST /api/auth/refresh` e `POST /api/auth/logout` (RP-Initiated Logout)
- [ ] Endpoint `POST /api/auth/forgot-password` → Keycloak Admin `execute-actions-email` com `UPDATE_PASSWORD`; resposta 202 sempre (anti-enumeração)

_Backend (api-app)_

- [ ] `JwtAuthGuard` global (registrado via `APP_GUARD`) validando via JWKS; extrai `tenant_id` e `app_role`
- [ ] Decorator `@Public()` para rotas não autenticadas (cadastro, webhooks) — ausência do decorator é motivo direto de 401 e foi documentada como causa frequente de bug em projetos irmãos

_Frontend (web)_

- [ ] Página `/login` com email+senha e link "Esqueci minha senha"
- [ ] `AuthProvider` guarda access token em memória (`auth-store.ts`); cookie `APP_SESSION=1` apenas para detecção server-side no middleware do Vite dev / SSR futuro
- [ ] Interceptor no fetch que renova token antes de cada request quando restam < 30s
- [ ] Página `/forgot-password` com confirmação de envio

_Testes_

- [ ] Login válido retorna JWT com `tenant_id` e `app_role` corretos
- [ ] Logout invalida refresh token (próximo refresh retorna 401)
- [ ] Rate limit: 6 logins falhos consecutivos do mesmo IP retornam 429

---

### US-003 · Papéis de acesso: admin, researcher, viewer

**Como** admin do tenant
**Quero** convidar colegas com papéis diferentes
**Para que** eu controle quem pode criar pesquisas e quem apenas consulta

**Critérios de aceite:**

- 3 papéis: `admin` (acesso total), `researcher` (cria audiência, personas, pesquisa; não mexe em cobrança e membros), `viewer` (só lê workspaces a que foi adicionado)
- Convite por e-mail com link que expira em 48 horas; reenvio disponível
- Ao aceitar, o convidado escolhe a senha; papel e workspaces pré-selecionados pelo admin
- Convite revogável enquanto `status = 'pending'`

**Atividades:**

_Backend_

- [ ] Migration `Invite(id, tenant_id, email, role, workspace_ids[], token, expires_at, status, created_by)`
- [ ] Endpoints: `POST /invites`, `GET /invites/:token`, `POST /invites/:token/accept`, `POST /invites/:id/resend`, `DELETE /invites/:id`
- [ ] Guard `RolesGuard` com decorator `@Roles('admin' | 'researcher' | 'viewer')` aplicado em toda rota protegida
- [ ] Policy no repositório: `researcher` e `viewer` só enxergam workspaces em `WorkspaceMember`; `admin` vê todos do tenant

_Frontend (web) — integração com [settings/members](../apps/web/src/features/settings/)_

- [ ] Lista de usuários + convites pendentes com status e expiração
- [ ] Modal "Convidar membro": e-mail, role, multi-select de workspaces
- [ ] Botão "Reenviar" em convites expirados
- [ ] Página pública `/invite/:token`: nome do time, role ofertada, formulário de nome + senha

_Testes_

- [ ] **Unitário** (`AcceptInviteUseCase`): expirado → `InviteExpiredError` (410); já aceito → `InviteAlreadyUsedError` (409)
- [ ] **Integração**: `viewer` fazendo `POST /personas` → 403; `researcher` consegue criar em workspace do qual é membro, mas não em outros

---

## Épico 2 — Workspaces e base de conhecimento

### US-004 · CRUD de workspaces

**Como** researcher
**Quero** criar workspaces temáticos para agrupar pesquisas, audiências e personas
**Para que** eu mantenha projetos diferentes organizados

**Critérios de aceite:**

- Campos: nome (obrigatório, 1–80 chars), descrição (opcional, ≤ 500 chars), ícone e cor (escolhidos a partir de presets do `@aira/design-tokens`)
- Admin e researcher podem criar; viewer nunca cria
- Excluir workspace é soft delete (`deleted_at`) — só permitido se sem pesquisas em andamento (`status != 'running'`)
- Página `/home` lista workspaces do usuário em cards idênticos aos já mockados em [features/home](../apps/web/src/features/home/)

**Atividades:**

_Backend_

- [ ] Migration `Workspace(id, tenant_id, name, description, icon, color, rag_status, deleted_at)` e `WorkspaceMember(workspace_id, user_id, role_in_workspace)`
- [ ] `CreateWorkspaceUseCase`, `UpdateWorkspaceUseCase`, `DeleteWorkspaceUseCase`, `ListMyWorkspacesUseCase`
- [ ] Schema Zod `WorkspaceSchema` em `@aira/shared-types`
- [ ] Endpoints: `GET /workspaces`, `POST /workspaces`, `PUT /workspaces/:id`, `DELETE /workspaces/:id`
- [ ] Ao criar workspace: adicionar o criador como `WorkspaceMember` com role `admin`

_Frontend (web)_

- [ ] Substituir mocks de `features/home` por fetch real de `GET /workspaces`
- [ ] Modal "Novo workspace" com presets visuais (ícone + cor do `@aira/design-tokens`)
- [ ] Estado vazio quando o tenant não tem workspaces
- [ ] Confirmação antes de excluir + toast de sucesso com botão "Desfazer" (5s)

_Testes_

- [ ] `DELETE` em workspace com pesquisa `running` retorna 409
- [ ] `viewer` fazendo `POST /workspaces` retorna 403

---

### US-005 · Upload de assets de conhecimento (base RAG)

**Como** researcher
**Quero** anexar documentos (PDF, Markdown, DOCX, CSV) e URLs a um workspace
**Para que** a IA use esse material como contexto nas entrevistas e no chat do workspace

**Critérios de aceite:**

- Upload aceita: `.pdf`, `.md`, `.docx`, `.csv`, `.txt` até 20 MB por arquivo; até 50 arquivos por workspace na Fase 1
- URL pública é processada por scraping básico (título + texto principal via `readability`)
- Cada asset passa por indexação orquestrada em Step Functions (`VectorizeAsset`): parse → chunking → embeddings → upsert em **S3 Vectors**
- Estado visível por asset: `queued`, `processing`, `ready`, `failed` (com mensagem de erro)
- Re-indexação manual disponível em assets `failed`

**Notas técnicas:**

- Fluxo: cliente → `POST /api/upload/sign` (Upload API) → retorna URL S3 pré-assinada → cliente faz `PUT` direto no S3 → `ObjectCreated` dispara `Lambda AI Document` → inicia state machine `VectorizeAsset` no Step Functions
- Chunking com overlap 15%, alvo de 800 tokens por chunk
- Embeddings via `voyage-3` (1024 dimensões) com fallback para Bedrock `amazon.titan-embed-text-v2` em falha sustentada do provedor
- Vetores persistidos em S3 Vectors, **nunca** em RDS
- Validação de MIME **no backend** (na Upload API), nunca só no frontend

**Atividades:**

_Backend (api-app)_

- [ ] Migration `KnowledgeAsset(id, tenant_id, workspace_id, kind, source_url|storage_key, mime, size_bytes, status, error_message, chunk_count, vector_index_id)` e `KnowledgeChunk(id, asset_id, ordinal, content, tokens, vector_id)` — **sem coluna `embedding`**; vetor vive em S3 Vectors referenciado por `vector_id`
- [ ] Endpoints: `POST /workspaces/:id/assets/url` (ingestão via URL pública, sem S3 — servidor baixa e sobe ao S3), `GET /workspaces/:id/assets`, `DELETE /assets/:id` (apaga do S3, do S3 Vectors e do RDS em transação-saga), `POST /assets/:id/reindex` (recria execução do Step Functions)
- [ ] Limite rígido de 50 assets/workspace validado no use case
- [ ] Ao deletar asset: publicar `ASSET_DELETED` no SQS; worker apaga os `vector_id` correspondentes em S3 Vectors (compensação, não crítica para consistência)

_Upload API (apps/upload-api)_

- [ ] `POST /uploads/sign` retorna `{ uploadUrl, assetId, headers }` — cliente usa header `Content-Type` idêntico ao declarado, sob pena de falha no `PUT`
- [ ] `POST /uploads/confirm` com `{ assetId }` marca `KnowledgeAsset.status = 'queued'`

_Lambda AI Document + Step Functions `VectorizeAsset`_

- [ ] Lambda trigger em `s3:ObjectCreated:*` filtrando prefixo `tenant/*/assets/*`; lê metadata do objeto e chama `StartExecution` da state machine
- [ ] State machine com estados `ParseDocument (chama AI API) → ChunkText → EmbedChunks (Map isolado, concorrência 5, com retry em 429/5xx) → UpsertS3Vectors → MarkAssetReady`; falha em qualquer estado grava `status = 'failed'` com `error_message` vindo do erro da etapa

_Backend (api-ia)_

- [ ] Endpoint `POST /ia/embed` (batching automático: Voyage aceita 128 textos por chamada; fallback Bedrock)
- [ ] Endpoint `POST /ia/parse` para PDF/DOCX (`pypdf`, `python-docx`); retorna texto + páginas

_Frontend (web) — integração com [features/library](../apps/web/src/features/library/) e painel de workspace_

- [ ] Dropzone (já existente em `@aira/ui`) com progresso por arquivo
- [ ] Lista de assets com badge de status e botão "Reindexar" quando `failed`
- [ ] Mensagem clara ao exceder 50 assets ou 20 MB por arquivo

_Testes_

- [ ] Asset com MIME forjado (extensão `.pdf` mas conteúdo executável) é rejeitado na validação do backend
- [ ] Reprocessar asset já indexado não cria chunks duplicados
- [ ] Embedding gerado para texto vazio falha com `ValidationError`

---

### US-006 · Chat do workspace com RAG

**Como** researcher
**Quero** conversar com a IA dentro de um workspace e receber respostas ancoradas nos assets anexados
**Para que** eu explore o material antes de rodar uma pesquisa

**Critérios de aceite:**

- Chat em streaming via **WebSocket API** (Amazon API Gateway) com resposta incremental
- Cada resposta traz **citações** linkando o trecho usado e o asset de origem
- Histórico persistido por workspace (últimas 100 mensagens por user)
- Botão "Limpar conversa" apaga o histórico do usuário (não afeta outros membros)
- Sem assets indexados no workspace → aviso claro: "Anexe material na biblioteca para obter respostas ancoradas"

**Atividades:**

_Backend (api-ia)_

- [ ] Action WebSocket `chat.send` recebendo `{ workspaceId, history, userMessage }`; AI API publica deltas em `websocket:dispatch` (SQS) com `{ connectionId, event: 'chat.delta', data }`
- [ ] Pipeline: embed da pergunta → **S3 Vectors query** filtrada por `tenant_id` e `workspace_id` top-k (k=6, min score 0.72) → montar contexto com prompt caching habilitado → chamar Claude Sonnet 4.6 com streaming
- [ ] Resposta final emite evento `chat.done` com citações `[{ assetId, chunkOrdinal, excerpt }]`

_Backend (api-app)_

- [ ] Migration `ChatMessage(id, workspace_id, user_id, role, content, citations jsonb, created_at)`
- [ ] Endpoints: `GET /workspaces/:id/chat`, `DELETE /workspaces/:id/chat` (limpa mensagens do usuário autenticado)
- [ ] Persistência da resposta final acontece na AI API ao finalizar o stream (evita round-trip extra)

_Frontend (web)_

- [ ] Cliente WebSocket único por sessão; subscribe em `chat:{workspaceId}` após login
- [ ] Integração do componente de chat existente em [features/workspaces](../apps/web/src/features/workspaces/) com handlers `chat.delta` e `chat.done`
- [ ] Renderização de citações inline com tooltip mostrando o trecho e link para o asset na biblioteca
- [ ] Estado de streaming visível (indicador digitando); reconexão automática com backoff exponencial em `$disconnect`

_Testes_

- [ ] Resposta sempre inclui ao menos 1 citação quando há asset relevante
- [ ] Chat em workspace sem assets retorna a mensagem educativa e **não** chama o LLM (economiza custo)
- [ ] Rate limit de 20 mensagens/min por usuário por workspace

---

## Épico 3 — Audiências (Audience Builder)

### US-007 · Criação de audiência a partir de atributos

**Como** researcher
**Quero** definir uma audiência com demografia, psicografia e contexto
**Para que** a IA gere personas coerentes com o público-alvo da minha pesquisa

**Critérios de aceite:**

- Etapas guiadas (já mockadas em [features/audience](../apps/web/src/features/audience/)): Demografia → Personalidade (OCEAN) → Valores (Schwartz) → Conhecimento/expertise → Contexto/axiomas
- Campos opcionais em todas as etapas exceto "Nome da audiência" e "Mercado-alvo"
- Pré-visualização: 1 persona de exemplo gerada sob demanda (cache em ElastiCache Redis ou DynamoDB TTL por 5 min para não gastar em cada clique)
- Audiência pode ser duplicada e editada; edição não afeta personas já geradas a partir dela
- Audiência excluída só se não possui personas ativas (FK restrict com mensagem clara)

**Atividades:**

_Backend (api-app)_

- [ ] Migration `Audience(id, tenant_id, workspace_id, name, market, demographics jsonb, ocean jsonb, schwartz jsonb, expertise jsonb, axioms jsonb, created_by)`
- [ ] Schema Zod `AudienceSchema` em `@aira/shared-types` com validação por etapa (permite salvar rascunho com campos parcialmente preenchidos)
- [ ] Endpoints: CRUD padrão + `POST /audiences/:id/preview-persona` (usa cache DynamoDB com TTL de 5 min — chave `tenant:{id}:audience:{id}:preview`)

_Backend (api-ia)_

- [ ] Endpoint `POST /ia/audience/preview` que recebe o spec da audiência e retorna 1 persona reduzida (sem narrativa completa, sem timeline) para economia

_Frontend (web)_

- [ ] Substituir mocks do builder; bind de cada etapa ao `AudienceSchema`
- [ ] Auto-save de rascunho no backend a cada 10s de inatividade
- [ ] Pré-visualização inline com botão "Gerar persona de exemplo" (desabilitado durante os 5min de cache)

_Testes_

- [ ] Rascunho com apenas `name` e `market` é salvo; publicação exige schema completo
- [ ] Pré-visualização gera 1 persona real; segunda chamada em < 5min retorna o mesmo resultado sem hit no LLM

---

## Épico 4 — Personas sintéticas

### US-008 · Geração de lote de personas

**Como** researcher
**Quero** gerar N personas (1–50) a partir de uma audiência
**Para que** eu tenha respondentes para minha pesquisa

**Critérios de aceite:**

- Botão "Gerar personas" aceita quantidade (1–50) e devolve lote com progresso visível
- Personas geradas: demografia coerente com a audiência, OCEAN e Schwartz dentro dos intervalos definidos, narrativa de vida (200–400 palavras), relacionamentos (3–5) e timeline (5–10 eventos)
- Deduplicação interna: `cosine similarity` entre embeddings de narrativas de personas do mesmo lote > 0.92 → regerar
- Lote cancelável em andamento; personas já geradas permanecem
- Custo e tokens por lote visíveis no painel de usage

**Atividades:**

_Backend (api-app)_

- [ ] Migration `Persona(id, tenant_id, workspace_id, audience_id, name, demographics jsonb, ocean jsonb, schwartz jsonb, narrative text, timeline jsonb, relationships jsonb, narrative_vector_id, generated_at, generation_cost_usd, model_id)` — **sem coluna `vector`**; embedding da narrativa vive em S3 Vectors referenciado por `narrative_vector_id` para deduplicação
- [ ] `GeneratePersonasUseCase` inicia execução da state machine **Step Functions `GenerateSyntheticPersonas`** com payload `{ audienceId, count, requestedBy, tenantId }` e retorna `executionArn` imediatamente
- [ ] Endpoint `POST /personas/batches/:executionArn/cancel` chama `StopExecution` da state machine; personas já persistidas permanecem
- [ ] Progresso publicado via WebSocket no canal `personas:{batchId}` (eventos `persona.generated`, `persona.failed`, `batch.completed`)
- [ ] Cálculo de custo por persona armazenado em `UsageEvent` — necessário para US-017 (usage)

_Backend (api-ia)_

- [ ] Endpoint `POST /ia/persona/generate` recebendo `{ audience, seed?, forbidden_names[] }` e retornando a persona completa
- [ ] Prompt dividido em 3 mensagens com `cache_control: ephemeral`: (1) instruções de sistema (cacheável), (2) spec da audiência (cacheável por audiência), (3) seed único da persona — rende cache hit ≥ 90% no 2º+ geração de cada lote
- [ ] Uso de `thinking: {type: "enabled", budget_tokens: 4000}` para coerência psicológica; responder em JSON válido via tool `emit_persona`

_Frontend (web)_

- [ ] Substituir mocks de [features/synthetic-users](../apps/web/src/features/synthetic-users/) e [features/users](../apps/web/src/features/users/)
- [ ] Modal "Gerar personas" com slider 1–50 e estimativa de custo em USD
- [ ] Barra de progresso com contagem `X/N geradas`; cancelamento com confirmação

_Testes_

- [ ] Lote de 10 personas é concluído com 10 registros distintos (nenhum par com `cosine > 0.92`)
- [ ] Cancelar lote em andamento: personas já geradas ficam; fila drenada de jobs pendentes
- [ ] Custo total do lote ≤ estimativa mostrada ao usuário + 15% (tolerância de variação do LLM)

---

### US-009 · Ficha da persona com revisão

**Como** researcher
**Quero** abrir a ficha completa da persona e ajustar atributos manualmente
**Para que** eu refine o output da IA antes de usá-la em entrevistas

**Critérios de aceite:**

- Ficha exibe todos os blocos (demografia, OCEAN, Schwartz, expertise, narrativa, timeline, relacionamentos) em abas
- Edição salva versão (`PersonaVersion`) — últimas 10 versões acessíveis; restauração com um clique
- Badge "Editada" quando houver divergência do output original do LLM
- Compartilhar persona via link público somente-leitura opcional (expira em 7 dias)

**Atividades:**

_Backend_

- [ ] Migration `PersonaVersion(id, persona_id, snapshot jsonb, edited_by, edited_at)`
- [ ] Endpoints: `PUT /personas/:id`, `GET /personas/:id/versions`, `POST /personas/:id/versions/:vid/restore`, `POST /personas/:id/share` (gera token)
- [ ] Link público → `GET /public/personas/:token` retorna snapshot read-only sem exigir auth (valida token + expiração + RLS bypass controlado)

_Frontend (web)_

- [ ] Integrar [features/review](../apps/web/src/features/review/) com endpoints de edição
- [ ] Histórico de versões em drawer lateral com diff visual dos campos alterados

_Testes_

- [ ] Editar e restaurar versão anterior repõe exatamente o snapshot
- [ ] Link público expirado retorna 410

---

## Épico 5 — Pesquisa qualitativa

### US-010 · Criação de roteiro de pesquisa

**Como** researcher
**Quero** montar um roteiro com objetivo, perguntas e personas respondentes
**Para que** a IA conduza entrevistas consistentes

**Critérios de aceite:**

- Campos: título, objetivo, hipóteses (opcional), bloco de perguntas (1–20), personas respondentes (selecionadas de uma audiência ou mix de audiências)
- Pergunta suporta tipos: aberta, likert 1–5, múltipla escolha, ranking
- Pré-teste: rodar 1 persona no roteiro e exibir o resultado antes de disparar o lote
- Roteiro duplicável

**Atividades:**

_Backend_

- [ ] Migration `Research(id, tenant_id, workspace_id, title, objective, hypotheses text, questions jsonb, status, created_by)`; `ResearchRespondent(research_id, persona_id)`
- [ ] Endpoints: CRUD + `POST /research/:id/dry-run` (1 persona, não conta no lote)
- [ ] Validação: research com `status != 'draft'` não aceita edição de perguntas

_Frontend_

- [ ] Editor de roteiro com preview das perguntas e drag-and-drop para ordenar
- [ ] Seletor de respondentes com filtros (OCEAN, demografia)

_Testes_

- [ ] Dry-run não altera contadores de `Research`; custo cobrado mas marcado `is_dry_run = true`

---

### US-011 · Execução de entrevistas em lote

**Como** researcher
**Quero** disparar a pesquisa e acompanhar o progresso das entrevistas
**Para que** eu veja as respostas sendo geradas em tempo real

**Critérios de aceite:**

- Status da pesquisa: `draft` → `running` → `done` | `failed` | `cancelled`
- WebSocket emite progresso por respondente (`interview.completed`, `interview.failed`) no canal `research:{researchId}`
- Retry automático por respondente (até 3 tentativas) em falhas transitórias do LLM — controlado pela Step Functions `RunResearch`
- Cancelamento (`StopExecution`) preserva entrevistas já concluídas
- Custo total exibido ao final (soma de `UsageEvent`)

**Atividades:**

_Backend (api-app)_

- [ ] `StartResearchUseCase` marca `Research.status = 'running'` e inicia Step Functions `RunResearch` com `{ researchId, respondentIds[], tenantId }`
- [ ] Step Functions faz fan-out para `sqs-ai`: 1 mensagem por respondente; worker AI API processa e responde via `SendTaskSuccess` (callback pattern); estado `WaitForAllInterviews` completa quando todos responderam ou atingiram timeout
- [ ] Ao final, a mesma state machine encadeia `SynthesizeResearch` (sem intervenção do usuário, conforme US-012)
- [ ] Migration `Interview(id, research_id, persona_id, status, total_tokens, cost_usd, completed_at, failure_reason)` e `InterviewResponse(interview_id, question_ordinal, answer_text, answer_scalar, latency_ms)`

_Backend (api-ia)_

- [ ] Endpoint `POST /ia/interview/run` com streaming interno; system prompt cacheado; persona profile enviada com `cache_control: ephemeral` (reutilizado em todas as perguntas da mesma entrevista)
- [ ] Regra de coerência: persona recebe no system prompt **apenas** seu próprio profile; nunca vê respostas de outros respondentes

_Frontend_

- [ ] Integrar [features/research](../apps/web/src/features/research/) com WebSocket (canal `research:{id}`)
- [ ] Tabela de respondentes com status por linha e tooltip de erro em falhas

_Testes_

- [ ] Cancelar pesquisa em andamento: workers recebem sinal e param antes da próxima pergunta; entrevistas já concluídas ficam íntegras
- [ ] Falha em 1 entrevista não falha a pesquisa inteira; retry é executado; após 3 falhas a entrevista é marcada `failed` e a pesquisa segue

---

### US-012 · Síntese assistida dos resultados

**Como** researcher
**Quero** uma síntese automática das respostas agrupada por tema
**Para que** eu identifique padrões sem ler todas as entrevistas uma a uma

**Critérios de aceite:**

- Síntese gera: blocos de resumo por pergunta + clusters de respondentes (k=3–6 conforme variância)
- Cada cluster tem: nome sugerido, critérios distintivos, lista de personas membros e quote representativa
- Pesquisador pode editar blocos e nomes de clusters; síntese versionada (últimas 5)
- Exportação em PDF, Markdown, CSV e JSON

**Notas técnicas:**

- Clustering por embeddings das respostas + `hdbscan`; se menos de 3 clusters naturais, usar `kmeans` com k sugerido pelo LLM

**Atividades:**

_Backend_

- [ ] Migration `Synthesis(id, research_id, version, blocks jsonb, clusters jsonb, generated_at, edited_by)`
- [ ] Worker `SynthesizeResearchWorker` em `QUEUES.SYNTHESIZE_RESEARCH`
- [ ] Endpoints: `POST /research/:id/synthesize`, `PUT /research/:id/synthesis`, `GET /research/:id/synthesis/export?format=`

_Backend (api-ia)_

- [ ] Endpoint `POST /ia/synthesis/cluster` (embedding + hdbscan) e `POST /ia/synthesis/summarize` (Claude com tool `emit_blocks`)

_Frontend_

- [ ] Renderizar blocos e clusters (layout já mockado em `features/research`)
- [ ] Botão "Exportar" com seletor de formato

_Testes_

- [ ] Exportação CSV tem 1 linha por resposta individual; JSON contém síntese + dados brutos; Markdown é legível em pull requests

---

## Épico 6 — Creations (artefatos publicáveis)

### US-013 · Publicar persona, pesquisa ou cluster como creation

**Como** researcher
**Quero** publicar artefatos finalizados como "creations" reutilizáveis
**Para que** outros membros do workspace consumam sem refazer o trabalho

**Critérios de aceite:**

- Tipos suportados: `persona`, `research`, `cluster`
- Creation tem título, descrição, tags e preview; sempre imutável (alterar a fonte não altera a creation — snapshot)
- Listagem em [features/creations](../apps/web/src/features/creations/) com filtros por tipo, tags e autor
- Creation pode ser anexada ao RAG do workspace (1 clique) — virando asset com `kind = 'creation'`

**Atividades:**

_Backend_

- [ ] Migration `Creation(id, tenant_id, workspace_id, kind, title, description, tags text[], snapshot jsonb, source_id, source_type, created_by)`
- [ ] Endpoints CRUD + `POST /creations/:id/attach-to-rag`

_Frontend_

- [ ] Botão "Publicar como creation" em fichas de persona, pesquisa e cluster
- [ ] Página de listagem com busca por tags e filtros

_Testes_

- [ ] Editar persona após publicar não altera snapshot da creation
- [ ] Anexar creation ao RAG enfileira indexação normalmente (é um asset como qualquer outro)

---

## Épico 7 — Onboarding e ativação

### US-014 · Dados de exemplo no primeiro acesso

**Como** novo usuário
**Quero** ver o sistema preenchido com dados reais de exemplo
**Para que** eu entenda o produto antes de configurar qualquer coisa

**Critérios de aceite:**

- Primeiro login exibe: 1 workspace de exemplo com 1 audiência, 3 personas, 1 pesquisa concluída com síntese
- Banner discreto: "Você está vendo dados de exemplo. Crie seu primeiro workspace real para começar."
- Exemplos removidos progressivamente nos eventos `first_real_workspace_created`, `first_real_audience_created`, etc.
- Dados com `is_example = true` excluídos de métricas internas e usage

**Atividades:**

_Backend_

- [ ] Job `seed-example-data` disparado no `RegisterTenantUseCase` — popula dados com `is_example = true`
- [ ] Worker `cleanup-example-data` escuta `EVENTS.FIRST_REAL_*` e remove seletivamente
- [ ] `GET /tenants/me` expõe flag `has_example_data`

_Frontend_

- [ ] Banner com CTA "Criar workspace real" que abre o modal de criação
- [ ] Banner desaparece sozinho quando `has_example_data = false`

_Testes_

- [ ] Dashboard e contadores de usage ignoram `is_example = true`
- [ ] Criar primeiro workspace real remove os exemplos correspondentes (mas não os de outras entidades)

---

### US-015 · Tour guiado de 4 passos

**Como** novo usuário
**Quero** ser guiado pela sequência mínima de ativação
**Para que** eu chegue ao "aha moment" sem suporte humano

**Critérios de aceite:**

- Sequência: (1) criar workspace → (2) definir audiência → (3) gerar personas → (4) rodar pesquisa
- Cada passo é um banner contextual com CTA direto e botão "Pular"
- Barra de progresso "X de 4" fixa no topo; some ao completar ou dispensar todos

**Atividades:**

_Backend_

- [ ] Migration `OnboardingProgress(tenant_id, step1_done, step2_done, step3_done, step4_done, dismissed_steps jsonb, updated_at)`
- [ ] Endpoints: `GET /onboarding/status`, `POST /onboarding/dismiss/:step`
- [ ] Flags atualizadas automaticamente nos eventos correspondentes

_Frontend_

- [ ] Integrar com [features/setup](../apps/web/src/features/setup/) — substituir mocks
- [ ] Banner sticky no topo do app enquanto existir passo ativo

_Testes_

- [ ] Dispensar passo 2 mantém passo 3 invisível até o evento correspondente
- [ ] Recarga da página preserva estado do onboarding

---

## Épico 8 — Configurações e cobrança

### US-016 · Gestão de membros do workspace

**Como** admin do workspace
**Quero** adicionar e remover membros e trocar seus papéis
**Para que** eu controle acesso por projeto

**Critérios de aceite:**

- Adicionar membro do tenant ao workspace com role `admin | researcher | viewer`
- Remover membro não apaga o histórico de ações dele
- Último admin do workspace não pode ser removido (409 com mensagem clara)

**Atividades:**

_Backend_

- [ ] Endpoints: `POST /workspaces/:id/members`, `PUT /workspaces/:id/members/:userId`, `DELETE /workspaces/:id/members/:userId`
- [ ] Guard que valida permissão apenas com base em `WorkspaceMember.role_in_workspace` (role no tenant não implica no workspace)

_Frontend_

- [ ] Integrar [features/settings/members](../apps/web/src/features/settings/) com endpoints

_Testes_

- [ ] Remover último admin retorna 409
- [ ] Membro removido perde acesso imediatamente (cache de permissão invalidado)

---

### US-017 · Uso e custos por tenant

**Como** admin
**Quero** ver quanto foi gasto em IA no mês corrente e o limite do plano
**Para que** eu evite estouro de orçamento

**Critérios de aceite:**

- Métricas por mês corrente: personas geradas, entrevistas concluídas, chat messages, tokens totais, custo USD estimado
- Alerta no banner ao atingir 80% do limite do plano; bloqueio em 100% com CTA para upgrade
- Exportação CSV da tabela de uso detalhado (1 linha por request ao LLM)

**Notas técnicas:**

- `UsageEvent(id, tenant_id, user_id, kind, input_tokens, output_tokens, cost_usd, cached_tokens, created_at)` preenchido em todo wrapper de LLM
- **Cache hit** descontado do custo (usar campo `cached_tokens` da resposta do Anthropic)

**Atividades:**

_Backend_

- [ ] Migration `UsageEvent` com índice em `(tenant_id, created_at)`
- [ ] Wrapper Python (`llm_client.py`) grava `UsageEvent` após cada chamada — **obrigatório** para toda chamada à Anthropic
- [ ] Endpoints: `GET /usage/summary?month=`, `GET /usage/events?page=` (paginado, limit ≤ 100)
- [ ] Endpoint `GET /usage/export.csv`
- [ ] Hook no wrapper: se `tenant.usage_month_usd > tenant.plan_limit_usd` → rejeitar nova chamada com `UsageLimitExceededError` (402)

_Frontend_

- [ ] Integrar [features/settings/usage](../apps/web/src/features/settings/) — substituir mocks
- [ ] Banner 80% e modal 100% com link para upgrade

_Testes_

- [ ] `cached_tokens` de 1000 reduz o custo do evento na mesma proporção que o Anthropic informa
- [ ] Ao ultrapassar limite, nova chamada retorna 402; retry após upgrade funciona

---

### US-018 · Seleção de modelo por tenant (Claude default)

**Como** admin
**Quero** escolher o modelo padrão das gerações (Claude Opus/Sonnet/Haiku) ou GPT-4 como fallback
**Para que** eu ajuste custo vs qualidade ao meu caso

**Critérios de aceite:**

- Default: `claude-sonnet-4-6` (bom equilíbrio custo/qualidade)
- Downgrade para `claude-haiku-4-5` reduz custo ~4x em pré-visualizações
- Mudança de modelo só afeta gerações futuras; personas antigas mantêm `model_id` histórico no snapshot

**Atividades:**

_Backend_

- [ ] Coluna `Tenant.default_model` com enum dos modelos suportados
- [ ] `LLMClient` lê o modelo do tenant atual em cada request
- [ ] Personas, entrevistas e sínteses gravam `model_id` usado na geração

_Frontend_

- [ ] Integrar [features/settings/models](../apps/web/src/features/settings/) — substituir mocks

---

## Épico 9 — Feature flags e rastreamento

### US-019 · Feature flags por tenant e usuário

**Como** admin da plataforma
**Quero** ligar/desligar funcionalidades por tenant, usuário ou globalmente
**Para que** eu faça rollouts graduais sem novo deploy

**Critérios de aceite:**

- Escopo `GLOBAL | PER_TENANT | PER_USER`; precedência `USER > TENANT > GLOBAL`; flag inexistente retorna `false`
- Backend retorna 403 `FEATURE_DISABLED` antes de entrar no use case
- Frontend **remove do DOM** os elementos de UI vinculados a flag desligada (não apenas `display:none`)
- Invalidação em ≤ 5s via SNS topic `flags-invalidate` consumido pelos serviços (ou Redis pub/sub no ElastiCache, conforme decisão final de cache)
- Toda alteração auditada: quem, quando, valor anterior

**Atividades:**

_Backend_

- [ ] Migration `FeatureFlag(key, description, scope, enabled_by_default)` e `FeatureFlagOverride(flag_key, tenant_id?, user_id?, enabled)` — fora do RLS, acessadas via service role
- [ ] `EvaluateFeatureFlagUseCase` com precedência `USER > TENANT > GLOBAL`
- [ ] `FeatureFlagGuard` + decorator `@RequiresFlag(key)`
- [ ] Endpoints: `GET /feature-flags/me`, admin `POST /admin/feature-flags`, `PATCH /admin/feature-flags/:key/overrides`
- [ ] `FEATURE_FLAGS` constante em `config/constants.ts`
- [ ] Cache DynamoDB ou ElastiCache Redis com TTL 60s; publicar em SNS `flags-invalidate` ao salvar override; cada serviço se inscreve e derruba o próprio cache local

_Frontend_

- [ ] `FeatureFlagContext` carregado no bootstrap; hook `useFeatureFlag(key)`
- [ ] Componente `<FeatureGuard flagKey="...">` remove filhos do DOM quando off

_Testes_

- [ ] Override de tenant `true` sobre global `false` resulta em `true` para aquele tenant
- [ ] Override criado para tenant A não vaza para tenant B
- [ ] Alterar override invalida cache em ≤ 5s na próxima leitura

---

### US-020 · Instrumentação dos eventos de ativação

**Como** produto
**Quero** registrar os 8 eventos de ativação de cada tenant
**Para que** a equipe saiba onde cada beta está no funil

**Critérios de aceite:**

- Eventos: `first_login`, `first_real_workspace_created`, `first_knowledge_asset_indexed`, `first_real_audience_created`, `first_personas_generated`, `first_research_started`, `first_research_completed`, `first_creation_published`
- Cada evento registra `tenant_id`, `user_id`, `event_name`, `occurred_at`, `metadata` (jsonb)
- Painel interno `role = platform_admin` lista tenants com timestamps de cada evento
- Alerta Slack para o fundador: tenant em `first_real_audience_created` sem chegar em `first_research_started` em 72h

**Atividades:**

_Backend_

- [ ] Migration `ActivationEvent(id, tenant_id, user_id, event_name, occurred_at, metadata jsonb)`
- [ ] `ActivationService.track(...)` usado nos pontos apropriados de cada use case
- [ ] CRON diário `activation-alert` às 9h (timezone do tenant ou America/Sao_Paulo como default)
- [ ] Endpoint interno `GET /internal/activation-funnel` (protegido por `platform_admin`)

_Testes_

- [ ] Fluxo completo de cadastro → criação → primeira pesquisa gera os 8 eventos na ordem correta
- [ ] `first_personas_generated` não é disparado para personas com `is_example = true`

---

## Definição de pronto (DoD) — Fase 1

Toda história está pronta quando:

**Código e arquitetura (conforme [best-practices.md](best-practices.md))**

- [ ] Lógica de negócio concentrada em use cases e domain services; controllers recebem e delegam; repositórios só persistem
- [ ] Nenhuma regra de domínio duplicada — duplicação é extraída antes do merge
- [ ] Nomes de fila e evento em `config/constants.ts`; nenhuma string literal espalhada
- [ ] Erros tipados em `DomainError`; zero `throw new Error(...)` genérico em use cases
- [ ] Schemas Zod em `@aira/shared-types`, reutilizados por NestJS e frontend sem duplicação

**Testes (pirâmide 70/20/10)**

- [ ] Use cases cobertos por testes unitários com repositórios em memória; execução < 1ms cada
- [ ] Repositórios Prisma cobertos por integração com Postgres real
- [ ] Fluxo crítico E2E: `criar audiência → gerar personas → rodar pesquisa → sintetizar → publicar creation` via HTTP real
- [ ] Teste de isolamento de tenant em todo repositório novo

**Segurança e dados**

- [ ] Toda query recebe `tenantId` explícito + RLS no banco (defesa em profundidade)
- [ ] Paginação com `limit ≤ 100` validado no schema Zod
- [ ] Validação de MIME/tamanho de upload no backend (não só no frontend)
- [ ] Nenhum segredo no código; variáveis validadas em `config/env.ts`
- [ ] Prompt caching habilitado em todo prompt > 1024 tokens que seja reaproveitado

**Pull request**

- [ ] Diff ≤ 400 linhas (se maior, quebrar por camada: migration → domain → application → presentation)
- [ ] Título no imperativo, descrição com o quê / por quê / como testar
- [ ] Sem `console.log`, sem TODO sem ticket, sem código morto

**Produto**

- [ ] Ao menos 1 aprovação em review
- [ ] Responsividade testada em 375px (iPhone SE) e 1440px (desktop)
- [ ] Loading, sucesso e erro implementados para cada ação
- [ ] Evento de ativação instrumentado quando aplicável
- [ ] `is_example = true` não vaza em métricas nem no painel de usage

---

## Sequência de desenvolvimento recomendada

```
Semanas 1–3    Stack local (docker-compose + LocalStack + smoke E2E) **em paralelo** com
               Infraestrutura AWS via Terraform (backend remoto S3+DynamoDB, módulos: network, rds,
               s3-buckets, s3-vectors, sqs, stepfunctions, lambda-ai-document, lambda-upload-api,
               lambda-websocket-dispatcher, apigateway-http, apigateway-websocket, ecs-cluster,
               ecs-service, keycloak, web-cloudfront, dynamodb, observability); RLS; Fastify guards;
               FastAPI+Anthropic; pipeline CI/CD (build+push ECR, terraform plan/apply)
Semanas 4–5    E1 (US-001 a 003) + E2 US-004 (workspaces básicos) + Upload API
Semanas 6–7    E2 US-005 a 006 (Lambda AI Document + Step Functions VectorizeAsset + chat WebSocket)
Semanas 8–9    E3 US-007 + E4 US-008 a 009 (audiência + Step Functions GenerateSyntheticPersonas)
Semanas 10–11  E5 US-010 a 012 (Step Functions RunResearch + síntese)
Semana 12      E6 US-013 (creations) + E7 US-014 a 015 (onboarding)
Semana 13      E8 US-016 a 018 (settings + usage) + E9 US-019 a 020 + buffer de bugs dos 15 betas
```

> O escopo cresceu 1 semana em relação à proposta anterior por causa da Upload API dedicada, da IaC Terraform com ambientes `staging` e `prod` separados, das state machines de Step Functions e da stack local em Docker Compose + LocalStack (pré-requisito para o smoke E2E no CI).

---

## Estimativas de esforço

| Épico                        | Histórias        | Esforço estimado                                                                                |
| ---------------------------- | ---------------- | ----------------------------------------------------------------------------------------------- |
| 1 — Autenticação e tenant    | US-001 a US-003  | 5 dias                                                                                          |
| 2 — Workspaces e RAG         | US-004 a US-006  | 8 dias                                                                                          |
| 3 — Audiências               | US-007           | 3 dias                                                                                          |
| 4 — Personas sintéticas      | US-008 a US-009  | 7 dias                                                                                          |
| 5 — Pesquisa qualitativa     | US-010 a US-012  | 9 dias                                                                                          |
| 6 — Creations                | US-013           | 2 dias                                                                                          |
| 7 — Onboarding               | US-014 a US-015  | 3 dias                                                                                          |
| 8 — Settings e cobrança      | US-016 a US-018  | 4 dias                                                                                          |
| 9 — Feature flags e ativação | US-019 a US-020  | 3 dias                                                                                          |
| **Total**                    | **20 histórias** | **~50 dias úteis** (inclui Upload API + Terraform + Docker Compose/LocalStack + Step Functions) |

---

## Critérios de saída da Fase 1

| Métrica          | Critério                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- |
| Ativação do core | ≥ 80% dos 15 tenants beta concluíram ao menos 1 pesquisa (audiência → personas → entrevistas → síntese → creation)   |
| NPS              | Média ≥ 40 com os 15 tenants beta, coletado via pesquisa no app no D+45                                              |
| Retenção W4      | ≥ 50% dos tenants com ≥ 1 ação em cada uma das 4 semanas do último mês                                               |
| Custo médio      | Custo médio de IA por pesquisa completa ≤ USD 2,50 (dado prompt caching e modelo Sonnet padrão)                      |
| Qualidade        | Zero bugs críticos (perda de dado, vazamento entre tenants, crash) por 2 semanas consecutivas antes do lançamento V2 |

---

_Aira Plataforma · Backlog Fase 1 · 2026-04-14 · atualizado com arquitetura cloud AWS (Diagrama de arquitetura Cloud.svg)_

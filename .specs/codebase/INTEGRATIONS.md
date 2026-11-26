# External Integrations

## AWS Services

### S3 (File Storage)
- **SDK**: `@aws-sdk/client-s3`
- **Bucket**: `S3_DOCUMENTS_BUCKET` (aira-documents-local)
- **Operations**: Multipart upload, presigned URLs, object deletion
- **URL signing**: CloudFront presigned URLs (primary) or S3 presigned (fallback)
- **Adapters**: `S3UploadService`, `S3StorageAdapter`

### S3 (Intermediate RAG Payloads)
- **Uso adicional**: payloads intermediários entre Lambdas (> 200 KB) são gravados em S3 e passados por referência
- **Bucket**: bucket intermediário separado do bucket de documentos
- **Motivo**: limite de payload do Step Functions (256 KB)

### SQS (Message Queue)
- **SDK**: `@aws-sdk/client-sqs`
- **Queues**: `SQS_AI_QUEUE_URL` (document indexing), `SQS_WEBSOCKET_DISPATCH_URL`
- **Operations**: SendMessage, ReceiveMessage, DeleteMessage
- **Polling**: 1s interval, max 5 messages, 120s visibility timeout

### Step Functions (Workflow Orchestration)
- **SDK**: `@aws-sdk/client-sfn` (TS — inicia execução), ASL definido em `state_machine.asl.json`
- **ARN**: `STEP_FUNCTION_VECTORIZE_ARN`
- **Pipeline**: ExtractText → ChunkText → CheckChunkCount → GenerateEmbeddings → CleanupIntermediate
- **Execution naming**: `vectorize-<uuid>`
- **Retry**: configurado para Lambda throttling e Bedrock throttling

### Bedrock (AI/ML)
- **SDK**: `@aws-sdk/client-bedrock-runtime` (TS — api-app), `boto3` (Python — rag-pipeline)
- **Embedding models**: Titan Embeddings v2 (1024d, padrão no rag-pipeline), Cohere Embed Multilingual v3 (fallback)
- **LLM models**: Amazon Nova (pro/lite/micro), Anthropic Claude via Bedrock
- **Adapter pattern** (api-app): `BedrockEmbeddingAdapter`, `OpenAIEmbeddingAdapter`, `AzureEmbeddingAdapter`
- **Batch** (rag-pipeline): 10 chunks por chamada Bedrock (otimização de custo)

### Textract (OCR)
- **SDK**: `@aws-sdk/client-textract`
- **Operations**: StartDocumentTextDetection, GetDocumentTextDetection (async)
- **Input**: S3 object reference
- **Fallback**: pdf-parse npm package (local)

### CloudFront (URL Signing)
- **SDK**: `@aws-sdk/cloudfront-signer`
- **Config**: `CLOUDFRONT_DOMAIN`, `CLOUDFRONT_KEY_PAIR_ID`, `CLOUDFRONT_PRIVATE_KEY`
- **TTL**: `SIGNED_URL_EXPIRES_IN` (default 3600s)

### SES (Email)
- **Transport**: Nodemailer via SMTP
- **Config**: `SES_SMTP_HOST`, `SES_SMTP_PORT`, `SES_SMTP_USER`, `SES_SMTP_PASS`
- **From**: `SES_FROM_EMAIL`

### DynamoDB (WebSocket Connections)
- Used by WebSocket Lambda handlers for connection state

### Secrets Manager
- Used by RAG Lambda for database credentials retrieval
- **api-ai-squad**: fonte de config de primeira classe no boot (`adapters/config/aws_secret_source.py`,
  pydantic-settings source). Precedência `init > AWS Secret > env > .env` — **o secret vence a env**.
  Traz as credenciais de LLM (`LLM_PROVIDER`, `AZURE_OPENAI_*`) e, desde 2026-07-19, `DATABASE_URL`.
  ⚠ `DATABASE_URL` **ainda não existe** em secret nenhum deste serviço (pendência de provisionamento).

## Identity & Access

### Keycloak (OIDC Provider)
- **Realm**: `aira`
- **Clients**: `KeycloakAuthClient` (token exchange), `KeycloakAdminClient` (user management)
- **Protocol**: OpenID Connect 1.0
- **Operations**: Authenticate, refresh, logout, admin CRUD
- **JWKS**: `https://{base}/realms/{realm}/protocol/openid-connect/certs`

### Google OAuth 2.0
- **Flow**: Authorization Code via Keycloak bridge
- **Client**: `GoogleAuthClient`
- **Use**: SSO initiation from `/auth/google`

## AI/ML Providers

### Anthropic (direto — api-personas)
- **SDK**: `anthropic>=0.39.0` (Python)
- **App**: `api-personas-sinteticas-quali` exclusivamente
- **Client**: `app/services/llm_client.py`
- **Uso**: Claude para geração de personas sintéticas qualitativas
- **Nota**: usa Anthropic SDK direto (não via Bedrock) — chave API separada

### OpenAI (fallback — api-app)
- **SDK**: `openai` npm (v6.37.0)
- **Adapter**: `OpenAIEmbeddingAdapter`
- **Activation**: `EMBEDDING_PROVIDER=openai`

### Azure OpenAI (fallback — api-app)
- **Adapter**: `AzureEmbeddingAdapter`
- **Activation**: `EMBEDDING_PROVIDER=azure`
- **Config**: `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_EMBEDDING_DEPLOYMENT`

### Azure OpenAI (agentes — api-ai-squad)
- **SDK**: `langchain-openai` (Python), orquestrado por `langgraph`
- **App**: `api-ai-squad` (motor de squad multi-agente)
- **Config**: `LLM_PROVIDER`, `LLM_MODEL`, `AZURE_OPENAI_*` — via AWS Secret Manager (mesmas envs da `personas-quali`)
- **Nota**: substituiu o LM Studio local. Exige **VPN** — por isso nenhuma execução de sessão
  ponta-a-ponta é verificável fora dela.

## Persistência por serviço (Postgres)

| Serviço | Schema | Driver(s) | Migrations |
|---------|--------|-----------|------------|
| api-app | `public` | Prisma 7.8 + @prisma/adapter-pg | Prisma |
| api-personas-sinteticas-quali | `personas` | SQLAlchemy async + asyncpg | Alembic (psycopg2) |
| api-ai-squad | `ai_squad` | asyncpg (app) + **psycopg3** (checkpoint LangGraph) + psycopg2 (Alembic) | Alembic (psycopg2) + `AsyncPostgresSaver.setup()` |
| rag-pipeline-aws | `public` (pgvector) | psycopg (Lambda) | — |

O `api-ai-squad` é o único com **três drivers e dois pools de longa duração** sobre o mesmo
`DATABASE_URL`: o checkpointer do LangGraph é acoplado a psycopg v3 e não compartilha conexão
com o asyncpg da aplicação. As 4 tabelas de checkpoint são criadas pelo `setup()` do saver
(não pelo Alembic) e ficam em `ai_squad` por `options=-csearch_path=ai_squad` no pool.
Cada serviço tem o **seu** `alembic_version`, dentro do próprio schema.

## Local Development Emulation

| AWS Service | Local Tool | Port |
|-------------|-----------|------|
| S3, SQS, DynamoDB, Lambda, Step Functions | Ministack | 4566 |
| PostgreSQL | Docker | 5432 |
| Redis | Docker | 6379 |
| Keycloak | Docker | 8080 |
| Email (SMTP) | Mailhog | 1025 (SMTP), 8025 (UI) |

## Integration Map

```
Frontend (web)
    │
    ▼
API Gateway ──JWT──► Keycloak (JWKS)
    │         └─── bloqueia /app/internal/* (ARP-05)
    │
    ├──► api-auth ──► Keycloak Auth + Keycloak Admin
    │              ──► Google OAuth
    │              ──► Redis (token blacklist)
    │              ──► SES (email reset)
    │              ──► api-app (provisionamento de usuário)
    │
    ├──► api-app ──► PostgreSQL + pgvector (Prisma 7.8)
    │              ──► S3 (uploads de documentos)
    │              ──► CloudFront (URLs assinadas)
    │              ──► SQS (eventos de indexação)
    │              ──► Step Functions (inicia pipeline RAG)
    │
    ├──► api-personas ──► Anthropic SDK (Claude direto)
    │
    └──► api-ai-squad (proxy /squad, identidade x-tenant-id/x-user-sub injetada pelo gateway)
                   ──► Azure OpenAI (langchain-openai + LangGraph)
                   ──► PostgreSQL schema `ai_squad` (sessões + artefatos, asyncpg)
                   ──► PostgreSQL schema `ai_squad` (checkpoint do grafo, psycopg3 — pool próprio)
                   ──► disco local (só `visuals/*.html`)
                   ──► corpus externo CREW_CONTENT (markdown read-only, provisionado por env)

Step Functions Pipeline (rag-pipeline-aws):
    Lambda: extract_text   ──► S3 (lê PDF) + pypdf
                           ──► S3 intermediário (payload > 200 KB)
    Lambda: chunk_text     ──► LangChain text splitter
    Lambda: CheckChunkCount (choice state — zero chunks → abort)
    Lambda: embed_and_store ──► Bedrock Titan Embeddings v2 (1024d)
                            ──► pgvector (tabela rag_vectors, RLS por tenant_id)
    Lambda: cleanup_intermediate ──► S3 intermediário (deleta objetos temporários)
```

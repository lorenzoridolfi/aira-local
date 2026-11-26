# Tech Stack

**Analyzed:** 2026-06-05 · **Atualização parcial:** 2026-07-19 (`api-ai-squad` — motor
LangGraph e sua persistência Postgres; ver `ai-squad-sessoes-persistencia`)

## Runtime & Language

| Layer | Technology | Version |
|-------|-----------|---------|
| Node.js | LTS | >= 20.11.0 (recommend 24.12+) |
| TypeScript | 5.9.3 | Strict mode |
| Python | 3.11+ (Lambda: 3.12) | FastAPI, Lambda |
| Package Manager | pnpm | 9.12.0 |
| Build Orchestrator | Turborepo | 2.9.9 |

## Applications

| App | Framework | Port | Purpose |
|-----|-----------|------|---------|
| web | React 19 + Vite 6 | 5173 | SPA frontend |
| api-gateway | Fastify 5 | 3000 | BFF/reverse proxy |
| api-app | NestJS 10.4 (Express) | 3001 | Core business logic (DDD) |
| api-auth | NestJS 10.4 (Express) | 3002 | Keycloak + SSO |
| rag-pipeline-aws | Python Lambdas (`infra/lambdas/rag-pipeline-0N-*/`) | — | RAG pipeline (Step Functions) |
| api-personas-sinteticas-quali | FastAPI | 8000 | AI synthetic personas (MVP scaffold) |
| api-ai-squad | FastAPI + LangGraph (hexagonal src-flat) | 5803 | Motor de orquestração multi-agente (SSE) |
| docs | Astro 6.1.4 + React | — | Design system catalog |

> `api-ai-squad` **deixou de ser** o CRUD Squad/Agent original (removido em `7f4d846e`) e
> hoje hospeda o motor LangGraph. Desde 2026-07-19 ele voltou a ter banco — ver abaixo.

## Database & Persistence

| System | Technology | Purpose |
|--------|-----------|---------|
| Relational DB | PostgreSQL 14+ | Primary store |
| Vector DB (RAG) | pgvector on RDS | RAG pipeline storage (embeddings via Bedrock Titan v2) |
| ORM | Prisma 7.8.0 + @prisma/adapter-pg | api-app only |
| Vector DB | pgvector (extension) | Embeddings + similarity search (api-app + RAG) |
| Cache | Redis 7 (ioredis) | Token cache (api-auth) |
| ORM (Python) | SQLAlchemy 2.0 async + asyncpg | api-personas-sinteticas-quali, api-ai-squad |
| Migrations (Python) | Alembic (psycopg2), um `alembic_version` por schema | api-personas-sinteticas-quali (`personas`), api-ai-squad (`ai_squad`) |

### `api-ai-squad` — três drivers de Postgres, dois pools (2026-07-19)

O serviço **não é mais** "filesystem + SQLite". As sessões (metadado), os artefatos de
fase (markdown) e o checkpoint do LangGraph vivem em Postgres, no schema dedicado
`ai_squad`. Só os **visuais** (`visuals/*.html`) continuam em disco.

| Caminho | Driver | Scheme | Quem cria as tabelas |
|---------|--------|--------|----------------------|
| Aplicação (`ai_squad.sessions`, `ai_squad.session_artifacts`) | SQLAlchemy 2.0 async + **asyncpg** | `postgresql+asyncpg://` | Alembic |
| Checkpoint do grafo (`AsyncPostgresSaver`) | **psycopg 3** (LGPL, aceita) | `postgresql://` | `saver.setup()` no boot |
| Migrations | **psycopg2** | `postgresql://` | — |

Os dois primeiros são **pools de longa duração distintos sobre o mesmo `DATABASE_URL`**,
criados no `lifespan` e fechados no shutdown: o `AsyncPostgresSaver` do LangGraph é
acoplado a psycopg3 (`autocommit=True`, `row_factory=dict_row`, `prepare_threshold=0`) e
não compartilha conexão com o asyncpg da aplicação. O pacote Python do checkpointer não
tem opção de schema — as 4 tabelas de checkpoint caem no `search_path`, fixado por
`options=-csearch_path=ai_squad` nos kwargs do pool.

`DATABASE_URL`/`DB_SCHEMA` são as únicas envs do serviço **sem** o prefixo `CREW_`, para
casarem com a chave homônima do secret. Precedência: `init > AWS Secret Manager > env > .env`
— **o secret vence a env**.

## Frontend Stack

| Category | Technology |
|----------|-----------|
| Framework | React 19 |
| Bundler | Vite 6 |
| CSS | Tailwind CSS 4.2.2 |
| Components | Radix UI + @aira/ui |
| Routing | react-router 7.14.0 |
| Forms | react-hook-form 7.72.1 |
| Rich Text | @tiptap/* |
| Charts | recharts 3.8.1 |
| Icons | lucide-react |
| Animations | motion 12.38.0 |
| Toasts | sonner 2.0.7 |

## Infrastructure & Cloud (AWS)

| Service | Purpose |
|---------|---------|
| S3 | File storage (documents + RAG intermediate payloads) |
| SQS | Message queues + DLQs |
| Step Functions | Document vectorization orchestration |
| Lambda | RAG pipeline + WebSocket handlers |
| Bedrock | Embeddings (Titan v2 via Application Inference Profile) + LLM (Nova/Claude) |
| Textract | OCR/text extraction |
| CloudFront | Presigned URLs |
| SES | Email delivery |
| DynamoDB | WebSocket connections |
| Secrets Manager | Credentials (Lambda) |
| CDK 2.165.0 | Infrastructure as Code |

## Authentication

| Component | Technology |
|-----------|-----------|
| Identity Provider | Keycloak (realm: aira) |
| SSO | Google OAuth via Keycloak |
| JWT Verification | @fastify/jwt + get-jwks |
| Password Reset | Redis-cached tokens + SES email |

## Testing

| Framework | Scope |
|-----------|-------|
| Vitest 4.1.4 | Primary (api-app unit+e2e, api-auth, api-gateway, web, docs) |
| Jest 29.7.0 | Legacy (api-app unit tests — migração incompleta) |
| pytest | Python services (rag-pipeline-aws, api-personas, api-ai-squad) |
| pytest marcador `pg` | Baterias que exigem Postgres descartável, em alvo separado do gate default (`pnpm test:pg`) — api-personas-sinteticas-quali, api-ai-squad |
| @testing-library/react | Frontend components (web) |
| supertest | HTTP integration tests (api-app) |
| aws-sdk-client-mock | AWS SDK mocking (api-app) |
| moto[s3] | S3 mocking para pytest (rag-pipeline-aws) |

## Development Tools

| Tool | Purpose |
|------|---------|
| Docker Compose | Local infra (Postgres, Keycloak, Redis, Ministack, Mailhog) |
| Ministack | AWS emulation (S3, SQS, DynamoDB, Lambda, StepFunctions) |
| ESLint 9.10.0 | Linting (TS + React + Unicorn) |
| Prettier 3.8.3 | Formatting (100 chars, 2-space) |
| Encrypted Vault | Secrets management (scripts/dev/envs.enc) |

## AI / LLM Providers

| Provider | SDK | Scope |
|----------|-----|-------|
| AWS Bedrock | `@aws-sdk/client-bedrock-runtime` (TS), `boto3` (Python) | Embeddings (Titan v2) + LLM (Nova, Claude) — api-app + rag-pipeline |
| Anthropic | `anthropic>=0.39.0` (Python) | Claude direto — api-personas-sinteticas-quali |
| OpenAI | `openai@^6.37.0` (TS) | Embedding fallback — api-app |
| Azure OpenAI | adapter TS | Embedding fallback — api-app |
| Azure OpenAI | `langchain-openai` + `langgraph` (Python) | LLM dos agentes — api-ai-squad (`LLM_PROVIDER`/`AZURE_OPENAI_*` via AWS Secret Manager) |

## Shared Packages

| Package | Purpose |
|---------|---------|
| @aira/tsconfig | TypeScript base configs |
| @aira/eslint-config | Shared ESLint rules |
| @aira/shared-types | Zod schemas + TS types (contracts) |
| @aira/ui | Component library (Radix-based) |
| @aira/design-tokens | OKLCH color system + Tailwind preset |

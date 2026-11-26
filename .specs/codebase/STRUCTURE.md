# Project Structure

```
aira-plataform/
├── .github/workflows/          # CI/CD (ci.yml, cdk.yml)
├── .claude/                    # Claude Code config + skills
├── .specs/                     # TLC spec-driven docs
│   ├── project/                # PROJECT.md, ROADMAP.md, STATE.md
│   ├── codebase/               # This documentation
│   └── features/               # Feature specs
│
├── apps/
│   ├── api-app/                # NestJS — Core business API (DDD)
│   │   ├── src/
│   │   │   ├── domain/         # Entities, value objects, errors (17 domínios)
│   │   │   │   └── subscription-cycle/  # (novo) SubscriptionCycle entity + repository
│   │   │   ├── application/    # Use cases + port interfaces (55 use cases, 10 ports)
│   │   │   ├── infrastructure/ # Prisma repos, AWS SDK adapters
│   │   │   │   ├── persistence/  # 14 PrismaRepositories + mocks
│   │   │   │   ├── vectors/      # pgvector + embedding adapters (Bedrock, OpenAI, Azure)
│   │   │   │   ├── storage/      # S3 + CloudFront presigner
│   │   │   │   ├── text/         # Textract + pdf-parse
│   │   │   │   ├── queue/        # SQS + Step Functions
│   │   │   │   └── prisma/       # PrismaService + UserRepository
│   │   │   ├── presentation/   # Controllers, DTOs, filters, middleware
│   │   │   │   ├── admin/        # 9 controllers admin
│   │   │   │   │   └── internals/  # (novo) métricas internas
│   │   │   │   └── [domínio]/    # documents, uploads, workspaces, users, email-templates
│   │   │   └── common/         # Guards (GatewayContextGuard, RolesGuard), decorators
│   │   ├── prisma/             # Schema + migrations
│   │   ├── sql/                # Raw SQL scripts
│   │   ├── test/
│   │   │   ├── integration/    # Vitest integration (4 suites, real NestJS + supertest)
│   │   │   └── e2e/            # Vitest E2E (8 suites, AWS SDK mocked)
│   │   ├── jest.config.ts               # Jest — unit (legado)
│   │   ├── vitest.config.ts             # Vitest — unit
│   │   ├── vitest.integration.config.ts # Vitest — integration
│   │   ├── vitest.e2e.config.ts         # Vitest — E2E
│   │   └── Dockerfile
│   │
│   ├── api-auth/               # NestJS — Authentication (Keycloak)
│   │   ├── src/
│   │   │   ├── application/    # Use cases (7) + utils (JWT)
│   │   │   ├── domain/         # Errors + ports (6 interfaces)
│   │   │   ├── infrastructure/
│   │   │   │   ├── keycloak/   # KeycloakAuthClient + KeycloakAdminClient
│   │   │   │   ├── google/     # GoogleAuthClient
│   │   │   │   ├── redis/      # RedisTokenClient (blacklist)
│   │   │   │   ├── mailer/     # SesMailerClient
│   │   │   │   └── app/        # AppProvisionClient (HTTP → api-app)
│   │   │   └── presentation/   # AuthController (8 rotas) + filters + middleware
│   │   └── Dockerfile
│   │
│   ├── api-gateway/            # Fastify — BFF / Reverse Proxy
│   │   ├── src/
│   │   │   ├── plugins/        # auth (JWT/JWKS), tenant-context, block-internal, correlation-id
│   │   │   ├── routes/         # documents/upload.route.ts (multipart streaming)
│   │   │   ├── services/       # upstream-uploader.ts
│   │   │   ├── errors/         # app-error.ts, error-handler.ts
│   │   │   └── config/         # env.ts (Zod), constants.ts
│   │   └── Dockerfile
│   │
│   ├── api-personas-sinteticas-quali/  # FastAPI — AI Service (Python, MVP scaffold)
│   │   ├── app/
│   │   │   ├── config/         # settings.py (Pydantic), constants.py
│   │   │   ├── middleware/     # tenant_context.py
│   │   │   ├── services/       # llm_client.py (Anthropic SDK)
│   │   │   ├── main.py         # FastAPI app + /health
│   │   │   └── logging_config.py
│   │   ├── tests/              # pytest (1 arquivo: test_health.py)
│   │   ├── pyproject.toml      # uv dependencies
│   │   └── Dockerfile
│   │
│   ├── rag-pipeline-aws/       # Python — RAG Lambda Pipeline (SAM)
│   │   ├── lambdas/
│   │   │   ├── extract_text/   # handler.py — pypdf, large payload → S3
│   │   │   ├── chunk_text/     # handler.py — LangChain text splitter
│   │   │   └── embed_and_store/ # handler.py — Bedrock Titan v2 + pgvector RLS
│   │   ├── shared/             # db.py (pool pgvector)
│   │   ├── tests/              # pytest (3 arquivos, moto[s3])
│   │   ├── state_machine.asl.json  # Step Functions ASL
│   │   ├── template.yaml       # SAM stack (S3, Lambdas, SFn, IAM, EventBridge)
│   │   └── docs/               # PLAN_pgvector_refactor.md
│   │
│   ├── web/                    # React 19 — Frontend SPA
│   │   ├── src/
│   │   │   ├── features/       # Domínios de UI (admin, auth, chat, forms, home,
│   │   │   │                   #  quali-research, research, review, settings,
│   │   │   │                   #  synthetic-users, tenants, users, workspaces)
│   │   │   ├── components/     # Componentes compartilhados
│   │   │   ├── hooks/          # use-confirm, use-mutation, use-persona-editing,
│   │   │   │                   #  use-token-counter, use-user-avatar
│   │   │   ├── layouts/        # AppLayout, PageSidebarLayout
│   │   │   ├── providers/      # AuthProvider, AuthGuard, PlansProvider,
│   │   │   │                   #  TenantProvider, LanguageProvider, ReviewContext
│   │   │   ├── lib/            # api.ts, env.ts, avatar.ts, export-*.ts,
│   │   │   │                   #  password-strength, utilitários
│   │   │   └── mocks/          # 30+ arquivos de mock por feature (dev/demo offline)
│   │   ├── public/             # Assets estáticos
│   │   └── email/              # Templates de email
│   │
│   └── docs/                   # Astro 6 — Design System Catalog
│       ├── src/
│       │   ├── components/     # BadgeChips, CodeBlock, ComponentPreview,
│       │   │                   #  DoDontList, PropsTable, SearchCommand, StatusFilter
│       │   ├── layouts/        # BaseLayout, DocsLayout
│       │   ├── config/         # navigation.ts, sidebar-display.ts
│       │   ├── lib/            # catalog-discovery.ts (auto-descobre @aira/ui exports)
│       │   └── pages/          # index.astro, [id].astro
│       └── vitest.config.ts
│
├── packages/
│   ├── tsconfig/               # @aira/tsconfig — shared TS configs
│   ├── eslint-config/          # @aira/eslint-config — shared lint rules
│   ├── shared-types/           # @aira/shared-types — Zod schemas + types
│   └── web/
│       ├── aira-ui/            # @aira/ui — component library (Radix)
│       └── aira-design-tokens/ # @aira/design-tokens — OKLCH + Tailwind preset
│
├── infra/
│   ├── cdk/                    # AWS CDK (TypeScript)
│   │   ├── bin/                # CDK app entrypoint
│   │   └── lib/                # Constructs (VPC, RDS, S3, Lambda, SQS, SFn...)
│   ├── lambdas/                # TypeScript Lambdas (WebSocket, AI Document)
│   └── stepfunctions/          # Workflow definitions
│
├── docker/
│   ├── postgres/               # Custom Postgres image
│   ├── keycloak/               # Custom Keycloak image
│   └── ministack/              # AWS emulator config
│
├── scripts/dev/                # Dev utilities (provision-aws, package-lambdas)
├── docs/                       # Documentation (best-practices, auth-flow, etc.)
├── prompts/                    # Prompt templates
│
├── docker-compose.yml          # Local dev infrastructure
├── turbo.json                  # Turborepo pipeline config
├── pnpm-workspace.yaml         # Workspace definitions
└── package.json                # Root (scripts, packageManager)
```

## Workspace Configuration

```yaml
# pnpm-workspace.yaml
packages:
  - 'apps/*'
  - 'packages/*'
  - 'packages/web/*'
  - 'infra/cdk'
```

## Key Entry Points

| App | Entry | Build Output |
|-----|-------|-------------|
| api-app | `src/main.ts` | `dist/` |
| api-auth | `src/main.ts` | `dist/` |
| api-gateway | `src/server.ts` | `dist/` |
| web | `src/main.tsx` | `dist/` |
| rag-pipeline-aws | infra/lambdas/rag-pipeline-0N-*/handler.py | .lambdas-dist/ |
| api-personas | `app/main.py` | — (uvicorn direto) |
| docs | `src/pages/index.astro` | `dist/` |
| infra/cdk | `bin/aira.ts` | `cdk.out/` |

# Architecture

## Pattern: Polyglot Monorepo with Domain-Driven Services

```
┌─────────────────────────────────────────────────────────────────────┐
│                        FRONTEND (React SPA)                          │
│  apps/web — React 19 + Vite 6 + Tailwind v4 + @aira/ui             │
└───────────────────────────────┬─────────────────────────────────────┘
                                │ HTTP
┌───────────────────────────────▼─────────────────────────────────────┐
│                     API GATEWAY (Fastify 5)                          │
│  apps/api-gateway — JWT validation, rate-limit, CORS, proxy         │
│  Routes: /auth/* → api-auth  /app/* → api-app (bloqueia /internal)  │
│          /personas/* → api-personas  /documents/upload (stream)      │
└────┬──────────────────────┬─────────────────────┬───────────────────┘
     │                      │                     │
┌────▼────────┐  ┌──────────▼──────────┐  ┌──────▼──────────────────┐
│  api-auth   │  │      api-app        │  │ api-personas-sinteticas │
│  (NestJS)   │  │      (NestJS)       │  │  (FastAPI — MVP scaffold)│
│             │  │  Clean Architecture  │  │  • /health only         │
│ • Login     │  │  • Documents        │  │  • Anthropic SDK pronto  │
│ • SSO       │  │  • Workspaces       │  └─────────────────────────┘
│ • Refresh   │  │  • Uploads          │
│ • Password  │  │  • Email Templates  │
│   Reset     │  │  • Indexing Worker  │
│             │  │  • Admin/Internals  │
└──────┬──────┘  └────┬────────────┬───┘
       │               │            │
       │          ┌────▼────┐  ┌────▼─────────────────────────────┐
       │          │   SQS   │  │         Step Functions            │
       │          │  Queue  │  │    (vectorize-asset pipeline)    │
       │          └────┬────┘  └────┬──────────────────────────────┘
       │               │            │
  ┌────▼────┐     ┌────▼────┐  ┌────▼─────────────────────────────┐
  │  Redis  │     │ Worker  │  │      RAG Lambda Pipeline          │
  │ (cache) │     │ (poll)  │  │  1. ExtractText (pypdf)           │
  └─────────┘     └─────────┘  │  2. ChunkText (LangChain)        │
                                │  3. CheckChunkCount              │
                                │  4. GenerateEmbeddings (Bedrock) │
                                │  5. CleanupIntermediate (S3)     │
                                └────┬─────────────────────────────┘
                                     │
┌────────────────────────────────────▼────────────────────────────────┐
│                        DATA LAYER                                     │
│  PostgreSQL (Prisma 7.8) + pgvector (api-app + RAG) + S3 (docs)     │
│  + DynamoDB (WS connections)                                         │
└──────────────────────────────────────────────────────────────────────┘
```

## Layering (api-app — Clean Architecture / DDD)

```
┌──────────────────────────────────────────────┐
│  Presentation Layer                           │
│  NestJS controllers, input validation,        │
│  response mapping, exception filters          │
├──────────────────────────────────────────────┤
│  Application Layer                            │
│  Use cases, defines ports (interfaces),       │
│  orchestrates domain logic                    │
├──────────────────────────────────────────────┤
│  Domain Layer                                 │
│  Entities, value objects, domain errors,      │
│  pure logic (zero framework imports)          │
├──────────────────────────────────────────────┤
│  Infrastructure Layer                         │
│  Prisma repositories, AWS SDK adapters,       │
│  HTTP clients, queue adapters                 │
└──────────────────────────────────────────────┘
```

## Key Architectural Decisions

1. **Dual HTTP frameworks** — Fastify para throughput no gateway; NestJS+Express para DI/DDD nos serviços
2. **Multi-tenant isolation** — Keycloak tenants + Prisma RLS via `app.current_tenant_id` session var
3. **Event-driven indexing** — SQS + Step Functions para vectorização assíncrona de documentos
4. **Flexible embeddings** — Bedrock Titan v2 (primário), OpenAI/Azure (fallback) via adapter pattern
5. **Serverless RAG com pgvector** — Lambda pipeline grava embeddings no PostgreSQL (pgvector) com RLS; S3 Vectors foi descartado
6. **Streaming uploads** — Gateway faz stream de multipart diretamente para S3 (backpressure preservado)
7. **Port/Adapter pattern** — Application layer define ports; infrastructure implementa
8. **Internal route blocking** — Gateway bloqueia `/app/internal/*` (case-insensitive) para impedir acesso externo a endpoints admin

## Request Flow

1. **Frontend** → HTTP request
2. **API Gateway** → JWT validation (JWKS), rate limiting, route proxy
3. **Target Service** → Controller validates input, calls use case
4. **Use Case** → Orchestrates domain logic via ports
5. **Infrastructure** → Implements ports (DB, storage, queue)
6. **Response** → Mapped back through layers

## Async Document Flow

1. Upload completes → `DOCUMENT_UPLOADED` event to SQS
2. `DocumentIndexingWorker` polls SQS → inicia execução do Step Function
3. Step Function orquestra: ExtractText → ChunkText → CheckChunkCount → GenerateEmbeddings → CleanupIntermediate
4. Payloads intermediários > 200 KB são escritos em S3 e passados por referência entre Lambdas
5. Embeddings (Titan v2, 1024d) indexados em pgvector com RLS por `tenant_id`
6. Status do documento atualizado para `INDEXED`

## Multi-Tenancy

- Keycloak gerencia associação tenant → usuário
- JWT carrega claim `tenant_id`
- RLS no banco garante isolamento de linha (PostgreSQL)
- pgvector: consultas e vetores escopados por `tenant_id` via session variable e RLS (tabela `rag_vectors`)
- S3: chaves de objeto prefixadas por tenant
- api-gateway: extrai e propaga `x-tenant-id` header para serviços downstream

### Isolamento de aplicação nos serviços Python (personas-quali e ai-squad)

⚠ Os dois serviços Python **não** usam o `x-tenant-id` do gateway, e não é descuido: o
gateway deriva esse header do claim `tenant_id` do JWT e **ignora** o `x-customer-id`
(`tenant-context.ts:34` não o lê nem o apaga, então ele atravessa). Confiar no
`x-tenant-id` faria um `mjv-admin` que troca de cliente na interface ver sempre o balde do
próprio tenant MJV, nunca o do cliente selecionado.

Os dois resolvem o **tenant efetivo** do zero, a partir de `x-user-sub` + `x-app-roles` +
`x-customer-id`, consultando `public.users` e `public.mjv_customer_assignments` na mesma
engine (schemas diferentes, mesmo `airadb`):

| Serviço | Onde mora | Escopo |
|---|---|---|
| `api-personas-sinteticas-quali` | `adapters/http/auth.py` + `adapters/persistence/user_directory.py` | `grupos`, `entrevistas` |
| `api-ai-squad` | `src/tenant.py` + `src/user_directory.py` (2026-08-17, ver `D-SQTEN-01`) | `sessions` |

Regras comuns aos dois: **401** sem `x-user-sub` (é o que fecha a entrada direta pelo ALB,
que publica `/squad/*` sem passar pelo gateway), **403** para `mjv-member` não atribuído ao
customer pedido, **503** opaco quando `public.*` não responde, e `sub` presente que não
resolve cai no **tenant de dev** (`00000000-…`) — com a pendência conhecida de que dois
`sub` não resolvidos compartilham esse balde.

O isolamento aqui é **de aplicação**, não RLS: o `WHERE tenant_id` vive no código. RLS para
os schemas `personas`/`crew` é decisão de plataforma e mudaria o desenho dos 4 serviços de
uma vez.

## Módulos Registrados (api-app)

| Módulo | Domínio | Acesso |
|--------|---------|--------|
| DocumentsModule | Documentos | User |
| UsersModule | Provisionamento de usuário | User |
| UploadsModule | Upload multipart | User |
| EmailTemplatesModule | Templates de email | User |
| WorkspacesModule | Workspaces + membros | User |
| VectorsModule | pgvector + embeddings | Interno |
| IndexingModule | SQS + Step Functions | Interno |
| PlansModule | Planos | Admin |
| CustomersModule | Clientes/tenants | Admin |
| CustomerMembersModule | Membros de clientes | Admin |
| MjvAssignmentsModule | Atribuições MJV | Admin |
| AuditEventsModule | Log de auditoria | Admin |
| SystemErrorsModule | Rastreamento de erros | Admin |
| OverdueInvoicesModule | Faturas em atraso | Admin |
| DashboardModule | Visão geral admin | Admin |
| InternalsModule | Métricas internas (novo) | Admin |
| PrismaModule | Acesso ao banco | — |
| LoggerModule | Pino structured logging | — |

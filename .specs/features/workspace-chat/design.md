# Workspace Chat — Design

**Spec**: `.specs/features/workspace-chat/spec.md`
**Status**: Draft

---

## Architecture Overview

O sistema é composto por 3 camadas: **WebSocket Gateway** (tempo real), **REST API** (CRUD sessões/mensagens), e **RAG Pipeline** (geração de respostas). Todas dentro do `api-app` NestJS existente, com Redis para state management e Socket.IO como transport.

```mermaid
graph TD
    subgraph Frontend [apps/web]
        UI[Chat UI Components]
        HOOKS[Hooks: useChatSessions + useChatWebSocket]
        SIO[socket.io-client]
    end

    subgraph Backend [apps/api-app]
        GW[ChatGateway - WS namespace /chat]
        CTRL[ChatController - REST CRUD]
        SVC[ChatService]
        RAG[ChatResponseUseCase]
        SS[SemanticSearchUseCase - existente]
        EMB[EmbeddingPort - existente]
    end

    subgraph Infra
        PG[(PostgreSQL - sessions + messages)]
        REDIS[(Redis - connections, rate limit, pub/sub)]
        PGV[(pgvector - embeddings)]
        BDK[AWS Bedrock - LLM streaming]
    end

    UI --> HOOKS --> SIO
    SIO -->|ws:// socket.io| GW
    UI -->|HTTP REST| CTRL
    GW --> SVC
    CTRL --> SVC
    SVC --> RAG
    RAG --> SS --> EMB --> PGV
    RAG --> BDK
    SVC --> PG
    GW --> REDIS
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
|-----------|----------|------------|
| `SemanticSearchUseCase` | `app/application/vectors/semantic-search.usecase.ts` | Import diretamente — já aceita `workspaceId` como filtro |
| `EmbeddingPort` (Bedrock) | `app/infrastructure/vectors/bedrock-embedding.adapter.ts` | Já injetável via `EMBEDDING_PORT` token |
| `VectorsModule` | `app/infrastructure/vectors/vectors.module.ts` | Importar no ChatModule para ter acesso ao RAG |
| `GatewayContextGuard` pattern | `app/common/guards/gateway-context.guard.ts` | Referência para criar `WsJwtGuard` (mesmo padrão, fonte diferente) |
| `RedisModule` pattern | `apps/api-auth/src/infrastructure/redis/redis.module.ts` | Copiar padrão (ioredis + provider token) para api-app |
| `ChatMessage` component | `apps/web/src/features/workspaces/components/ChatMessage.tsx` | Reutilizar com adaptação mínima (já suporta streaming, sources, roles) |
| `ChatMarkdown` component | `apps/web/src/features/workspaces/components/ChatMarkdown.tsx` | Reutilizar sem alterações |
| `PromptBar` component | `apps/web/src/features/workspaces/components/PromptBar.tsx` | Reutilizar (remover props de attachments se não necessário v1) |
| `useWorkspaceWebSocket` | `apps/web/src/features/workspaces/hooks/use-workspace-websocket.ts` | Referência de padrão (reconnect/backoff) — novo hook usará socket.io-client |
| `BedrockRuntimeClient` | `@aws-sdk/client-bedrock-runtime` (já no package.json) | Usar para LLM streaming (`InvokeModelWithResponseStream`) |

### Integration Points

| System | Integration Method |
|--------|-------------------|
| PostgreSQL (Prisma) | Novas tabelas `chat_sessions` + `chat_messages` via migration |
| Redis (aira-redis) | Novo `RedisModule` no api-app, mesma instância, prefix `ws:` |
| pgvector | Via `SemanticSearchUseCase` existente (zero alteração) |
| AWS Bedrock | Novo adapter `BedrockLlmAdapter` para streaming de texto (chat completion) |
| Frontend auth | JWT extraído do socket.io handshake query param |

---

## Components

### Backend

#### 1. ChatModule

- **Purpose**: Módulo raiz que agrupa toda a feature de chat
- **Location**: `apps/api-app/src/presentation/chat/chat.module.ts`
- **Dependencies**: `PrismaModule`, `VectorsModule`, `RedisModule`, `ChatGateway`, `ChatController`, `ChatService`, `ChatResponseUseCase`
- **Reuses**: Padrão de módulo existente (`WorkspacesModule`, etc.)

#### 2. ChatGateway (WebSocket)

- **Purpose**: Gateway Socket.IO para comunicação real-time (envio de mensagens, streaming de resposta)
- **Location**: `apps/api-app/src/presentation/chat/chat.gateway.ts`
- **Interfaces**:
  - `handleConnection(client: Socket)` — valida JWT, registra no Redis, join room do workspace
  - `@SubscribeMessage('chat:send') handleSend(client, { sessionId, content })` — processa mensagem
  - `@SubscribeMessage('chat:cancel') handleCancel(client, { sessionId })` — aborta geração
- **Dependencies**: `ChatService`, `RedisService`, `JwtService` (novo, leve — apenas verify)
- **Reuses**: Padrão de reconnect do `useWorkspaceWebSocket`; guards pattern do `GatewayContextGuard`

#### 3. ChatController (REST)

- **Purpose**: Endpoints HTTP para CRUD de sessões e listagem de mensagens
- **Location**: `apps/api-app/src/presentation/chat/chat.controller.ts`
- **Interfaces**:
  - `GET /workspaces/:wsId/chat/sessions` → lista sessões do usuário
  - `POST /workspaces/:wsId/chat/sessions` → cria sessão
  - `PATCH /workspaces/:wsId/chat/sessions/:id` → renomeia
  - `DELETE /workspaces/:wsId/chat/sessions/:id` → exclui (cascade)
  - `GET /workspaces/:wsId/chat/sessions/:id/messages?cursor&limit` → mensagens paginadas
- **Dependencies**: `ChatService`, `GatewayContextGuard` (reusa guard HTTP existente)
- **Reuses**: Padrão de controllers existentes (`workspaces.controller.ts`)

#### 4. ChatService

- **Purpose**: Lógica de negócio do chat — CRUD de sessões/mensagens, orquestração do pipeline
- **Location**: `apps/api-app/src/application/chat/chat.service.ts`
- **Interfaces**:
  - `createSession(tenantId, workspaceId, userId, name?): Promise<ChatSession>`
  - `listSessions(tenantId, workspaceId, userId): Promise<ChatSession[]>`
  - `renameSession(tenantId, sessionId, userId, name): Promise<ChatSession>`
  - `deleteSession(tenantId, sessionId, userId): Promise<void>`
  - `listMessages(tenantId, sessionId, userId, cursor?, limit?): Promise<PaginatedMessages>`
  - `processMessage(tenantId, workspaceId, sessionId, userId, content): AsyncGenerator<ChatEvent>`
- **Dependencies**: `PrismaService`, `ChatResponseUseCase`, `RedisService`
- **Reuses**: Padrão Prisma de queries com tenant isolation

#### 5. ChatResponseUseCase (RAG + LLM)

- **Purpose**: Orquestra o pipeline RAG → LLM com streaming
- **Location**: `apps/api-app/src/application/chat/chat-response.usecase.ts`
- **Interfaces**:
  - `execute(input: { tenantId, workspaceId, query, history? }): AsyncGenerator<ChatResponseChunk>`
  - Yields: `{ type: 'chunk', text }` | `{ type: 'sources', sources[] }` | `{ type: 'done', totalTokens, model }`
- **Dependencies**: `SemanticSearchUseCase`, `LlmPort`
- **Reuses**: `SemanticSearchUseCase` (100% as-is), `EmbeddingPort` (indiretamente)

#### 6. LlmPort + BedrockLlmAdapter

- **Purpose**: Port/Adapter para streaming de LLM (chat completion com contexto RAG)
- **Location**: 
  - Port: `apps/api-app/src/application/ports/llm.port.ts`
  - Adapter: `apps/api-app/src/infrastructure/llm/bedrock-llm.adapter.ts`
- **Interfaces**:
  - `LlmPort.streamChat(params: { system, messages, maxTokens }): AsyncGenerator<{ text: string }>`
- **Dependencies**: `@aws-sdk/client-bedrock-runtime` (já instalado)
- **Reuses**: Padrão Port/Adapter do `EmbeddingPort`

#### 7. RedisModule (api-app)

- **Purpose**: Fornece client Redis para rate limiting, connection registry e pub/sub
- **Location**: `apps/api-app/src/infrastructure/redis/redis.module.ts`
- **Interfaces**:
  - `RedisService.incr(key, ttl?): Promise<number>` — rate limit
  - `RedisService.set/get/del(key, value?, ttl?)` — connection state
  - `RedisService.sadd/srem/smembers(key, member)` — sets de conexões
- **Dependencies**: `ioredis`, env `REDIS_URL`
- **Reuses**: Padrão do `RedisModule` de `api-auth` (mesma instância, prefix `ws:`)

#### 8. WsJwtGuard

- **Purpose**: Valida JWT no handshake WebSocket (bypass do API Gateway)
- **Location**: `apps/api-app/src/presentation/chat/guards/ws-jwt.guard.ts`
- **Interfaces**:
  - `canActivate(context: ExecutionContext): boolean` — valida token, popula `client.data.user`
- **Dependencies**: `jsonwebtoken` ou `@nestjs/jwt`
- **Reuses**: Lógica de validação do `api-gateway` (RS256, mesmas claims)

### Frontend

#### 9. useChatSessions hook

- **Purpose**: CRUD de sessões via REST API
- **Location**: `apps/web/src/features/workspaces/hooks/use-chat-sessions.ts`
- **Interfaces**:
  - `{ sessions, isLoading, createSession(), renameSession(id, name), deleteSession(id), selectSession(id) }`
- **Dependencies**: `api-client.ts` (fetch wrapper existente)
- **Reuses**: Padrão de hooks com fetch existente no projeto

#### 10. useChatWebSocket hook

- **Purpose**: Conexão Socket.IO para envio de mensagens e recebimento de streaming
- **Location**: `apps/web/src/features/workspaces/hooks/use-chat-websocket.ts`
- **Interfaces**:
  - `{ connected, sendMessage(sessionId, content), cancelGeneration(sessionId), onChunk, onDone, onError }`
- **Dependencies**: `socket.io-client` (nova dependência)
- **Reuses**: Padrão de reconnect de `useWorkspaceWebSocket` (backoff exponencial)

#### 11. ChatSessionList component

- **Purpose**: Sidebar com lista de sessões do usuário
- **Location**: `apps/web/src/features/workspaces/components/ChatSessionList.tsx`
- **Interfaces**: `{ sessions, selectedId, onSelect, onCreate, onRename, onDelete }`
- **Dependencies**: Componentes UI existentes (shadcn/radix)
- **Reuses**: Padrões de lista existentes no app

#### 12. WorkspaceChat page/container

- **Purpose**: Container principal que orquestra sessões + mensagens + websocket
- **Location**: `apps/web/src/features/workspaces/components/WorkspaceChat.tsx`
- **Dependencies**: `useChatSessions`, `useChatWebSocket`, `ChatSessionList`, `ChatMessage`, `PromptBar`
- **Reuses**: `ChatMessage`, `ChatMarkdown`, `PromptBar` (componentes existentes)

---

## Data Models

### Prisma Schema (novas tabelas)

```prisma
model ChatSession {
  id          String   @id @default(uuid()) @db.Uuid
  tenantId    String   @map("tenant_id") @db.Uuid
  workspaceId String   @map("workspace_id") @db.Uuid
  userId      String   @map("user_id") @db.Uuid
  name        String   @db.VarChar(255)
  createdAt   DateTime @default(now()) @map("created_at") @db.Timestamptz()
  updatedAt   DateTime @updatedAt @map("updated_at") @db.Timestamptz()

  tenant    Tenant    @relation(fields: [tenantId], references: [id])
  workspace Workspace @relation(fields: [workspaceId], references: [id])
  messages  ChatMessage[]

  @@index([tenantId, workspaceId, userId])
  @@index([tenantId])
  @@map("chat_sessions")
}

enum ChatMessageRole {
  user
  agent
}

model ChatMessage {
  id          String          @id @default(uuid()) @db.Uuid
  tenantId    String          @map("tenant_id") @db.Uuid
  sessionId   String          @map("session_id") @db.Uuid
  userId      String          @map("user_id") @db.Uuid
  role        ChatMessageRole
  content     String          @db.VarChar(5000)
  sourcesUsed Json?           @map("sources_used") @db.JsonB
  llmModel    String?         @map("llm_model") @db.VarChar(100)
  tokensSpent Int?            @map("tokens_spent")
  createdAt   DateTime        @default(now()) @map("created_at") @db.Timestamptz()

  tenant  Tenant      @relation(fields: [tenantId], references: [id])
  session ChatSession @relation(fields: [sessionId], references: [id], onDelete: Cascade)

  @@index([sessionId, createdAt])
  @@index([tenantId])
  @@map("chat_messages")
}
```

**Relationships**: `ChatSession` pertence a `Tenant` + `Workspace`; `ChatMessage` pertence a `ChatSession` (cascade delete).

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
|---|---|---|
| JWT inválido no WS handshake | Disconnect com código 4001 | Modal de re-login |
| Usuário não é membro do workspace | Disconnect com código 4003 | Mensagem de acesso negado |
| Rate limit excedido (>10 msg/min) | `chat:error { code: "RATE_LIMITED" }` | Toast "aguarde antes de enviar outra mensagem" |
| Sessão não encontrada / não pertence ao user | `chat:error { code: "SESSION_NOT_FOUND" }` | Redireciona para lista de sessões |
| Bedrock timeout (>60s) | Abort stream + `chat:error { code: "LLM_TIMEOUT" }` | Mensagem "tempo esgotado, tente novamente" |
| Bedrock throttle (429) | Circuit breaker (3 falhas → fast-fail 30s) | Mensagem "serviço temporariamente indisponível" |
| Nenhum documento relevante encontrado (score < 0.7) | Resposta sem RAG context, flag no metadata | Mensagem do agente informando ausência de fontes |
| Redis indisponível | Fallback in-memory para rate limit; skip connection registry | Sem impacto visível (degradação graceful) |
| WS desconexão inesperada | Reconnect automático + queue de mensagens pendentes | Indicador "reconectando..." no UI |

---

## Tech Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Transport WebSocket | Socket.IO (não WS nativo) | Rooms, namespaces, reconnect built-in, Redis adapter futuro |
| Auth no WS | JWT verify direto no api-app | WS bypassa API Gateway; precisa validar no destino |
| LLM streaming | AsyncGenerator no use case | Composável, testável, sem acoplamento com transport |
| Concurrency control | Semáforo in-process (max 10 pipelines) | Previne memory pressure sem dependência externa |
| Histórico no prompt | Últimas 5 mensagens da sessão | Balanceia contexto vs. custo de tokens |
| Rate limiting | Redis INCR + EXPIRE 60s | Atômico, distribuído, já na infra |
| Paginação de mensagens | Cursor-based (created_at DESC) | Performante para append-only, sem offset drift |
| Frontend state | Hooks locais (sem global store) | Escopo isolado por workspace, simplifica |

---

## Concurrency Safeguard (Risco #1 da Spec)

O semáforo de concorrência limita pipelines RAG simultâneos por instância:

```typescript
class ConcurrencySemaphore {
  private running = 0;
  constructor(private readonly max: number = 10) {}
  
  async acquire(): Promise<void> { /* wait until running < max */ }
  release(): void { /* decrement running */ }
}
```

Aplicado no `ChatResponseUseCase.execute()` — acquire antes de iniciar, release no finally. Se saturado, retorna `chat:error { code: "SERVER_BUSY" }` após timeout de 5s na fila.

---

## Dependency Graph (ordem de implementação)

```
RedisModule ─────────────────┐
                             │
Prisma Migration ────────────┤
                             │
LlmPort + BedrockLlmAdapter ─┤
                             ▼
                      ChatService ◄── ChatResponseUseCase
                         │    │
                         │    └── ChatController (REST)
                         │
                    ChatGateway (WS) ◄── WsJwtGuard
                         │
                    ─────┴───── ChatModule (wires all)
                         │
              ┌──────────┴──────────┐
              ▼                     ▼
    useChatSessions          useChatWebSocket
              │                     │
              └──────────┬──────────┘
                         ▼
                   WorkspaceChat (UI)
```

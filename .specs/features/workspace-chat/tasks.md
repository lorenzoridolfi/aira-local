# Workspace Chat — Tasks

**Design**: `.specs/features/workspace-chat/design.md`
**Status**: Draft

---

## Execution Plan

### Phase 1: Foundation (Sequential)

Infraestrutura base que todas as tasks subsequentes precisam.

```
T1 → T2 → T3 → T4
```

### Phase 2: Backend Core (Parallel OK)

Use cases e adapters que não dependem entre si.

```
       ┌→ T5 [P] ─┐
T4 ────┼→ T6 [P] ─┼──→ T8
       └→ T7 [P] ─┘
```

### Phase 3: Backend Integration (Sequential)

Wiring dos módulos e gateway WebSocket.

```
T8 → T9 → T10
```

### Phase 4: Frontend (Parallel OK)

Hooks e componentes independentes.

```
        ┌→ T11 [P] ─┐
T10 ────┤            ├──→ T13
        └→ T12 [P] ─┘
```

### Phase 5: Integration (Sequential)

Container final e smoke test.

```
T13 → T14
```

---

## Task Breakdown

### T1: Prisma Migration — chat_sessions + chat_messages

**What**: Criar migration Prisma com as tabelas `chat_sessions` e `chat_messages` conforme spec
**Where**: `apps/api-app/prisma/schema.prisma` + migration gerada
**Depends on**: None
**Reuses**: Padrão de models existentes (Workspace, Document)
**Requirement**: RF-02, RF-03, RF-04

**Done when**:
- [ ] Models `ChatSession` e `ChatMessage` adicionados ao schema.prisma
- [ ] Enum `ChatMessageRole` definido (user, agent)
- [ ] Relations corretas (Tenant, Workspace, cascade delete)
- [ ] Índices conforme spec: `[tenantId, workspaceId, userId]`, `[sessionId, createdAt]`
- [ ] Migration gerada com `prisma migrate dev`
- [ ] `prisma generate` sem erros

**Tests**: none (schema/migration — sem lógica testável)
**Gate**: build (`pnpm typecheck`)

---

### T2: RedisModule para api-app

**What**: Criar módulo Redis no api-app (ioredis client como provider injetável)
**Where**: `apps/api-app/src/infrastructure/redis/redis.module.ts`, `redis.service.ts`
**Depends on**: T1
**Reuses**: Padrão do `RedisModule` de `apps/api-auth/src/infrastructure/redis/redis.module.ts`
**Requirement**: RNF-03 (rate limiting), RNF-04 (connection state)

**Done when**:
- [ ] `RedisService` com métodos: `incr`, `expire`, `get`, `set`, `del`, `sadd`, `srem`, `smembers`
- [ ] Provider `REDIS_CLIENT` com ioredis conectando em `env.REDIS_URL`
- [ ] `RedisModule` exporta `RedisService` (global: false)
- [ ] Unit test do RedisService (mock ioredis)
- [ ] Gate check passes: `cd apps/api-app && pnpm test:vitest`

**Tests**: unit
**Gate**: quick

---

### T3: LlmPort interface + BedrockLlmAdapter

**What**: Criar port de LLM streaming e adapter Bedrock com `InvokeModelWithResponseStream`
**Where**: 
  - `apps/api-app/src/application/ports/llm.port.ts`
  - `apps/api-app/src/infrastructure/llm/bedrock-llm.adapter.ts`
**Depends on**: T2
**Reuses**: Padrão Port/Adapter de `EmbeddingPort`; `@aws-sdk/client-bedrock-runtime` (já instalado)
**Requirement**: RF-06

**Done when**:
- [ ] Interface `LlmPort` com `streamChat(params): AsyncGenerator<LlmChunk>`
- [ ] `LlmChunk` type: `{ type: 'text', text } | { type: 'done', inputTokens, outputTokens, model }`
- [ ] `BedrockLlmAdapter` implementa `LlmPort` usando `InvokeModelWithResponseStream`
- [ ] Token `LLM_PORT` exportado para DI
- [ ] Unit test com `aws-sdk-client-mock` (mock BedrockRuntimeClient)
- [ ] Gate check passes: `cd apps/api-app && pnpm test:vitest`

**Tests**: unit
**Gate**: quick

---

### T4: WsJwtGuard — autenticação WebSocket

**What**: Guard que valida JWT no handshake Socket.IO e popula `client.data.user`
**Where**: `apps/api-app/src/presentation/chat/guards/ws-jwt.guard.ts`
**Depends on**: T3
**Reuses**: Lógica de validação do api-gateway (RS256, claims: sub, tenant_id, email)
**Requirement**: RNF-03

**Done when**:
- [ ] Guard extrai token de `client.handshake.query.token` ou `auth` header
- [ ] Valida JWT (RS256 com public key) e extrai `{ userId, tenantId, email }`
- [ ] Popula `client.data.user = { userId, tenantId, email }`
- [ ] Rejeita com disconnect code 4001 se token inválido
- [ ] Unit test com token mockado (válido e inválido)
- [ ] Gate check passes: `cd apps/api-app && pnpm test:vitest`

**Tests**: unit
**Gate**: quick

---

### T5: ChatService — CRUD de sessões [P]

**What**: Service com lógica de negócio para criação, listagem, rename e delete de sessões
**Where**: `apps/api-app/src/application/chat/chat.service.ts`
**Depends on**: T4
**Reuses**: Padrão Prisma queries com tenant isolation (WorkspaceService)
**Requirement**: RF-01, RF-02, RF-03, RF-07

**Done when**:
- [ ] `createSession(tenantId, workspaceId, userId, name?)` — cria e retorna session
- [ ] `listSessions(tenantId, workspaceId, userId)` — filtra por userId (isolamento RF-02)
- [ ] `renameSession(tenantId, sessionId, userId, name)` — valida ownership
- [ ] `deleteSession(tenantId, sessionId, userId)` — cascade via Prisma
- [ ] `listMessages(tenantId, sessionId, userId, cursor?, limit?)` — paginação cursor-based
- [ ] Unit tests com PrismaService mockado
- [ ] Gate check passes: `cd apps/api-app && pnpm test:vitest`

**Tests**: unit
**Gate**: quick

---

### T6: ChatResponseUseCase — pipeline RAG + LLM streaming [P]

**What**: Use case que orquestra semantic search → context assembly → LLM streaming
**Where**: `apps/api-app/src/application/chat/chat-response.usecase.ts`
**Depends on**: T4
**Reuses**: `SemanticSearchUseCase` (as-is), `LlmPort` (T3)
**Requirement**: RF-06

**Done when**:
- [ ] `execute(input)` retorna `AsyncGenerator<ChatResponseChunk>`
- [ ] Chunks: `{ type: 'text', text }`, `{ type: 'sources', sources[] }`, `{ type: 'done', totalTokens, model }`
- [ ] Busca semântica com `topK=5`, `minScore=0.7` (configurável)
- [ ] Monta prompt com system instruction + chunks de contexto + histórico (últimas 5 msgs)
- [ ] Semáforo de concorrência (max 10 simultâneos) com timeout 5s na fila
- [ ] Unit tests com SemanticSearchUseCase e LlmPort mockados
- [ ] Gate check passes: `cd apps/api-app && pnpm test:vitest`

**Tests**: unit
**Gate**: quick

---

### T7: ChatController — endpoints REST [P]

**What**: Controller HTTP para CRUD de sessões e listagem de mensagens
**Where**: `apps/api-app/src/presentation/chat/chat.controller.ts` + DTOs
**Depends on**: T4
**Reuses**: Padrão de controllers existentes (workspaces.controller.ts), GatewayContextGuard
**Requirement**: RF-01, RF-03, RF-04, RF-07

**Done when**:
- [ ] `GET /workspaces/:wsId/chat/sessions` — lista sessões
- [ ] `POST /workspaces/:wsId/chat/sessions` — cria sessão (body: `{ name? }`)
- [ ] `PATCH /workspaces/:wsId/chat/sessions/:id` — renomeia (body: `{ name }`)
- [ ] `DELETE /workspaces/:wsId/chat/sessions/:id` — exclui
- [ ] `GET /workspaces/:wsId/chat/sessions/:id/messages?cursor&limit` — mensagens paginadas
- [ ] DTOs com class-validator decorators
- [ ] Unit test do controller (ChatService mockado)
- [ ] Gate check passes: `cd apps/api-app && pnpm test:vitest`

**Tests**: unit
**Gate**: quick

---

### T8: ChatGateway — WebSocket Gateway com Socket.IO

**What**: Gateway Socket.IO com handlers `chat:send` e `chat:cancel`, integração com ChatService
**Where**: `apps/api-app/src/presentation/chat/chat.gateway.ts`
**Depends on**: T5, T6, T7
**Reuses**: WsJwtGuard (T4), RedisService (T2) para rate limiting e connection registry
**Requirement**: RF-05, RNF-01, RNF-02, RNF-03

**Done when**:
- [ ] `@WebSocketGateway({ namespace: '/chat', cors: true })`
- [ ] `handleConnection` — valida JWT (WsJwtGuard), verifica membership, registra no Redis
- [ ] `handleDisconnect` — limpa Redis (SREM, DEL)
- [ ] `@SubscribeMessage('chat:send')` — rate limit check → persiste msg → emite ACK → inicia pipeline → streama chunks → persiste resposta → emite done
- [ ] `@SubscribeMessage('chat:cancel')` — aborta geração em andamento (AbortController)
- [ ] Rate limit: Redis INCR + EXPIRE 60s, max 10/min
- [ ] Emite eventos: `chat:user_message`, `chat:typing`, `chat:chunk`, `chat:done`, `chat:error`
- [ ] Unit test com socket mockado
- [ ] Gate check passes: `cd apps/api-app && pnpm test:vitest`

**Tests**: unit
**Gate**: quick

---

### T9: ChatModule — wiring + Socket.IO adapter

**What**: Módulo NestJS que registra todos os providers e configura Socket.IO no bootstrap
**Where**: 
  - `apps/api-app/src/presentation/chat/chat.module.ts`
  - `apps/api-app/src/main.ts` (IoAdapter setup)
**Depends on**: T8
**Reuses**: Padrão de modules existentes, `VectorsModule` import
**Requirement**: RF-05

**Done when**:
- [ ] `ChatModule` importa `PrismaModule`, `VectorsModule`, `RedisModule`
- [ ] Registra `ChatGateway`, `ChatController`, `ChatService`, `ChatResponseUseCase`
- [ ] Provider factory para `LLM_PORT` → `BedrockLlmAdapter`
- [ ] `AppModule` importa `ChatModule`
- [ ] `main.ts` configura Socket.IO adapter (ou IoAdapter)
- [ ] Pacotes `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io` adicionados ao package.json
- [ ] App compila sem erros: `pnpm typecheck`
- [ ] Gate check passes: `cd apps/api-app && pnpm test:vitest && pnpm typecheck`

**Tests**: none (wiring — testado indiretamente via integration)
**Gate**: build

---

### T10: Integration test — fluxo REST + WebSocket

**What**: Teste de integração do fluxo completo: criar sessão → enviar mensagem → receber resposta
**Where**: `apps/api-app/test/integration/chat.spec.ts`
**Depends on**: T9
**Reuses**: Padrão de `test/integration/helpers/app-factory.ts`, `socket.io-client` para WS test
**Requirement**: Validação cruzada RF-03, RF-04, RF-05, RF-06

**Done when**:
- [ ] Teste cria sessão via REST e valida resposta
- [ ] Teste lista sessões e valida isolamento por userId
- [ ] Teste conecta via Socket.IO e envia mensagem
- [ ] Teste recebe eventos `chat:typing`, `chat:chunk`, `chat:done` em sequência
- [ ] Teste valida rate limiting (11ª mensagem rejeitada)
- [ ] SemanticSearchUseCase e LlmPort mockados (teste de integração, não E2E externo)
- [ ] Gate check passes: `cd apps/api-app && pnpm test:integration`

**Tests**: integration
**Gate**: full

---

### T11: useChatSessions hook + useChatWebSocket hook [P]

**What**: Hooks React para CRUD de sessões (REST) e comunicação WebSocket (socket.io-client)
**Where**: 
  - `apps/web/src/features/workspaces/hooks/use-chat-sessions.ts`
  - `apps/web/src/features/workspaces/hooks/use-chat-websocket.ts`
**Depends on**: T10
**Reuses**: `api-client.ts` (apiFetch), padrão de reconnect de `use-workspace-websocket.ts`
**Requirement**: RF-01, RF-03, RF-05, RNF-04

**Done when**:
- [ ] `useChatSessions` — `{ sessions, isLoading, createSession, renameSession, deleteSession, selectSession }`
- [ ] `useChatWebSocket` — `{ connected, sendMessage(sessionId, content), cancelGeneration(sessionId) }`
- [ ] Socket.IO client conecta em `/chat` namespace com token JWT
- [ ] Reconnect automático com backoff exponencial (1s → 30s)
- [ ] Queue de mensagens durante desconexão (reenvia no reconnect)
- [ ] `socket.io-client` adicionado ao package.json do web app
- [ ] Unit tests dos hooks (mock fetch + mock socket.io-client)
- [ ] Gate check passes: `cd apps/web && pnpm test`

**Tests**: unit
**Gate**: quick

---

### T12: ChatSessionList component [P]

**What**: Componente de sidebar com lista de sessões, ações de criar/renomear/deletar
**Where**: `apps/web/src/features/workspaces/components/ChatSessionList.tsx`
**Depends on**: T10
**Reuses**: Componentes UI existentes (shadcn/radix), padrões de lista do app
**Requirement**: RF-01, RF-03, RF-07

**Done when**:
- [ ] Lista sessões com nome e data
- [ ] Sessão selecionada visualmente destacada
- [ ] Botão "Nova conversa" cria sessão
- [ ] Menu contextual com renomear e excluir
- [ ] Dialog de confirmação antes de excluir
- [ ] Empty state: _"Inicie uma conversa para explorar o conteúdo deste espaço"_
- [ ] Unit test com testing-library (render, click, callbacks)
- [ ] Gate check passes: `cd apps/web && pnpm test`

**Tests**: unit
**Gate**: quick

---

### T13: WorkspaceChat container — composição final

**What**: Container que orquestra sessões + mensagens + websocket + componentes existentes
**Where**: `apps/web/src/features/workspaces/components/WorkspaceChat.tsx`
**Depends on**: T11, T12
**Reuses**: `ChatMessage`, `ChatMarkdown`, `PromptBar` (existentes), hooks de T11
**Requirement**: RF-01, RF-04, RF-05

**Done when**:
- [ ] Layout: sidebar (ChatSessionList) + área principal (mensagens + PromptBar)
- [ ] Selecionar sessão carrega mensagens via REST
- [ ] Mensagens exibidas com `ChatMessage` (suporta streaming via `isStreaming`)
- [ ] PromptBar envia mensagem via WebSocket
- [ ] Indicador "digitando" enquanto agente processa
- [ ] Scroll automático para última mensagem
- [ ] Scroll-up dispara carregamento de mensagens anteriores (infinite scroll)
- [ ] Reconexão exibe indicador visual "reconectando..."
- [ ] Unit test do container (mocks dos hooks)
- [ ] Gate check passes: `cd apps/web && pnpm test`

**Tests**: unit
**Gate**: quick

---

### T14: Routing + smoke test manual

**What**: Registrar rota para WorkspaceChat e validar fluxo completo no browser
**Where**: `apps/web/src/` (router config) + verificação manual
**Depends on**: T13
**Reuses**: Router existente (React Router)
**Requirement**: Critérios de aceite 1-10

**Done when**:
- [ ] Rota acessível dentro do workspace (ex: `/workspaces/:id/chat`)
- [ ] Navegação do workspace para o chat funciona
- [ ] Build do frontend sem erros: `cd apps/web && pnpm build`
- [ ] Gate check passes: `pnpm typecheck && pnpm lint`

**Tests**: none (validação visual/manual)
**Gate**: build

---

## Parallel Execution Map

```
Phase 1 (Sequential — Foundation):
  T1 ──→ T2 ──→ T3 ──→ T4

Phase 2 (Parallel — Backend Core):
  T4 complete, then:
    ├── T5 [P]  ChatService CRUD
    ├── T6 [P]  ChatResponseUseCase (RAG+LLM)
    └── T7 [P]  ChatController REST

Phase 3 (Sequential — Backend Integration):
  T5, T6, T7 complete, then:
    T8 ──→ T9 ──→ T10

Phase 4 (Parallel — Frontend):
  T10 complete, then:
    ├── T11 [P]  Hooks (sessions + websocket)
    └── T12 [P]  ChatSessionList component

Phase 5 (Sequential — Integration):
  T11, T12 complete, then:
    T13 ──→ T14
```

---

## Validation Tables

### Task Granularity Check

| Task | Scope | Status |
|------|-------|--------|
| T1: Prisma Migration | 1 schema change + migration | ✅ Granular |
| T2: RedisModule | 1 module (service + module file) | ✅ Granular |
| T3: LlmPort + Adapter | 1 port + 1 adapter (coesos) | ✅ Granular |
| T4: WsJwtGuard | 1 guard | ✅ Granular |
| T5: ChatService CRUD | 1 service (5 métodos coesos) | ✅ Granular |
| T6: ChatResponseUseCase | 1 use case | ✅ Granular |
| T7: ChatController | 1 controller + DTOs | ✅ Granular |
| T8: ChatGateway | 1 gateway | ✅ Granular |
| T9: ChatModule wiring | 1 module + bootstrap config | ✅ Granular |
| T10: Integration test | 1 test suite | ✅ Granular |
| T11: Hooks (sessions + WS) | 2 hooks (coesos — ambos necessários juntos) | ⚠️ OK — mesma feature slice |
| T12: ChatSessionList | 1 component | ✅ Granular |
| T13: WorkspaceChat container | 1 container (composição) | ✅ Granular |
| T14: Routing + smoke test | 1 config change + validação | ✅ Granular |

### Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram Shows | Status |
|------|-------------------|---------------|--------|
| T1 | None | Início da cadeia | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | T2 → T3 | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |
| T5 | T4 | T4 → T5 [P] | ✅ Match |
| T6 | T4 | T4 → T6 [P] | ✅ Match |
| T7 | T4 | T4 → T7 [P] | ✅ Match |
| T8 | T5, T6, T7 | T5,T6,T7 → T8 | ✅ Match |
| T9 | T8 | T8 → T9 | ✅ Match |
| T10 | T9 | T9 → T10 | ✅ Match |
| T11 | T10 | T10 → T11 [P] | ✅ Match |
| T12 | T10 | T10 → T12 [P] | ✅ Match |
| T13 | T11, T12 | T11,T12 → T13 | ✅ Match |
| T14 | T13 | T13 → T14 | ✅ Match |

### Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
|------|-----------|-----------------|-----------|--------|
| T1 | Schema/migration | none | none | ✅ OK |
| T2 | api-app infrastructure | unit (Vitest) | unit | ✅ OK |
| T3 | api-app application (port) + infrastructure (adapter) | unit (Vitest) | unit | ✅ OK |
| T4 | api-app presentation (guard) | unit (Vitest) | unit | ✅ OK |
| T5 | api-app application (service) | unit (Vitest) | unit | ✅ OK |
| T6 | api-app application (use case) | unit (Vitest) | unit | ✅ OK |
| T7 | api-app presentation (controller) | unit (Vitest) | unit | ✅ OK |
| T8 | api-app presentation (gateway) | unit (Vitest) | unit | ✅ OK |
| T9 | api-app wiring (module) | none (testado via integration) | none | ✅ OK |
| T10 | api-app integration | integration (Vitest) | integration | ✅ OK |
| T11 | web hooks | unit (Vitest jsdom) | unit | ✅ OK |
| T12 | web components | unit (Vitest jsdom) | unit | ✅ OK |
| T13 | web components | unit (Vitest jsdom) | unit | ✅ OK |
| T14 | web routing | none (config) | none | ✅ OK |

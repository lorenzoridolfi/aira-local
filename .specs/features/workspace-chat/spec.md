# Workspace Chat — Especificação

**Escopo:** Large (multi-component: backend NestJS + frontend React + WebSocket + RAG)
**Status:** Draft
**Data:** 2026-07-08

---

## Visão Geral

Permitir que usuários interajam com o conteúdo de um espaço de trabalho via chat conversacional. O chat utiliza RAG (Retrieval-Augmented Generation) para responder com base nos documentos indexados no espaço. Cada conversa é uma **sessão** isolada, persistida no banco de dados e visível apenas ao usuário que a criou.

---

## Requisitos Funcionais

### RF-01: Visualização Inicial do Chat

- Ao entrar em um workspace, o usuário visualiza a área de chat com:
  - Lista de sessões existentes (sidebar esquerda ou painel central)
  - Área de mensagens vazia (nenhuma sessão selecionada)
- Se não houver nenhuma sessão, exibir texto centralizado: _"Inicie uma conversa para explorar o conteúdo deste espaço"_

### RF-02: Isolamento de Sessões por Usuário

- O usuário visualiza **apenas** as sessões que ele criou naquele workspace
- Sessões de outros membros do workspace não são visíveis
- Filtro aplicado via `userId` no backend (não confiar no frontend)

### RF-03: Criação de Sessão

- O usuário pode criar uma nova sessão a qualquer momento
- Ao criar, uma sessão é criada no backend e adicionada à lista
- Nome padrão gerado automaticamente (ex: "Nova conversa" ou baseado na primeira mensagem)
- O usuário pode renomear a sessão posteriormente

### RF-04: Carregamento de Mensagens

- Ao clicar em uma sessão da lista, as mensagens são carregadas do backend
- Mensagens exibidas em ordem cronológica (mais antiga no topo)
- Paginação: carregar últimas N mensagens; scroll-up carrega mensagens anteriores (cursor-based pagination)

### RF-05: Envio de Mensagens via WebSocket

- Conexão WebSocket estabelecida ao entrar no workspace
- Mensagem do usuário enviada via WebSocket (não HTTP POST)
- Resposta do agente streamada via WebSocket (token a token)
- Indicador visual de "digitando" enquanto o agente processa

### RF-06: Respostas Baseadas em RAG

- As respostas do agente devem ser geradas com base nos documentos indexados no workspace
- Fluxo: query do usuário → embedding → busca semântica (pgvector) → contexto → LLM → resposta
- Fontes utilizadas devem ser referenciadas na resposta (sources)
- Score mínimo de relevância: 0.7 (configurável)

### RF-07: Exclusão de Sessão

- O usuário pode excluir uma sessão
- Exclusão remove sessão e todas as mensagens associadas (cascade)
- Confirmação antes de excluir

---

## Requisitos Não-Funcionais

### RNF-01: Performance

- Tempo de resposta para listar sessões: < 200ms
- Tempo para carregar mensagens de uma sessão: < 500ms (50 mensagens)
- Latência de delivery WebSocket (mensagem do usuário → ACK): < 100ms
- First token da resposta do agente: < 3s (depende do LLM)

### RNF-02: Escalabilidade

- Suportar até 100 conexões WebSocket simultâneas por workspace
- Mensagens limitadas a 1000 caracteres (input do usuário)
- Sem limite de sessões por usuário (paginação protege a listagem)

### RNF-03: Segurança

- Autenticação via JWT no handshake WebSocket (validação direta no api-app)
- Validação de tenant isolation em toda query (RLS)
- Usuário só acessa sessões onde `session.userId === currentUser.id`
- Rate limiting: máx. 10 mensagens/minuto por usuário (via Redis)

### RNF-04: Resiliência

- Reconexão automática com backoff exponencial (1s → 30s max)
- Mensagens enviadas durante desconexão são enfileiradas e reenviadas
- Timeout de 60s para resposta do agente (cancelável pelo usuário)

### RNF-05: Observabilidade

- Log de tokens gastos por mensagem (campo `tokens_spent`)
- Modelo LLM usado registrado por mensagem
- Métricas de latência por etapa do pipeline (embed, search, generate)

---

## Modelo de Dados

### Tabela `chat_sessions`

| Campo        | Tipo         | Constraint                  | Descrição                      |
| ------------ | ------------ | --------------------------- | ------------------------------ |
| id           | UUID         | PK, default uuid()         | Identificador único            |
| tenant_id    | UUID         | FK → tenants.id, NOT NULL   | Isolamento multi-tenant        |
| workspace_id | UUID         | FK → workspaces.id, NOT NULL| Workspace associado            |
| user_id      | UUID         | FK → users.id, NOT NULL     | Criador da sessão              |
| name         | VARCHAR(255) | NOT NULL                    | Nome da sessão                 |
| created_at   | TIMESTAMPTZ  | default now()               | Data de criação                |
| updated_at   | TIMESTAMPTZ  | @updatedAt                  | Última atualização             |

**Índices:**
- `@@index([tenant_id, workspace_id, user_id])` — listagem filtrada
- `@@index([tenant_id])` — padrão multi-tenant

### Tabela `chat_messages`

| Campo        | Tipo         | Constraint                   | Descrição                      |
| ------------ | ------------ | ---------------------------- | ------------------------------ |
| id           | UUID         | PK, default uuid()          | Identificador único            |
| tenant_id    | UUID         | FK → tenants.id, NOT NULL    | Isolamento multi-tenant        |
| session_id   | UUID         | FK → chat_sessions.id, NOT NULL | Sessão associada            |
| user_id      | UUID         | FK → users.id, NOT NULL      | Autor (mesmo para 'agent')     |
| role         | ENUM         | 'user' \| 'agent', NOT NULL  | Quem enviou                    |
| content      | VARCHAR(5000)| NOT NULL                     | Conteúdo (user: 1000, agent: 5000) |
| sources_used | JSONB        | nullable                     | Fontes RAG referenciadas       |
| llm_model    | VARCHAR(100) | nullable                     | Modelo usado (apenas agent)    |
| tokens_spent | INTEGER      | nullable                     | Tokens consumidos (apenas agent)|
| created_at   | TIMESTAMPTZ  | default now()                | Timestamp da mensagem          |

**Índices:**
- `@@index([session_id, created_at])` — listagem paginada de mensagens
- `@@index([tenant_id])` — padrão multi-tenant

**Observações sobre o modelo:**
- `tenant_id` presente em ambas as tabelas para garantir RLS e queries eficientes sem joins
- `user_id` em `chat_messages` registra quem disparou a mensagem (para mensagens do agente, é o usuário que fez a pergunta)
- `sources_used` é JSONB com array de `{ ref_id, kind, name, origin }` (reutiliza interface `SourceUsed` existente)
- `content` tem limites diferenciados: 1000 chars para input do usuário, 5000 para respostas do agente (validação no backend)

---

## Arquitetura WebSocket (NestJS nativo + Redis)

### Decisão Arquitetural

**Removido:** API Gateway WebSocket + Lambdas (authorizer, dispatcher, disconnect) + DynamoDB.
**Adotado:** WebSocket Gateway nativo do NestJS (`@nestjs/websockets` + `socket.io` ou `ws`) com Redis como adapter para pub/sub e gerenciamento de conexões.

**Justificativas:**
- Elimina cold starts de Lambda no path crítico do chat (latência)
- Validação JWT direta no NestJS reutiliza guards e pipes existentes
- Redis já está na infra (docker-compose + ElastiCache em prod) — zero overhead operacional
- Simplifica deploy (tudo no mesmo container ECS do api-app)
- Redis pub/sub permite escalar horizontalmente (múltiplas instâncias do api-app)

### Arquitetura

```
┌─────────┐        ws://host/chat         ┌─────────────────────────┐
│ Frontend │ ◀──────────────────────────▶  │  api-app (NestJS)       │
│  (React) │                               │                         │
└─────────┘                               │  ┌───────────────────┐  │
                                           │  │ ChatGateway (WS)  │  │
                                           │  │ - JWT Guard       │  │
                                           │  │ - Rate Limiter    │  │
                                           │  └───────┬───────────┘  │
                                           │          │              │
                                           │  ┌───────▼───────────┐  │
                                           │  │ ChatService        │  │
                                           │  │ - RAG pipeline    │  │
                                           │  │ - LLM streaming   │  │
                                           │  └───────┬───────────┘  │
                                           │          │              │
                                           └──────────┼──────────────┘
                                                      │
                              ┌────────────────────────┼────────────────────┐
                              │                        │                    │
                     ┌────────▼────────┐    ┌─────────▼──────┐   ┌────────▼────────┐
                     │   PostgreSQL    │    │     Redis       │   │    pgvector     │
                     │  (sessions +   │    │  (connections,  │   │  (embeddings,   │
                     │   messages)    │    │   pub/sub,      │   │   semantic      │
                     │                │    │   rate limit)   │   │   search)       │
                     └────────────────┘    └────────────────┘   └─────────────────┘
```

### Handshake e Autenticação

```
1. Client → ws://api-app-host/chat?token={jwt}&workspace={workspaceId}
2. ChatGateway.handleConnection():
   a. Extrai token do query param (ou header Authorization)
   b. Valida JWT usando mesmo JwtService do api-app (reutiliza guard existente)
   c. Extrai { userId, tenantId } do payload
   d. Verifica membership: userId é membro do workspaceId (query Prisma)
   e. Registra conexão no Redis:
      Key: `ws:conn:{socketId}` → { userId, tenantId, workspaceId }
      Set: `ws:user:{userId}:conns` → add socketId
      TTL: 24h (cleanup automático se disconnect falhar)
   f. Emite ACK ao client
3. Se validação falhar em qualquer etapa → disconnect com código de erro
```

### Redis — Estruturas de Dados

| Chave                            | Tipo      | TTL   | Uso                                    |
| -------------------------------- | --------- | ----- | -------------------------------------- |
| `ws:conn:{socketId}`             | Hash      | 24h   | Metadata da conexão (userId, tenantId, workspaceId) |
| `ws:user:{userId}:conns`         | Set       | 24h   | Socket IDs ativos de um usuário        |
| `ws:workspace:{wsId}:conns`      | Set       | 24h   | Socket IDs conectados a um workspace   |
| `ws:ratelimit:{userId}:chat`     | String    | 60s   | Contador de mensagens (INCR + EXPIRE)  |
| `ws:typing:{sessionId}`         | String    | 30s   | Flag de "agente digitando" (evita duplicatas) |

**Cleanup no disconnect:**
```
SREM ws:user:{userId}:conns {socketId}
SREM ws:workspace:{wsId}:conns {socketId}
DEL  ws:conn:{socketId}
```

### Rate Limiting (Redis)

```
Key: ws:ratelimit:{userId}:chat
Operação: INCR + EXPIRE 60s (na primeira msg do minuto)
Limite: 10 mensagens/minuto
Se exceder → emite chat:error { code: "RATE_LIMITED", message: "..." }
```

### Escalabilidade Horizontal (Redis Adapter)

Para suportar múltiplas instâncias do api-app atrás de um load balancer:

- **Socket.IO com Redis Adapter** (`@socket.io/redis-adapter`) — replica eventos entre instâncias
- OU **Sticky sessions** no ALB (mais simples para v1, sem adapter)

**Decisão v1:** Sticky sessions (single instance ECS). Redis Adapter preparado como evolução quando necessário.

### Fluxo de Mensagem (completo)

```
1. Client envia: { type: "chat:send", sessionId, content }
2. ChatGateway recebe no handler @SubscribeMessage("chat:send")
3. Rate limit check (Redis INCR) — rejeita se > 10/min
4. Validação: sessionId pertence ao userId + workspaceId (Prisma query)
5. Persiste mensagem do usuário (INSERT chat_messages)
6. Emite ACK: { type: "chat:user_message", message: {...} }
7. Emite: { type: "chat:typing", sessionId }
8. Pipeline RAG (async, dentro do mesmo processo):
   a. Embed query (EmbeddingPort → Bedrock Cohere v4)
   b. Semantic search (VectorsPort → pgvector, filtro workspace)
   c. Monta prompt com contexto dos chunks
   d. Invoca LLM com streaming (Bedrock InvokeModelWithResponseStream)
   e. Para cada chunk do LLM → emite { type: "chat:chunk", sessionId, text }
9. Ao finalizar stream:
   a. Persiste mensagem do agente (content completo + sources + tokens + model)
   b. Emite: { type: "chat:done", sessionId, message: {...} }
10. Em caso de erro em qualquer etapa:
    a. Emite: { type: "chat:error", sessionId, code, message }
    b. Log estruturado com detalhes do erro
```

### Eventos WebSocket

| Evento (server → client) | Payload                          | Descrição                          |
| ------------------------ | -------------------------------- | ---------------------------------- |
| `chat:user_message`      | `{ message: Message }`           | Confirmação de persistência        |
| `chat:typing`            | `{ sessionId }`                  | Agente processando                 |
| `chat:chunk`             | `{ sessionId, text }`            | Token parcial da resposta          |
| `chat:done`              | `{ message: Message }`           | Resposta completa com metadata     |
| `chat:error`             | `{ sessionId, code, message }`   | Erro no pipeline                   |

| Evento (client → server) | Payload                          | Descrição                          |
| ------------------------ | -------------------------------- | ---------------------------------- |
| `chat:send`              | `{ sessionId, content }`         | Envio de mensagem do usuário       |
| `chat:cancel`            | `{ sessionId }`                  | Cancela geração em andamento       |

---

## Endpoints REST (complementares ao WebSocket)

Endpoints HTTP para operações CRUD que não necessitam de tempo real:

| Método | Path                                         | Descrição                      |
| ------ | -------------------------------------------- | ------------------------------ |
| GET    | `/workspaces/:wsId/chat/sessions`            | Lista sessões do usuário       |
| POST   | `/workspaces/:wsId/chat/sessions`            | Cria nova sessão               |
| PATCH  | `/workspaces/:wsId/chat/sessions/:id`        | Renomeia sessão                |
| DELETE | `/workspaces/:wsId/chat/sessions/:id`        | Exclui sessão + mensagens      |
| GET    | `/workspaces/:wsId/chat/sessions/:id/messages` | Lista mensagens (paginado)   |

**Paginação de mensagens:** cursor-based usando `created_at` descendente, `limit` default 50.

---

## Pipeline RAG (Resposta do Agente)

```
1. Recebe mensagem do usuário
2. Gera embedding da query (EmbeddingPort — Bedrock Cohere v4)
3. Busca semântica no pgvector (filtro: tenantId + workspaceId, topK=5, minScore=0.7)
4. Monta contexto com chunks relevantes
5. Envia prompt + contexto ao LLM (streaming via Bedrock InvokeModelWithResponseStream)
6. Streama tokens via WebSocket (cada chunk emitido ao client em tempo real)
7. Ao finalizar: persiste mensagem do agente com metadata (sources, model, tokens)
```

---

## Considerações de Implementação

### Backend (api-app, NestJS)

- Novo módulo `ChatModule` no `presentation/` layer
- `ChatGateway` (`@WebSocketGateway`) com namespace `/chat`
- Guard de autenticação JWT reutilizando `JwtService` existente
- `RedisModule` compartilhado (novo no api-app, padrão já usado no api-auth)
- Reutilizar `SemanticSearchUseCase` existente para retrieval
- Reutilizar `EmbeddingPort` existente para embed da query
- Novo use case `ChatResponseUseCase` para orquestrar RAG + LLM streaming
- Integração com LLM via Bedrock (streaming) para geração

### Frontend (web, React)

- Migrar de WebSocket nativo para `socket.io-client` (match com backend)
- Novo hook `use-chat-sessions` para CRUD de sessões via REST
- Refatorar `use-chat` para trabalhar com sessões (remover conversationId do localStorage)
- Novo hook `use-chat-websocket` específico para eventos de chat (separa do hook de documents)
- Novo componente `ChatSessionList` para sidebar de sessões
- Reutilizar componentes existentes: `ChatMessage`, `ChatMarkdown`, `PromptBar`

### Redis (compartilhado com api-auth)

- Mesma instância Redis (docker-compose: `aira-redis`, prod: ElastiCache)
- Namespace prefix `ws:` para evitar colisão com keys do api-auth (`auth:*`)
- TTL em todas as keys para auto-cleanup (defesa contra leaks de conexão)

---

## Riscos de Arquitetura

| # | Risco | Impacto | Probabilidade | Mitigação v1 |
|---|---|---|---|---|
| 1 | **Memory pressure** — pipelines RAG concorrentes consomem memória/CPU do container | Alto | Média | Semáforo de concorrência (max 10 pipelines simultâneos por instância) |
| 2 | **SPOF no WebSocket** — container restart = todos os clients desconectam | Alto | Baixa | Reconnect automático (frontend) + graceful shutdown (SIGTERM → aviso ao client) |
| 3 | **Redis down** — rate limiting e connection registry ficam offline | Médio | Baixa | Fallback in-memory para rate limit; TTL auto-heal em keys inconsistentes |
| 4 | **Bedrock timeout/throttle** — LLM pode levar >60s ou retornar 429 | Médio | Média | Timeout 60s + `chat:cancel` + circuit breaker (3 falhas → fast fail 30s) |
| 5 | **Keys órfãs no Redis** — disconnect handler falha, keys ficam stale | Baixo | Média | TTL 24h em todas as keys + heartbeat/ping a cada 30s |
| 6 | **Custo de tokens descontrolado** — queries vagas geram respostas longas | Baixo | Alta | topK=5, input max 1000 chars, `max_tokens` no invoke do LLM |
| 7 | **WS bypass de middlewares HTTP** — CORS/guards não se aplicam automaticamente ao Gateway | Médio | Baixa | Config explícita de CORS no Gateway + guard JWT no `handleConnection` + validar membership |

**Avaliação geral:** Nenhum risco é bloqueante para v1. Os de alto impacto têm probabilidade baixa com mitigações simples. O **#1** (semáforo de concorrência) deve ser tratado como requisito no design, não como "nice to have".

---

## Fora do Escopo (v1)

- Edição de mensagens enviadas
- Reações/feedback em mensagens (like/dislike)
- Compartilhamento de sessão entre usuários
- Upload de arquivos diretamente no chat
- Menções a documentos específicos (@doc)
- Histórico de busca / busca dentro do chat
- Exportação de conversas
- Redis Adapter para multi-instância (evolução futura — v1 usa sticky sessions)

---

## Critérios de Aceite

1. ✅ Usuário entra no workspace e vê lista de suas sessões (ou empty state)
2. ✅ Ao criar sessão, ela aparece na lista imediatamente
3. ✅ Ao clicar em uma sessão, mensagens são carregadas corretamente
4. ✅ Mensagem enviada via WebSocket é persistida e confirmada
5. ✅ Resposta do agente é streamada em tempo real (token a token)
6. ✅ Resposta inclui referências às fontes consultadas
7. ✅ Usuário A não vê sessões do Usuário B no mesmo workspace
8. ✅ Reconexão automática funciona sem perda de mensagens
9. ✅ Sessão pode ser renomeada e excluída
10. ✅ Rate limiting impede spam (10 msg/min) via Redis

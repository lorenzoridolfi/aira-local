# Feature: Acompanhamento em Tempo Real do Status de Indexação

## Contexto

O backend (`api-app`) já emite eventos SSE no endpoint `GET /documents/events?workspaceId=X` com status `PROCESSING`, `INDEXED` e `FAILED` via `DocumentEventBus` + `DocumentEventsController`. Porém, o frontend (`apps/web`) ainda consome status updates exclusivamente pelo WebSocket legado (AWS API Gateway) e por polling como fallback.

Esta feature conecta o frontend ao novo endpoint SSE, fornecendo feedback visual em tempo real ao usuário sobre o progresso da pipeline de RAG.

## Escopo

- **In scope:** Consumo de SSE no frontend, feedback visual (badge + toast), reconexão automática, remoção da dependência do WebSocket para status de documentos.
- **Out of scope:** Progresso granular por etapa (extração, chunking, embedding), notificações push/email, histórico de processamento.

---

## Requisitos Funcionais

### RF-01: Conexão SSE ao endpoint de eventos de documentos

O frontend deve estabelecer uma conexão SSE ao endpoint `GET /documents/events?workspaceId={id}` quando o usuário estiver visualizando um espaço (workspace).

**Critérios de aceite:**
- A conexão é aberta ao montar o componente do workspace
- A conexão é encerrada ao desmontar o componente ou trocar de workspace
- O token JWT é enviado como query param ou header de autorização
- Eventos recebidos seguem o formato: `{ documentId, status, workspaceId }`

### RF-02: Atualização inline do status do documento

Quando um evento `document:status-changed` é recebido via SSE, o status do documento correspondente na lista de fontes deve ser atualizado imediatamente.

**Critérios de aceite:**
- `PROCESSING` → ícone de spinner + texto "Indexando..."
- `INDEXED` → ícone verde de check + texto removido (estado normal)
- `FAILED` → ícone vermelho de alerta + texto "Falhou" + botão de retry
- A transição visual é imediata (sem esperar próximo polling)

### RF-03: Notificação toast de conclusão

Quando um documento transiciona para `INDEXED` ou `FAILED`, um toast deve ser exibido para informar o usuário.

**Critérios de aceite:**
- Sucesso: toast de sucesso com nome do documento (ex: "documento.pdf indexado com sucesso")
- Erro: toast de erro com nome do documento (ex: "Falha ao indexar documento.pdf")
- Toasts não devem ser exibidos se o usuário não estiver na página do workspace (evitar spam ao retornar)
- Múltiplos documentos processados simultaneamente geram toasts individuais

### RF-04: Reconexão e catch-up

A conexão SSE deve ser resiliente a quedas de rede e navegação do usuário.

**Critérios de aceite:**
- Ao retornar à página do workspace, o frontend faz uma chamada GET para obter o estado atual dos documentos antes de reconectar ao SSE
- Se a conexão SSE cair, tenta reconectar com backoff exponencial (1s, 2s, 4s, máx 30s)
- O polling existente (10s) é mantido como fallback final quando SSE não está disponível
- Não há duplicação de updates (SSE ativo desabilita polling)

### RF-05: Desativação do WebSocket para eventos de documentos

O consumo de eventos `document:status-changed` via WebSocket legado deve ser removido/desativado quando o SSE estiver ativo.

**Critérios de aceite:**
- O hook `use-workspace-websocket` não processa mais eventos de `document:status-changed`
- Outros eventos do WebSocket (se existirem) continuam funcionando normalmente
- Se a env var `VITE_WEBSOCKET_URL` estiver ausente, o sistema funciona apenas com SSE + polling

---

## Requisitos Não-Funcionais

### RNF-01: Latência de notificação

O tempo entre a conclusão da indexação no backend e o feedback visual no frontend deve ser < 2 segundos em condições normais de rede.

### RNF-02: Consumo de recursos

A conexão SSE não deve manter timers ativos ou listeners desnecessários quando o componente do workspace não está montado. Cleanup completo ao desmontar.

### RNF-03: Compatibilidade de navegadores

A implementação deve usar `fetch` + `ReadableStream` (padrão já utilizado nos features de pesquisa) em vez de `EventSource` nativo, para suportar envio de headers de autenticação.

### RNF-04: Graceful degradation

Se o endpoint SSE não estiver disponível (ex: versão antiga do backend), o sistema deve cair silenciosamente para o polling existente sem erro visível ao usuário.

---

## Dependências

| Dependência | Status | Nota |
|---|---|---|
| Endpoint SSE (`GET /documents/events`) | Implementado | `document-events.controller.ts` |
| `DocumentEventBus` emitindo status | Implementado | `pipeline-dispatcher.service.ts` |
| Status enum (`PENDING/PROCESSING/INDEXED/FAILED`) | Implementado | `document-indexing-status.enum.ts` |
| Padrão SSE no frontend (fetch + ReadableStream) | Referência existe | `entrevistas-gerar-sse.ts`, `personas-sse.ts` |
| Componente `SourceItem` com ícones de status | Implementado | `SourceItem.tsx` |
| Polling fallback | Implementado | `use-indexing-polling.ts` |

---

## Impacto em Código Existente

| Arquivo | Mudança |
|---|---|
| `apps/web/src/features/workspaces/hooks/use-workspace-websocket.ts` | Remover handler de `document:status-changed` |
| `apps/web/src/features/workspaces/hooks/use-indexing-polling.ts` | Condicionar: desabilitar quando SSE ativo |
| `apps/web/src/features/workspaces/hooks/use-workspace.ts` | Integrar novo hook SSE |
| `apps/web/src/features/workspaces/components/KnowledgePanel.tsx` | Conectar toasts ao evento de status |
| Novo: `apps/web/src/features/workspaces/hooks/use-document-sse.ts` | Hook de conexão SSE |
| Novo: `apps/web/src/features/workspaces/services/document-sse.service.ts` | Service de parsing SSE |

---

## Sizing

- **Classificação:** Medium (feature clara, <10 tasks, sem decisões arquiteturais novas)
- **Componentes afetados:** 1 (frontend `apps/web`)
- **Arquivos novos:** 2
- **Arquivos modificados:** ~4
- **Design separado:** Não necessário (padrão SSE já decidido em `rag-pipeline-local-node/design.md` - decisão D2)
- **Tasks separado:** Não necessário (passos implícitos no execute)

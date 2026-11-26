# RAG Pipeline Local (Node.js) — Spec

> **Escopo**: Large | **Status**: Draft  
> **Criado**: 2026-06-30

## Resumo

Migrar a pipeline de RAG (extração de texto, chunking, geração de embeddings e persistência no pgvector) de Lambdas Python + Step Functions + SQS para uma implementação Node.js diretamente dentro do `apps/api-app`. A pipeline local será o caminho de produção; a infra AWS legada permanecerá no código sob feature flag para rollback.

## Motivação

- Eliminar dependência de SQS para triggering da pipeline (simplifica deploy e debugging)
- Consolidar lógica de negócio no monolito NestJS (single codebase, single language)
- Reduzir latência do fluxo completo (sem overhead de SQS polling + Lambda cold starts)
- Facilitar desenvolvimento local sem emuladores AWS complexos

## Requisitos Funcionais

### RF-01: Pipeline de indexação local

A pipeline DEVE executar as seguintes etapas sequencialmente dentro do processo do `api-app`:

1. **Extração de texto** — baixar PDF do S3 e extrair texto (já existe: `TextExtractorPort`)
2. **Chunking** — dividir texto em chunks com overlap (já existe: `TextChunker`)
3. **Geração de embeddings** — gerar embeddings via `EmbeddingPort` (já existe: `IndexDocumentUseCase`)
4. **Persistência** — upsert no pgvector via `VectorsPort` (já existe: `PgVectorRepository`)

> A pipeline local JÁ existe como `ProcessDocumentPipelineUseCase`. O trabalho real é remover a dependência de SQS como trigger e implementar notificação direta.

### RF-02: Remoção do SQS como trigger

- O `CompleteUploadUseCase` NÃO DEVE mais enviar mensagem para `SQS_AI_QUEUE_URL`
- O `DocumentIndexingWorker` (SQS poller) NÃO DEVE mais ser o mecanismo padrão de dispatch
- A pipeline DEVE ser invocada diretamente (in-process) após o upload completar

### RF-03: Execução assíncrona (non-blocking)

- O endpoint de `completeUpload` DEVE retornar imediatamente ao frontend (HTTP 200)
- A pipeline DEVE rodar em background (fire-and-forget) sem bloquear o request
- Erros na pipeline NÃO devem afetar a resposta do upload

### RF-04: Notificação ao frontend (SSE/WebSocket nativo)

- Implementar um endpoint SSE (Server-Sent Events) ou WebSocket nativo no NestJS para notificar o frontend em tempo real quando:
  - O documento começou a ser indexado (`PROCESSING`)
  - O documento foi indexado com sucesso (`INDEXED`)
  - A indexação falhou (`FAILED`)
- O frontend DEVE receber a notificação sem depender de SQS/Lambda dispatcher
- Manter evento no formato compatível: `{ channel, event: 'document:status-changed', data: { documentId, status, workspaceId } }`

### RF-05: Feature flag para pipeline legada

- Uma variável de ambiente (ex: `USE_SERVERLESS_RAG_PIPELINE=true`) DEVE permitir reverter para o fluxo antigo (SQS + Step Functions)
- Quando `USE_SERVERLESS_RAG_PIPELINE=true`:
  - `CompleteUploadUseCase` envia para SQS
  - `DocumentIndexingWorker` consome e dispara Step Function ou pipeline local conforme `STEP_FUNCTION_VECTORIZE_ARN`
- Quando `USE_SERVERLESS_RAG_PIPELINE=false` (DEFAULT):
  - Pipeline local é invocada diretamente, sem SQS
  - Notificação via SSE/WebSocket nativo

### RF-06: Busca semântica inalterada

- `SemanticSearchUseCase` e `PgVectorRepository.query()` NÃO sofrem alteração
- A mesma tabela `vector_store`, mesmo schema, mesmas dimensões de embedding
- O `EMBEDDING_PROVIDER` configurado é usado tanto para indexação quanto para query (consistência)

## Requisitos Não-Funcionais

### RNF-01: Resiliência

- Falha na pipeline de um documento não impacta outros documentos em processamento
- Status do documento é atualizado para `FAILED` em caso de erro não-recuperável
- Logs estruturados (Pino) em cada etapa

### RNF-02: Concorrência

- A pipeline local DEVE limitar execuções simultâneas (sugestão: semáforo com max 3-5 documentos paralelos)
- Prevenir resource exhaustion no processo Node.js

### RNF-03: Compatibilidade

- Nenhuma breaking change nos endpoints públicos
- Schema da tabela `vector_store` inalterado
- Contrato do SSE/WebSocket compatível com o formato de eventos existente

## Arquitetura Proposta

```
┌─────────────────────────────────────────────────────────────────────┐
│  apps/api-app (NestJS)                                              │
│                                                                     │
│  ┌──────────────┐     ┌──────────────────────┐                     │
│  │ CompleteUpload│────▶│ PipelineDispatcher   │                     │
│  │  UseCase     │     │  (fire-and-forget)   │                     │
│  └──────────────┘     └──────────┬───────────┘                     │
│                                  │                                  │
│                                  ▼                                  │
│                       ┌──────────────────────┐                     │
│                       │ ProcessDocumentPipeline│                    │
│                       │    UseCase            │                     │
│                       └──────────┬───────────┘                     │
│                                  │                                  │
│          ┌───────────────────────┼───────────────────┐             │
│          ▼                       ▼                   ▼             │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────────┐     │
│  │TextExtractor │    │ TextChunker  │    │IndexDocumentUseCase│    │
│  │ (pdf-parse   │    │              │    │ (embed + upsert)  │    │
│  │  ou Textract)│    │              │    │                    │    │
│  └──────────────┘    └──────────────┘    └──────────────────┘     │
│                                                                     │
│          ┌─────────────────────────────────────┐                   │
│          │ SSE Gateway / EventEmitter          │                   │
│          │  ↳ emite document:status-changed    │◀── pipeline done  │
│          └──────────────────┬──────────────────┘                   │
│                             │                                       │
└─────────────────────────────┼───────────────────────────────────────┘
                              │ SSE stream
                              ▼
                    ┌──────────────────┐
                    │   Frontend (web) │
                    └──────────────────┘
```

## Componentes a criar/modificar

| Componente | Ação | Descrição |
|---|---|---|
| `PipelineDispatcherService` | **Criar** | Serviço que dispara a pipeline em background com controle de concorrência (semáforo) |
| `DocumentEventsGateway` (SSE) | **Criar** | Controller SSE que emite eventos de status de documento para o frontend |
| `DocumentEventEmitter` | **Criar** | Port/adapter para emitir eventos internos (EventEmitter2 ou similar) |
| `CompleteUploadUseCase` | **Modificar** | Remover envio para SQS; chamar `PipelineDispatcherService` |
| `ProcessDocumentPipelineUseCase` | **Modificar** | Após conclusão, emitir evento de status via `DocumentEventEmitter` |
| `IndexingModule` | **Modificar** | Condicional por feature flag: registra worker SQS OU dispatcher local |
| `env.ts` | **Modificar** | Adicionar `USE_SERVERLESS_RAG_PIPELINE` |
| `constants.ts` | **Modificar** | Adicionar eventos SSE se necessário |

## Impactos na busca semântica

**Nenhum impacto.** A cadeia de query é:

```
SemanticSearchUseCase → EmbeddingPort.embedSingle() → VectorsPort.query()
```

Esta cadeia é completamente desacoplada da pipeline de indexação. Ambas usam:
- Mesmo `EMBEDDING_PROVIDER` (garante consistência de dimensões)
- Mesma tabela `vector_store`
- Mesmo schema de colunas (`tenant_id`, `workspace_id`, `asset_id`, `chunk_ordinal`, `embedding`, `metadata`)

A única condição para a query funcionar: os embeddings indexados devem ter a mesma dimensão dos embeddings de query. Isso já é garantido pelo uso do mesmo `EmbeddingPort`.

## Fora de escopo

- Migração da Lambda `websocket-dispatcher` (continua existindo para outros eventos futuros)
- Alteração no schema da tabela `vector_store`
- Suporte a formatos além de PDF (escopo futuro)
- Retry automático de documentos `FAILED` (mecanismo de retry existente via endpoint continua funcional)

## Riscos

| Risco | Mitigação |
|---|---|
| Pipeline pesada pode impactar performance do api-app | Semáforo de concorrência + execução async |
| PDFs muito grandes (>100MB) podem causar OOM | Limit já existe (`UPLOAD_MAX_FILE_SIZE_BYTES = 500MB`); monitorar memory |
| Feature flag esquecida em produção | Default `false` = pipeline local; documentar no runbook |
| SSE pode não funcionar atrás de certos proxies/load balancers | Garantir headers corretos (`Connection: keep-alive`, etc.) no k8s ingress |

# Spec: Polling Sob Demanda do IndexingModule (SQS Worker)

## Declaracao do Problema

Quando o `api-app` inicia, o `IndexingModule` e carregado avidamente como parte do `AppModule`. Isso faz com que o `DocumentIndexingWorker` comece imediatamente a fazer polling na fila SQS (`SQS_AI_QUEUE_URL`) no `onModuleInit`. Em ambientes onde a fila SQS nao existe (ex: dev local sem ministack provisionada, ou ambientes cloud sem o pipeline RAG implantado), isso produz erros recorrentes `QueueDoesNotExist` a cada ~1 segundo.

**Impacto em custo:** Em cloud (staging/prod), o worker gera chamadas continuas de API `ReceiveMessage` contra a fila 24/7 — mesmo quando nao ha nenhum documento para processar. Cada chamada e cobrada pela AWS. Alem disso, o polling e suas dependencias transitivas (SQS Client, SFN Client, TextModule, VectorsModule, PersistenceModule) sao todos instanciados em toda inicializacao do `api-app` mesmo quando nenhum upload/pipeline RAG e necessario.

**Objetivo:** O consumidor SQS (DocumentIndexingWorker) deve funcionar sob demanda — iniciar polling apenas quando ha documentos para processar e PARAR quando a fila esvaziar (todos os documentos foram indexados com sucesso ou falharam no pipeline RAG).

## Arquitetura Atual

```
api-app inicia
  └── AppModule importa IndexingModule (SEMPRE)
        └── IndexingModule registra:
              - DocumentIndexingWorker (OnModuleInit → inicia polling infinito)
              - ProcessDocumentPipelineUseCase
              - QueueModule (SQSClient, SfnAdapter)
              - TextModule, PersistenceModule, VectorsModule
```

**Fluxo:** Upload PDF S3 → mensagem SQS → api-app DocumentIndexingWorker faz polling → Step Functions (ou pipeline local)

**Pipeline Step Functions (vectorize-asset.asl.json):**
1. MarkProcessing → PATCH status PROCESSING
2. ExtractText → PDF para texto
3. ChunkText → texto para chunks
4. EmbedAndStore → embeddings via Bedrock → pgvector
5. MarkIndexed / MarkFailed → PATCH status final (INDEXED ou FAILED)

**Problemas atuais:**
1. O guard `if (!env.SQS_AI_QUEUE_URL)` e insuficiente — em ambientes onde a env var ESTA definida mas a fila nao existe, da erro
2. O polling roda 24/7 indefinidamente, mesmo sem nenhum upload acontecendo
3. Nao ha mecanismo para parar o polling apos o pipeline concluir

## Requisitos

### REQ-1: Carregamento Condicional do Modulo
O `IndexingModule` NAO DEVE ser carregado/instanciado quando a plataforma inicia, a menos que o pipeline RAG esteja explicitamente habilitado.

**Aceitacao:** Iniciar o `api-app` sem a flag do pipeline RAG NAO instancia `DocumentIndexingWorker`, `SQSClient` (para polling), ou quaisquer dependencias exclusivas do RAG (TextModule, VectorsModule para indexacao).

### REQ-2: Polling Sob Demanda (Start/Stop)
O worker DEVE iniciar o polling SOMENTE quando um documento e enviado para a fila (trigger de upload) e DEVE parar o polling quando a fila esvaziar — ou seja, quando todos os documentos pendentes foram processados (status final INDEXED ou FAILED).

**Comportamento esperado:**
```
Upload completo → Publica mensagem na SQS → Worker INICIA polling
  → Processa mensagem → Dispara Step Functions / pipeline local
    → Pipeline termina (INDEXED ou FAILED)
      → Worker verifica se fila esta vazia → SIM → PARA polling
                                           → NAO → Continua polling proximo documento
```

**Aceitacao:**
- Worker NAO faz polling quando nao ha documentos na fila
- Worker INICIA polling quando `CompleteUploadUseCase` publica uma mensagem
- Worker PARA polling apos N respostas consecutivas sem mensagens (idle timeout)
- Nenhuma chamada `ReceiveMessage` e feita enquanto nao ha trabalho pendente

### REQ-3: Caminho de Publicacao Nao Afetado
O `CompleteUploadUseCase`, `RetryIndexingUseCase` e `DeleteDocumentUseCase` DEVEM continuar capazes de enviar mensagens SQS (publish) quando `SQS_AI_QUEUE_URL` esta definido. Publicar em uma fila e diferente de consumir — o publisher deve funcionar independentemente do modulo consumidor estar ativo.

**Aceitacao:** Upload → SQS publish continua funcionando. O caminho de publicacao (via `QueueModule`/`SqsAdapter`) permanece no `AppModule` incondicionalmente.

### REQ-4: Controle por Variavel de Ambiente
Uma variavel de ambiente (`ENABLE_INDEXING_WORKER`) DEVE controlar se o worker pode ser ativado. Quando `false`, o worker nunca inicia — mesmo se uma mensagem for publicada.

**Aceitacao:** Devs podem iniciar a plataforma sem erros SQS simplesmente nao definindo a flag. Deploys em cloud podem habilitar/desabilitar por instancia de servico.

### REQ-5: Zero Mudancas Quebradoras
- Nenhuma alteracao no fluxo do pipeline RAG quando o worker ESTA habilitado
- Nenhuma mudanca de schema/API
- Todos os testes existentes passam

### REQ-6: Reducao de Custo Cloud
Quando o worker esta desabilitado, zero chamadas de API SQS sao feitas para polling. Quando habilitado, chamadas SQS so ocorrem durante janelas ativas de processamento (entre primeiro upload e fila vazia). Dependencias transitivas (embedding providers, conexoes vector store para indexacao) NAO sao instanciadas quando desabilitado.

## Solucao Proposta

### Abordagem: Worker On-Demand com Idle Auto-Stop

**Conceito:** O worker nao faz polling contínuo. Ele e "acordado" por um sinal (publicacao de mensagem) e se "adormece" automaticamente quando a fila esta vazia.

### Mecanismo de Start/Stop

```typescript
// Pseudo-codigo do comportamento desejado
class DocumentIndexingWorker {
  private polling = false;
  private idleCount = 0;
  private readonly IDLE_THRESHOLD = 3; // 3 polls vazios consecutivos = parar

  // Chamado externamente quando um upload completa
  wakeUp(): void {
    if (this.polling) return; // ja ativo
    this.idleCount = 0;
    this.polling = true;
    this.poll();
  }

  private async processMessages(): Promise<void> {
    const response = await this.sqs.send(new ReceiveMessageCommand({...}));

    if (!response.Messages?.length) {
      this.idleCount++;
      if (this.idleCount >= this.IDLE_THRESHOLD) {
        this.polling = false; // PARA — fila vazia
        this.logger.info('queue drained, stopping polling');
        return;
      }
    } else {
      this.idleCount = 0; // reset — ha trabalho
      // processar mensagens...
    }
  }
}
```

### Trigger de Wake-Up

O `CompleteUploadUseCase` (e `RetryIndexingUseCase`) ja publicam na fila. Apos publicar, eles tambem chamam `worker.wakeUp()` para garantir que o polling inicie:

```typescript
// complete-upload.usecase.ts
if (env.SQS_AI_QUEUE_URL) {
  await this.queue.send(env.SQS_AI_QUEUE_URL, { type: EVENT_NAMES.DOCUMENT_UPLOADED, ... });
  this.indexingWorker.wakeUp(); // Novo: acorda o worker
}
```

### Alteracoes Necessarias

| # | Arquivo | Alteracao |
|---|---------|-----------|
| 1 | `apps/api-app/src/config/env.ts` | Adicionar `ENABLE_INDEXING_WORKER: z.coerce.boolean().default(false)` |
| 2 | `apps/api-app/src/infrastructure/queue/indexing.module.ts` | Converter para modulo dinamico com `register()` |
| 3 | `apps/api-app/src/infrastructure/queue/document-indexing.worker.ts` | Remover `onModuleInit` auto-start; adicionar `wakeUp()` publico + logica de idle auto-stop |
| 4 | `apps/api-app/src/app.module.ts` | Substituir import estatico por `IndexingModule.register()` |
| 5 | `apps/api-app/src/application/upload/complete-upload.usecase.ts` | Chamar `worker.wakeUp()` apos publicar na fila |
| 6 | `apps/api-app/src/application/document/retry-indexing.usecase.ts` | Chamar `worker.wakeUp()` apos publicar na fila |
| 7 | `apps/api-app/.env` | Adicionar `ENABLE_INDEXING_WORKER=false` (default local: desligado) |

### Opcao A: Worker On-Demand no api-app (Recomendada)

Manter o worker dentro do `api-app` mas com comportamento on-demand:
- Nao inicia polling no boot
- Acordado por `wakeUp()` quando upload publica mensagem
- Para automaticamente apos idle (3 polls vazios com WaitTimeSeconds=10 = ~30s sem mensagens)

**Pros:** Simples, mudanca minima, resolve custo imediatamente, comportamento previsivel.
**Contras:** Worker ainda vive no mesmo processo que a API.

### Opcao B: Extrair worker como processo separado

Mover `DocumentIndexingWorker` para um microservico/container separado que so roda quando ha trabalho.

**Pros:** Melhor separacao, escalabilidade independente.
**Contras:** Complexidade de infra maior, overkill para escala atual.

### Recomendacao

**Opcao A** por agora. Resolve o problema de custo com ~7 arquivos alterados. Opcao B pode ser considerada futuramente se o worker precisar de escalabilidade independente.

## Fora de Escopo

- Migrar o worker para Lambda-triggered SQS (ver CONCERNS.md #4 — iniciativa separada)
- Fila de dispatch WebSocket (`SQS_WEBSOCKET_DISPATCH_URL`) — preocupacao separada
- Alterar a arquitetura do pipeline RAG
- Alterar o Step Functions ou as Lambdas

## Avaliacao de Risco

| Risco | Mitigacao |
|-------|-----------|
| Devs esquecem de habilitar ao testar RAG local | `provision-aws.mjs` / `bootstrap-local.mjs` auto-define `ENABLE_INDEXING_WORKER=true` ao provisionar filas |
| Deploy em prod esquece a flag | Config CDK/EKS deve incluir `ENABLE_INDEXING_WORKER=true` para instancias que servem o pipeline RAG |
| Race condition: mensagem publicada antes do worker acordar | SQS retém mensagens (VisibilityTimeout); quando `wakeUp()` inicia polling, mensagens pendentes sao consumidas normalmente |
| Worker para prematuramente durante processamento batch | Idle threshold (3 polls * 10s WaitTime = 30s) garante que so para se realmente nao ha mais mensagens |
| QueueModule ainda instanciado para caminho de publish | Intencional — publish e consume sao desacoplados. QueueModule permanece no AppModule para produtores |

## Rastreabilidade

- Concern relacionado: CONCERNS.md #4 (Hardcoded Polling in Document Indexing Worker)
- Concern relacionado: CONCERNS.md #9 (WebSocket Infrastructure Partially Wired — mesmo padrao)
- Branch: `fix/sqs`

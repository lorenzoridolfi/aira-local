# Fluxo Completo: Upload de Arquivo e Indexacao Vetorial

## Visao Geral

```
FRONTEND (File Selection)
  -> Upload Initiation
    -> Chunked Upload to S3
      -> Complete Upload & Create Document
        -> SQS Message to AI Queue
          -> Step Functions State Machine
            -> Lambda Chain (Extract -> Chunk -> Embed)
              -> pgvector Database
                -> Status Updates back to Frontend (Polling)
```

---

## 1. Selecao do Arquivo (Frontend)

**Arquivo:** `apps/web/src/features/workspaces/hooks/use-knowledge-uploads.ts`

**O que acontece:** O usuario seleciona um arquivo (drag-and-drop ou file picker). O hook valida:
- Tipo MIME permitido (PDF, DOCX, PPTX, XLSX, PNG, JPG)
- Tamanho maximo: 500MB

**Por que validar no frontend?** Para dar feedback instantaneo ao usuario sem gastar banda enviando um arquivo que seria rejeitado. A validacao e duplicada no backend (defense in depth).

**Alternativas:**
- Aceitar qualquer tipo e converter server-side: mais flexivel, mas mais custoso
- Usar um servico de conversao (Tika, Textract) para aceitar mais formatos: complexidade adicional

---

## 2. Upload Chunked (Frontend -> S3)

**Arquivos:**
- `apps/web/src/features/workspaces/services/chunked-uploader.ts`
- `apps/web/src/features/workspaces/services/upload.service.ts`

**O que acontece:**
1. Frontend chama `POST /uploads` -> backend cria um **S3 Multipart Upload** e retorna `uploadId`, `chunkSize`, `totalParts`
2. O arquivo e fatiado em pedacos de **5MB**
3. Cada pedaco e enviado via `PUT /uploads/{uploadId}/parts/{partNumber}`
4. Backend repassa cada parte ao S3 e retorna o `ETag`
5. Frontend chama `POST /uploads/{uploadId}/complete` quando todas as partes foram enviadas

**Por que multipart chunked?**
- Arquivos grandes (ate 500MB) nao cabem em uma unica request HTTP sem timeout
- Se uma parte falha, so ela e reenviada (retry com backoff exponencial, max 2 tentativas)
- Permite mostrar progresso real ao usuario (X de Y partes)
- O S3 exige multipart para objetos > 5GB, mas usar desde o inicio traz resiliencia

**Por que o upload passa pelo backend (proxy)?**
- Controle de autenticacao/autorizacao centralizado
- O backend valida que o usuario pertence ao workspace
- Evita expor credenciais AWS no frontend

**Alternativas:**

| Alternativa | Pros | Contras |
|---|---|---|
| **Presigned URLs direto pro S3** | Menor carga no backend, upload mais rapido | Menos controle, precisa de Lambda@Edge para validacao |
| **Upload direto via SDK no browser** | Maxima performance | Credenciais temporarias no browser (Cognito), complexidade |
| **Tus.io (resumable uploads)** | Protocolo padronizado, resume nativo | Infra adicional (servidor tus) |

---

## 3. Criacao do Documento e Disparo do Evento

**Arquivo:** `apps/api-app/src/application/upload/complete-upload.usecase.ts`

**O que acontece ao completar o upload:**
1. Completa o multipart upload no S3 (o arquivo agora existe como objeto unico)
2. Cria um registro `Document` no banco com status `PENDING`
3. Publica mensagem na fila SQS com o evento `DOCUMENT_UPLOADED`

**S3 Key format:** `tenants/{tenantId}/documents/{uploadId}/{fileName}`

**Por que SQS (fila)?**
- **Desacoplamento:** o upload retorna imediatamente ao usuario (resposta rapida)
- **Resiliencia:** se o processamento falhar, a mensagem volta a fila
- **Backpressure:** se muitos uploads chegam ao mesmo tempo, a fila absorve o pico
- **Dead Letter Queue:** mensagens que falham N vezes vao para uma DLQ para investigacao

**Alternativas:**

| Alternativa | Pros | Contras |
|---|---|---|
| **S3 Event Notification direto** | Menos codigo, trigger automatico | Menos controle sobre payload, retry limitado |
| **EventBridge** | Roteamento por regras, fan-out facil | Mais complexo para caso simples |
| **SNS + SQS** | Fan-out para multiplos consumers | Overengineering se so ha 1 consumer |
| **Processar sincrono na request** | Simples | Timeout HTTP, UX horrivel para arquivos grandes |

---

## 4. Worker SQS -> Step Functions

**Arquivo:** `apps/api-app/src/infrastructure/queue/document-indexing.worker.ts`

**O que acontece:**
- Um worker no backend faz polling na fila SQS a cada 1 segundo
- Ao receber `DOCUMENT_UPLOADED`, inicia uma execucao do **Step Functions**

**Por que Step Functions?**
- Orquestracao visual de pipeline multi-etapa
- Retry automatico por etapa (se o chunk falha, nao precisa re-extrair texto)
- Timeout e error handling declarativos
- Observabilidade: cada execucao tem historico completo no console AWS
- Paralelismo futuro (ex: processar multiplos documentos simultaneamente)

**Alternativas:**

| Alternativa | Pros | Contras |
|---|---|---|
| **Uma unica Lambda monolitica** | Simples | Timeout de 15min, sem retry granular, dificil debug |
| **SQS chain (Lambda -> SQS -> Lambda)** | Desacoplado | Dificil rastrear fluxo completo, sem orquestracao |
| **ECS/Fargate task** | Sem limite de tempo | Mais caro, cold start maior |
| **Temporal/Step Functions local** | Portavel | Infra adicional para manter |

---

## 5. Pipeline de Processamento (3 Lambdas)

### 5a. Extract Text

**Arquivo:** `infra/lambdas/rag-pipeline-01-extract-text/handler.py`

```
Input: { bucket, key, document_id, tenant_id, workspace_id }
Output: { full_text, pages[], metadata, total_pages }
```

**O que faz:**
- Baixa o PDF do S3
- Usa `pypdf` para extrair texto pagina por pagina
- Se o payload resultante > 200KB, salva em S3 intermediario (limite do Step Functions)

**Por que separar extracao em Lambda propria?**
- Responsabilidade unica: se mudar a lib de extracao, so essa Lambda e afetada
- Diferentes tipos de arquivo podem ter Lambdas diferentes no futuro
- Limites de memoria/timeout independentes (PDFs grandes precisam de mais RAM)

**Alternativas:**

| Alternativa | Pros | Contras |
|---|---|---|
| **Amazon Textract** | OCR, handwriting, tabelas | Caro, assincrono, overkill para PDFs texto |
| **Apache Tika** | Multi-formato | Precisa de container (pesado para Lambda) |
| **Unstructured.io** | Melhor parsing de layout | Dependencia externa, custo |
| **PyMuPDF (fitz)** | Mais rapido que pypdf | Licenca GPL (complicacoes comerciais) |

---

### 5b. Chunk Text

**Arquivo:** `infra/lambdas/rag-pipeline-02-chunk-text/handler.py`

```
Config: chunk_size=1000, chunk_overlap=200
Output: { chunks[], total_chunks }
```

**O que faz:**
- Usa `RecursiveCharacterTextSplitter` do LangChain
- Divide o texto em pedacos de ~1000 caracteres com sobreposicao de 200
- Gera `chunk_id` deterministico (SHA256 de document_id + index)

**Por que chunk_size=1000 e overlap=200?**
- **1000 chars** ~ um paragrafo denso. Grande o suficiente para ter contexto semantico, pequeno o suficiente para ser relevante em busca
- **Overlap de 200** garante que uma frase cortada no limite ainda aparece completa em pelo menos um chunk (evita perder contexto de borda)
- O chunk_id deterministico permite **idempotencia** — re-processar o mesmo doc nao duplica dados

**Alternativas:**

| Alternativa | Pros | Contras |
|---|---|---|
| **Chunk por paragrafo/secao** | Respeita estrutura do documento | Tamanhos muito variaveis |
| **Semantic chunking** (por similaridade) | Chunks mais coerentes | Lento, precisa de embeddings previos |
| **Chunk por tokens** (tiktoken) | Alinhado com limite do modelo | Mais complexo, depende do modelo |
| **Chunk maior (2000-4000)** | Mais contexto por resultado | Menos precisao na busca, embedding mais diluido |
| **Chunk menor (256-512)** | Busca mais precisa | Perde contexto, mais chunks = mais custo |

---

### 5c. Embed & Store

**Arquivo:** `infra/lambdas/rag-pipeline-03-embed-and-store/handler.py`

```
Modelo: AWS Bedrock Cohere Embed v4 (1536 dimensoes)
Batch: 10 chunks por chamada
Destino: tabela vector_store no PostgreSQL com pgvector
```

**O que faz:**
1. Pega os chunks em batches de 10
2. Chama Bedrock para gerar embeddings (vetor de 1536 floats por chunk)
3. Insere no pgvector com `ON CONFLICT ... DO UPDATE` (upsert)

**Schema da tabela:**

```sql
vector_store (
  id, tenant_id, workspace_id, asset_id,
  chunk_ordinal, content_hash,
  embedding vector(1536),
  metadata jsonb
)
-- Unique: (tenant_id, asset_id, chunk_ordinal)
```

**Por que Bedrock Cohere Embed v4?**
- Gerenciado pela AWS (sem infra de modelo)
- 1536 dimensoes: melhor qualidade semantica com custo razoavel
- Latencia baixa (mesmo datacenter que as Lambdas)
- Pricing por token (sem GPU reservada)
- Suporte multilingual nativo

**Por que pgvector (e nao um banco vetorial dedicado)?**
- Ja tinham PostgreSQL na stack -> sem novo servico para operar
- Queries hibridas: filtrar por `tenant_id` + `workspace_id` E fazer busca vetorial na mesma query
- Transacoes ACID (consistencia com metadados)
- Custo menor que Pinecone/Weaviate para o volume atual

**Alternativas de embedding:**

| Alternativa | Pros | Contras |
|---|---|---|
| **OpenAI text-embedding-3-large** | Melhor qualidade em benchmarks | Dados saem da AWS, latencia de rede |
| **Cohere Embed v3** | Multilingual, bom custo-beneficio | Dimensao menor (1024) |
| **Amazon Titan Embed v2** | Nativo AWS, menor latencia | Qualidade inferior ao Cohere v4 |
| **Self-hosted (sentence-transformers)** | Controle total, sem custo por token | Infra GPU, manutencao |

**Alternativas de banco vetorial:**

| Alternativa | Pros | Contras |
|---|---|---|
| **Pinecone** | Serverless, escalavel, filtros nativos | Custo, vendor lock-in, dados fora |
| **Weaviate** | Hibrido (BM25 + vector), multi-tenant | Infra para operar |
| **Qdrant** | Rapido, filtros ricos | Self-hosted ou cloud caro |
| **OpenSearch + kNN** | Full-text + vetorial | Complexo, mais pesado |

---

## 6. Atualizacao de Status

**Arquivo:** `apps/api-app/src/application/document/update-document-status.usecase.ts`

O Step Functions chama um endpoint interno a cada transicao:

```
PENDING -> PROCESSING -> INDEXED (ou FAILED)
```

**Endpoint:** `PATCH /internal/documents/{documentId}/status`
**Autenticacao:** Header `x-internal-token` (secret compartilhado)

**Por que endpoint HTTP e nao update direto no banco?**
- Lambdas nao precisam de acesso direto ao banco da aplicacao
- Mantem a API como unica dona do schema
- Validacoes de dominio sao respeitadas (ex: nao pode ir de INDEXED -> PENDING)

**Alternativas:**
- Lambda atualiza banco diretamente: acoplamento, duplicacao de logica
- EventBridge: event-driven, mas mais complexo para status simples
- WebSocket push: real-time, mas infra adicional

---

## 7. Polling de Status (Frontend)

**Arquivo:** `apps/web/src/features/workspaces/hooks/use-indexing-polling.ts`

**O que faz:**
- A cada **3 segundos**, consulta `GET /workspaces/{workspaceId}/documents`
- Verifica se algum documento ainda esta em `PENDING` ou `PROCESSING`
- Para de pollar quando todos estao `INDEXED` ou `FAILED`

**Por que polling e nao WebSocket/SSE?**
- Simples de implementar e debugar
- Stateless (sem conexao persistente)
- Para o volume atual (poucos uploads por vez), 1 request a cada 3s e negligivel
- Funciona bem com load balancers e CDN

**Alternativas:**

| Alternativa | Pros | Contras |
|---|---|---|
| **WebSocket** | Real-time, sem delay | Conexao persistente, reconexao, stateful |
| **Server-Sent Events (SSE)** | Real-time, simples, unidirecional | Limite de conexoes por dominio |
| **Push notification (SNS -> AppSync)** | Escalavel | Complexidade para caso simples |

---

## Diagrama Resumido

```
+---------------------------------------------------------------------+
| FRONTEND                                                            |
|                                                                     |
|  [Seleciona arquivo] -> [Valida] -> [Chunked Upload 5MB parts]     |
|       |                                    |                        |
|  [Polling 3s] <---------------- [completeUpload -> documentId]      |
+---------|-----------------------------------------------------------+
          |                                  |
          | GET /documents                   | POST /uploads/complete
          v                                  v
+---------------------------------------------------------------------+
| BACKEND (api-app)                                                   |
|                                                                     |
|  [Document status] <-- PATCH /internal    [Create Document PENDING] |
|                                            [Publish SQS event]      |
+---------------------------------------------|------------------------+
                                              |
                                              v SQS: DOCUMENT_UPLOADED
+---------------------------------------------------------------------+
| WORKER -> STEP FUNCTIONS                                            |
|                                                                     |
|  MarkProcessing -> ExtractText -> ChunkText -> EmbedAndStore -> OK  |
|       |               |             |              |                |
|       v               v             v              v                |
|   HTTP PATCH      S3 -> pypdf    LangChain     Bedrock Titan        |
|                                  splitter      -> pgvector           |
+---------------------------------------------------------------------+
```

---

## Variaveis de Ambiente Necessarias (Secrets Manager)

Para rodar a pipeline de indexacao localmente, as seguintes variaveis devem estar definidas no **Secrets Manager** (secret `local/aira/app`). O script `provision-aws.mjs` as popula automaticamente:

| Variavel | Valor | Descricao |
|---|---|---|
| `TEXTRACT_FALLBACK_LOCAL` | `true` | Usa pdf-parse local em vez de AWS Textract |
| `MAX_CONCURRENT_INDEXING` | `3` | Max documentos indexando simultaneamente |
| `BEDROCK_EMBEDDING_MODEL_ID` | `cohere.embed-v4:0` | Modelo de embedding no Bedrock |
| `BEDROCK_AWS_PROFILE` | `546494700342_AIRA-DEV` | AWS profile para autenticacao no Bedrock |
| `EMBEDDING_DIMENSIONS` | `1536` | Dimensoes do vetor de embedding |

> **Importante:** Em staging/prod, estas variaveis devem ser configuradas no AWS Secrets Manager real. Sem elas, a pipeline de indexacao nao funciona corretamente.

---

## Decisoes Arquiteturais Chave

| Decisao | Motivacao |
|---|---|
| Upload chunked via backend | Controle de auth + resiliencia para arquivos grandes |
| SQS como buffer | Desacoplamento, retry, backpressure |
| Step Functions | Orquestracao visual, retry por etapa, observabilidade |
| 3 Lambdas separadas | Responsabilidade unica, escala independente |
| pgvector | Reutiliza Postgres existente, queries hibridas, ACID |
| Bedrock Cohere Embed v4 | Managed, multilingual nativo, 1536 dims, mesma regiao AWS |
| Polling 3s | Simplicidade, stateless, suficiente para o caso de uso |

---

## Arquivos Relevantes

| Componente | Caminho |
|---|---|
| Frontend Upload UI | `apps/web/src/features/workspaces/hooks/use-knowledge-uploads.ts` |
| Frontend Upload Service | `apps/web/src/features/workspaces/services/upload.service.ts` |
| Frontend Chunked Uploader | `apps/web/src/features/workspaces/services/chunked-uploader.ts` |
| Frontend Status Polling | `apps/web/src/features/workspaces/hooks/use-indexing-polling.ts` |
| API Gateway Route | `apps/api-gateway/src/routes/documents/upload.route.ts` |
| Uploads Controller | `apps/api-app/src/presentation/uploads/uploads.controller.ts` |
| Initiate Upload Use Case | `apps/api-app/src/application/upload/initiate-upload.usecase.ts` |
| Complete Upload Use Case | `apps/api-app/src/application/upload/complete-upload.usecase.ts` |
| S3 Upload Service | `apps/api-app/src/infrastructure/storage/s3-upload.service.ts` |
| Document Entity | `apps/api-app/src/domain/document/document.entity.ts` |
| Indexing Status Enum | `apps/api-app/src/domain/document/document-indexing-status.enum.ts` |
| SQS Worker | `apps/api-app/src/infrastructure/queue/document-indexing.worker.ts` |
| Step Functions Adapter | `apps/api-app/src/infrastructure/queue/sfn.adapter.ts` |
| Step Functions ASL | `infra/stepfunctions/vectorize-asset.asl.json` |
| Step Functions CDK | `infra/cdk/lib/step-functions-construct.ts` |
| Extract Text Lambda | `infra/lambdas/rag-pipeline-01-extract-text/handler.py` |
| Chunk Text Lambda | `infra/lambdas/rag-pipeline-02-chunk-text/handler.py` |
| Embed and Store Lambda | `infra/lambdas/rag-pipeline-03-embed-and-store/handler.py` |
| Update Document Status | `apps/api-app/src/application/document/update-document-status.usecase.ts` |

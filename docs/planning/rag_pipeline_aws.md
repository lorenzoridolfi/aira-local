# Plano: Integração RAG Pipeline AWS com Arquitetura AIRA

## Objetivo

Integrar `apps/rag_pipeline_aws/` (lambdas Python para extract_text, chunk_text, generate_embeddings) à arquitetura atual da plataforma AIRA, de modo que:

1. Após upload completo de arquivo no S3, a Lambda `aira_rag_extract_text` seja acionada.
2. A saída do extract_text dispare `aira_rag_chunk_text`.
3. Ao final, os embeddings sejam gravados no **pgvector** (tabela `vector_store` existente).
4. O frontend acompanhe o progresso de indexação em tempo real.
5. Tudo testável localmente via **ministack** (não LocalStack).

---

## Panorama da situação atual

| Componente | Estado atual |
|---|---|
| Upload S3 | Funcionando via `UploadsController` → multipart → S3 ministack |
| Document entity | Já tem `indexingStatus` com enum `PENDING → PROCESSING → INDEXED → FAILED` |
| pgvector | Tabela `vector_store` funcional, com `PgVectorRepository` e `IndexDocumentUseCase` |
| Embedding | Adapter multi-provider (Bedrock, OpenAI, Azure) já implementado |
| Step Functions CDK | Stub `vectorize-asset.asl.json` com states Pass — precisa de implementação real |
| Lambdas Python (`rag_pipeline_aws`) | Apontam para **S3 Vectors**, não pgvector. Usam Titan Embeddings direto. Desacopladas do backend |
| Frontend | Polling de `indexingStatus` via API — sem websocket de progresso |
| Ministack | Provisionado com S3 + SQS + DynamoDB — sem Lambda/Step Functions |

---

## Diagnóstico: o que não encaixa

O código da `rag_pipeline_aws` foi construído como **pipeline independente AWS-native** (S3 Vectors, Bedrock Titan, SAM deploy). A plataforma AIRA já tem:
- pgvector como banco vetorial
- Adapters de embedding configuráveis
- Isolamento por tenant/workspace
- Um flow parcialmente mapeado no CDK (`LambdaConstruct` + `StepFunctionsConstruct`)

**O caminho de menor atrito** não é usar as lambdas Python *exatamente como estão*, mas sim adaptar o código Python delas para rodar como handlers Lambda que:
1. Recebem input do Step Functions existente (`vectorize-asset`)
2. Falam com **pgvector** (PostgreSQL) ao invés de S3 Vectors
3. Usam o mesmo provider de embedding configurado na plataforma

---

## Plano de Alteração — 4 PRs

### PR 1 — Reestruturar lambdas Python para pgvector

**Objetivo:** Reorganizar `apps/rag_pipeline_aws/` em uma estrutura deployável e compatível com a arquitetura da plataforma.

**Nova estrutura:**

```
apps/rag_pipeline_aws/
├── lambdas/
│   ├── extract_text/
│   │   ├── handler.py          # Baseado no código existente (pypdf)
│   │   └── requirements.txt    # pypdf
│   ├── chunk_text/
│   │   ├── handler.py          # Baseado no código existente (langchain)
│   │   └── requirements.txt    # langchain-text-splitters
│   └── embed_and_store/
│       ├── handler.py          # NOVO: embeddings + INSERT no pgvector
│       └── requirements.txt    # psycopg2-binary, pgvector
├── shared/
│   └── db.py                   # Helper de conexão PG via Secrets Manager
├── template-local.yaml         # Template para testes no ministack (mock)
├── tests/
│   ├── test_extract_text.py
│   ├── test_chunk_text.py
│   └── test_embed_and_store.py
└── README.md
```

**Alterações no código:**

| Lambda | Alteração |
|---|---|
| `extract_text` | Manter como está — apenas mover para `lambdas/extract_text/` |
| `chunk_text` | Manter como está — apenas mover para `lambdas/chunk_text/` |
| `embed_and_store` (novo) | Substitui `handler.py` raiz: trocar S3 Vectors por `INSERT INTO vector_store` via psycopg2/pgvector. Usar mesmo schema da tabela existente (`id, tenant_id, workspace_id, asset_id, chunk_ordinal, content_hash, embedding, metadata`) |

**Contrato de entrada `embed_and_store`:**
```python
{
    "tenant_id": "uuid",
    "workspace_id": "uuid",
    "asset_id": "uuid (document.id)",
    "document_id": "uuid",
    "chunks": [...],  # ou "chunks_location": {...}
    "metadata": {...}
}
```

**Contrato de saída:**
```python
{
    "document_id": "...",
    "total_chunks_indexed": N,
    "status": "SUCCESS" | "PARTIAL_SUCCESS" | "FAILED"
}
```

---

### PR 2 — Implementar Step Function `vectorize-asset.asl.json` real

**Substituir o stub** `infra/stepfunctions/vectorize-asset.asl.json` com states reais:

```json
{
  "StartAt": "MarkProcessing",
  "States": {
    "MarkProcessing": {
      "Type": "Task",
      "Resource": "arn:aws:states:::http:invoke",
      "Parameters": {
        "Method": "PATCH",
        "Url": "${ApiAppUrl}/internal/documents/${documentId}/status",
        "Body": { "status": "PROCESSING" }
      },
      "Next": "ExtractText"
    },
    "ExtractText": {
      "Type": "Task",
      "Resource": "${ExtractTextLambdaArn}",
      "Next": "ChunkText",
      "Catch": [{ "ErrorEquals": ["States.ALL"], "Next": "MarkFailed" }]
    },
    "ChunkText": {
      "Type": "Task",
      "Resource": "${ChunkTextLambdaArn}",
      "Next": "CheckChunkCount",
      "Catch": [{ "ErrorEquals": ["States.ALL"], "Next": "MarkFailed" }]
    },
    "CheckChunkCount": {
      "Type": "Choice",
      "Choices": [
        { "Variable": "$.total_chunks", "NumericEquals": 0, "Next": "MarkFailed" }
      ],
      "Default": "EmbedAndStore"
    },
    "EmbedAndStore": {
      "Type": "Task",
      "Resource": "${EmbedAndStoreLambdaArn}",
      "Next": "MarkIndexed",
      "Catch": [{ "ErrorEquals": ["States.ALL"], "Next": "MarkFailed" }]
    },
    "MarkIndexed": {
      "Type": "Task",
      "Resource": "arn:aws:states:::http:invoke",
      "Parameters": {
        "Method": "PATCH",
        "Url": "${ApiAppUrl}/internal/documents/${documentId}/status",
        "Body": { "status": "INDEXED" }
      },
      "End": true
    },
    "MarkFailed": {
      "Type": "Task",
      "Resource": "arn:aws:states:::http:invoke",
      "Parameters": {
        "Method": "PATCH",
        "Url": "${ApiAppUrl}/internal/documents/${documentId}/status",
        "Body": { "status": "FAILED" }
      },
      "End": true
    }
  }
}
```

**Backend (api-app) — endpoint interno para atualizar status:**

```typescript
// PATCH /internal/documents/:documentId/status
// Body: { status: "PROCESSING" | "INDEXED" | "FAILED" }
// Validado com token interno (INTERNAL_UPLOAD_TOKEN)
```

---

### PR 3 — Trigger: upload completo → Step Function

**No `CompleteUploadUseCase`** (ou no `CreateDocumentUseCase`), após criar o documento com status `PENDING`:

1. Publicar um evento na fila **SQS** (`sqs-ai-local`) com payload:
   ```json
   {
     "type": "DOCUMENT_UPLOADED",
     "tenantId": "...",
     "workspaceId": "...",
     "documentId": "...",
     "s3Bucket": "...",
     "s3Key": "..."
   }
   ```

2. Um **consumer** (worker NestJS ou Lambda `ai-document` do CDK) consome essa fila e inicia a Step Function `vectorize-asset` com o input adequado.

**Decisão recomendada para dev local:** Criar um **worker/service NestJS** que:
- Escuta a fila SQS `sqs-ai-local`
- Em dev: chama `IndexDocumentUseCase` diretamente (que já faz embed + upsert no pgvector)
- Em staging/prod: dispara a Step Function via `StartExecution`

Isso evita rodar Lambdas Python localmente e aproveita a infra que já funciona no `api-app`.

---

### PR 4 — Frontend: acompanhamento de progresso

O frontend já consome `indexingStatus` dos documentos via `getDocuments()`. O plano:

1. **Polling com intervalo regressivo:** Quando o documento está `PENDING` ou `PROCESSING`, o frontend faz polling a cada 3s. Quando vira `INDEXED` ou `FAILED`, para.

2. **Componente `SourceItem` atualizado:** Mostrar badge de status:
   - `PENDING` → "Aguardando..." (icone clock)
   - `PROCESSING` → "Indexando..." (icone spinner)
   - `INDEXED` → "Pronto" (icone check verde)
   - `FAILED` → "Falhou" (icone alert + botao retry)

3. **Evolucao futura (opcional):** Substituir polling por WebSocket/SSE usando a DynamoDB `websocket_connections` que já existe provisionada. Mas polling é suficiente para MVP.

---

## Como testar localmente no ministack

O ministack suporta **S3 + SQS + DynamoDB + Lambda + Step Functions** ([ministack.org](https://ministack.org)). A estratégia de teste local:

### Opção A — Teste integrado via `api-app` (recomendado)

```bash
# 1. Subir infra local
docker compose up -d

# 2. Bootstrap (provisiona S3, SQS, etc.)
pnpm run bootstrap:local

# 3. Rodar api-app com worker SQS habilitado
pnpm --filter api-app dev

# 4. Fazer upload via frontend ou curl
# O CompleteUploadUseCase publica na SQS → worker consome → IndexDocumentUseCase
# → gera embeddings (Bedrock/OpenAI) → insere no pgvector

# 5. Verificar no banco
docker exec aira-postgres psql -U aira -d aira -c "SELECT COUNT(*) FROM vector_store;"
```

Neste caso, a pipeline toda roda **dentro do NestJS** usando os use cases existentes (`IndexDocumentUseCase`). Não precisa de Lambda Python localmente.

### Opção B — Teste unitário das Lambdas Python isoladas

```bash
# 1. Setup virtualenv
cd apps/rag_pipeline_aws
python -m venv .venv && source .venv/bin/activate
pip install -r lambdas/extract_text/requirements.txt
pip install -r lambdas/chunk_text/requirements.txt
pip install pytest moto boto3

# 2. Rodar testes com S3 mockado (moto)
pytest tests/ -v

# 3. Teste de integração com ministack S3 real
AWS_ENDPOINT_URL=http://localhost:4566 pytest tests/test_extract_text.py -v
```

### Opção C — Teste end-to-end simulando Step Function

```bash
# Script Python que simula a sequência do Step Functions:
python -c "
import json, subprocess, sys

# 1. Upload PDF pro ministack S3
subprocess.run(['aws', '--endpoint-url', 'http://localhost:4566', 's3', 'cp',
                'test.pdf', 's3://aira-documents-local/tenant/ws1/doc1.pdf'])

# 2. Simular ExtractText
from lambdas.extract_text.handler import lambda_handler as extract
result = extract({'bucket': 'aira-documents-local', 'key': 'tenant/ws1/doc1.pdf'}, None)
print(f'ExtractText: {result[\"extracted_pages\"]} pages')

# 3. Simular ChunkText
from lambdas.chunk_text.handler import lambda_handler as chunk
result = chunk(result, None)
print(f'ChunkText: {result[\"total_chunks\"]} chunks')

# 4. Simular EmbedAndStore (precisa de PG local + embedding provider)
from lambdas.embed_and_store.handler import lambda_handler as embed
result['tenant_id'] = '00000000-0000-0000-0000-000000000000'
result['workspace_id'] = 'ws-test'
result['asset_id'] = 'doc-test'
result = embed(result, None)
print(f'EmbedAndStore: {result[\"total_chunks_indexed\"]} indexed')
"
```

### Opção D — Pipeline completa via ministack (Lambda + Step Functions)

O `provision-aws.mjs` provisiona automaticamente as Lambdas e Step Functions no ministack:

```bash
# 1. Subir infra
docker compose up -d

# 2. Provisionar tudo (S3, SQS, DynamoDB, Lambda, Step Functions)
pnpm infra:provision

# 3. Testar o pipeline completo com S3 event trigger
aws --endpoint-url http://localhost:4566 --profile ministack \
  s3 cp test.pdf s3://aira-documents-local/tenant/ws1/doc1.pdf

# 4. Verificar execução da Step Function
aws --endpoint-url http://localhost:4566 --profile ministack \
  stepfunctions list-executions \
  --state-machine-arn arn:aws:states:us-east-1:000000000000:stateMachine:aira-local-vectorize-asset

# 5. Verificar vetores no banco
docker exec aira-postgres psql -U aira -d aira -c "SELECT COUNT(*) FROM vector_store;"
```

---

## Resumo do caminho de menor atrito

| Etapa | Ação | Complexidade |
|---|---|---|
| 1 | Criar endpoint interno `PATCH /internal/documents/:id/status` | Baixa |
| 2 | Após `CreateDocumentUseCase`, publicar evento SQS `DOCUMENT_UPLOADED` | Baixa |
| 3 | Criar worker SQS no `api-app` que: em dev → chama `IndexDocumentUseCase` diretamente; em prod → `StartExecution` na Step Function | Média |
| 4 | Adaptar lambdas Python: `embed_and_store` falar com pgvector (não S3 Vectors) | Média |
| 5 | Implementar `vectorize-asset.asl.json` real (substituir stub) | Média |
| 6 | Frontend: polling de status + badges visuais | Baixa |

**Para o dev local, a Opção A é a que funciona hoje com zero infra nova** — o pipeline roda inteiro dentro do NestJS via `IndexDocumentUseCase`, e as lambdas Python só são necessárias no deploy AWS real.

---

## Arquivos de referência

| Arquivo | Papel |
|---|---|
| `apps/api-app/src/application/vectors/index-document.usecase.ts` | Use case que faz embed + upsert no pgvector |
| `apps/api-app/src/infrastructure/vectors/pgvector.repository.ts` | Repository com INSERT na tabela `vector_store` |
| `apps/api-app/src/application/ports/embedding.port.ts` | Interface multi-provider de embedding |
| `apps/api-app/src/domain/document/document.entity.ts` | Entidade com `markIndexing()`, `markIndexed()`, `markIndexFailed()` |
| `apps/api-app/src/domain/document/document-indexing-status.enum.ts` | Enum `PENDING → PROCESSING → INDEXED → FAILED` |
| `apps/api-app/src/application/upload/complete-upload.usecase.ts` | Use case onde o trigger deve ser adicionado |
| `infra/stepfunctions/vectorize-asset.asl.json` | Stub a ser substituído pela definição real |
| `infra/cdk/lib/lambda-construct.ts` | Lambda trigger S3 → Step Function (CDK) |
| `infra/cdk/lib/step-functions-construct.ts` | Criação das state machines (CDK) |
| `scripts/dev/provision-aws.mjs` | Provisionamento de recursos no ministack |
| `apps/web/src/features/workspaces/hooks/use-knowledge-uploads.ts` | Hook de upload no frontend |
| `apps/web/src/features/workspaces/services/workspace-api-service.ts` | API service com `getDocuments()` que retorna `indexingStatus` |

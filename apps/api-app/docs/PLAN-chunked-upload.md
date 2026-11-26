# Plano de Implementação — Upload Chunkeado (Client-Initiated)
<i>Criado em 05/05/2026</i>

## Contexto

O `api-app` já possui um `S3UploadService` que faz multipart upload do S3 de forma stream-based
(o client envia o arquivo inteiro em uma única request HTTP e o servidor fragmenta internamente).

Para arquivos de até **500 MB**, essa abordagem é frágil: uma desconexão no meio da transferência
obriga o client a reenviar tudo. A solução é expor uma API de **upload resumível** onde o client
controla o envio chunk a chunk, podendo retomar de onde parou em caso de falha.

---

## Requisitos

| Requisito | Valor |
|-----------|-------|
| Extensões aceitas | `.png`, `.jpg`, `.jpeg`, `.pdf`, `.docx`, `.pptx`, `.xlsx` |
| Tamanho máximo | 500 MB |
| Tamanho mínimo do chunk | 5 MB (exigência do S3, exceto último chunk) |
| Tamanho máximo do chunk | 100 MB |
| Autenticação | JWT (Keycloak) — endpoint público (não internal) |
| Isolamento | Tenant extraído do JWT; S3 key organizado por tenant |

---

## Fora do Escopo

- Download/preview de arquivos (será outra US)
- Compressão de imagens ou conversão de formato
- Antivírus/scan de conteúdo (pode ser adicionado como step assíncrono futuro)
- Versionamento de arquivo (o S3 bucket já tem versioning habilitado)
- UI/frontend de upload (será implementado separadamente)

---

## Arquitetura — Endpoints REST

### 1. `POST /uploads` — Iniciar upload

Cria um multipart upload no S3 e retorna um `uploadId` para o client.

**Request:**
```json
{
  "fileName": "relatorio.pdf",
  "mimeType": "application/pdf",
  "fileSize": 52428800
}
```

**Validações:**
- `mimeType` deve estar na allowlist
- `fileSize` > 0 e <= 500 MB
- `fileName` não vazio, sanitizado (caracteres seguros)

**Response (201):**
```json
{
  "uploadId": "uuid-gerado",
  "s3UploadId": "aws-multipart-id",
  "key": "tenants/{tenantId}/documents/{uploadId}/{fileName}",
  "chunkSize": 5242880,
  "totalParts": 10
}
```

**Comportamento:**
- Gera UUID para o upload
- Calcula `totalParts = ceil(fileSize / chunkSize)`
- Chama `CreateMultipartUploadCommand` no S3
- Persiste metadados no banco (tabela `uploads`) com status `INITIATED`

---

### 2. `PUT /uploads/:uploadId/parts/:partNumber` — Enviar chunk

Client envia o body binário de um chunk individual.

**Headers:**
- `Content-Type: application/octet-stream`
- `Content-Length: <tamanho do chunk>`

**Validações:**
- `uploadId` existe e pertence ao tenant do JWT
- `partNumber` >= 1 e <= totalParts
- `Content-Length` >= 5 MB (exceto último part) e <= 100 MB
- Upload está com status `INITIATED` ou `IN_PROGRESS`

**Response (200):**
```json
{
  "partNumber": 3,
  "etag": "abc123"
}
```

**Comportamento:**
- Chama `UploadPartCommand` com retry + backoff (reusa lógica existente)
- Persiste `partNumber` + `etag` na tabela `upload_parts`
- Atualiza status do upload para `IN_PROGRESS` (se ainda era `INITIATED`)
- Retorna o ETag para o client (necessário no complete)

---

### 3. `POST /uploads/:uploadId/complete` — Finalizar upload

Client envia a lista de parts para completar o multipart upload.

**Request:**
```json
{
  "parts": [
    { "partNumber": 1, "etag": "abc" },
    { "partNumber": 2, "etag": "def" }
  ]
}
```

**Validações:**
- `uploadId` pertence ao tenant
- Todas as parts esperadas foram enviadas
- ETags conferem com os registrados no banco
- Status é `IN_PROGRESS`

**Response (200):**
```json
{
  "uploadId": "uuid",
  "key": "tenants/{tenantId}/documents/{uploadId}/relatorio.pdf",
  "bucket": "aira-documents-local",
  "etag": "final-etag",
  "size": 52428800,
  "status": "COMPLETED"
}
```

**Comportamento:**
- Chama `CompleteMultipartUploadCommand`
- Atualiza status para `COMPLETED`
- Emite evento de domínio `UPLOAD_COMPLETED` (para processamentos futuros)

---

### 4. `DELETE /uploads/:uploadId` — Abortar upload

Cancela um upload em andamento, limpando o multipart do S3.

**Validações:**
- `uploadId` pertence ao tenant
- Status não é `COMPLETED`

**Response (204):** sem body

**Comportamento:**
- Chama `AbortMultipartUploadCommand`
- Atualiza status para `ABORTED`

---

### 5. `GET /uploads/:uploadId` — Consultar status (opcional, útil para retomada)

**Response (200):**
```json
{
  "uploadId": "uuid",
  "status": "IN_PROGRESS",
  "fileName": "relatorio.pdf",
  "totalParts": 10,
  "uploadedParts": [1, 2, 3, 5],
  "createdAt": "2026-05-05T10:00:00Z"
}
```

Permite ao client saber quais parts já foram enviadas e retomar apenas as faltantes.

---

## Estrutura de Arquivos

```
src/
├── domain/
│   ├── errors/
│   │   └── upload-errors.ts          ← adicionar novos erros (UPLOAD_NOT_FOUND, UPLOAD_PART_INVALID)
│   └── upload/
│       ├── upload.entity.ts          ← entidade Upload (status, parts, metadata)
│       ├── upload-status.enum.ts     ← INITIATED | IN_PROGRESS | COMPLETED | ABORTED | EXPIRED
│       └── upload.repository.ts      ← interface do repositório (port)
│
├── application/
│   └── upload/
│       ├── initiate-upload.usecase.ts
│       ├── upload-part.usecase.ts
│       ├── complete-upload.usecase.ts
│       ├── abort-upload.usecase.ts
│       └── get-upload-status.usecase.ts
│
├── infrastructure/
│   ├── storage/
│   │   └── s3-upload.service.ts      ← extrair métodos individuais (createMultipart, uploadPart, complete, abort)
│   └── persistence/
│       └── prisma-upload.repository.ts  ← implementação Prisma do port
│
├── presentation/
│   └── uploads/
│       ├── uploads.module.ts
│       ├── uploads.controller.ts
│       └── dto/
│           ├── initiate-upload.dto.ts   ← Zod schema
│           ├── complete-upload.dto.ts   ← Zod schema
│           └── upload-response.dto.ts
│
└── config/
    └── constants.ts                  ← adicionar UPLOAD_ALLOWED_MIME_TYPES, UPLOAD_MAX_SIZE_BYTES etc.
```

---

## Migration (Prisma)

```sql
CREATE TABLE uploads (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL,
  status        TEXT NOT NULL DEFAULT 'INITIATED',
  file_name     TEXT NOT NULL,
  mime_type     TEXT NOT NULL,
  file_size     BIGINT NOT NULL,
  s3_upload_id  TEXT NOT NULL,
  s3_bucket     TEXT NOT NULL,
  s3_key        TEXT NOT NULL,
  total_parts   INT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at  TIMESTAMPTZ,

  CONSTRAINT chk_status CHECK (status IN ('INITIATED','IN_PROGRESS','COMPLETED','ABORTED','EXPIRED'))
);

CREATE TABLE upload_parts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id   UUID NOT NULL REFERENCES uploads(id) ON DELETE CASCADE,
  part_number INT NOT NULL,
  etag        TEXT NOT NULL,
  size        BIGINT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (upload_id, part_number)
);

-- RLS para isolamento de tenant
ALTER TABLE uploads ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON uploads
  USING (tenant_id = current_setting('app.current_tenant_id')::UUID);

CREATE INDEX idx_uploads_tenant_status ON uploads(tenant_id, status);
CREATE INDEX idx_upload_parts_upload_id ON upload_parts(upload_id);
```

---

## MIME Types Permitidos

```typescript
// config/constants.ts
export const UPLOAD_ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',   // .docx
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', // .pptx
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',         // .xlsx
]) as ReadonlySet<string>;
```

---

## Refatoração do S3UploadService

O service atual mistura orquestração (chunk stream, concurrency) com operações atômicas do S3.
Para suportar upload client-initiated, extraímos métodos públicos granulares:

```typescript
// Métodos a expor individualmente:
async createMultipartUpload(input: CreateUploadInput): Promise<string>       // retorna s3UploadId
async uploadPart(input: UploadPartInput): Promise<CompletedPart>             // com retry
async completeMultipartUpload(input: CompleteUploadInput): Promise<string>   // retorna etag final
async abortMultipartUpload(input: AbortUploadInput): Promise<void>

// O método streamUpload existente continua disponível para uso interno
```

---

## Segurança

| Ponto | Abordagem |
|-------|-----------|
| Autenticação | JWT validado pelo API Gateway; `api-app` extrai claims do token |
| Autorização | TenantGuard — extrai `tenantId` do JWT, injeta em todos os use cases |
| Isolamento S3 | Key prefixado por `tenants/{tenantId}/` |
| Isolamento DB | RLS na tabela `uploads` + `tenantId` obrigatório em toda query |
| Validação MIME | Allowlist no backend (não confiar no Content-Type do client) |
| Validação tamanho | `fileSize` validado no initiate; `Content-Length` de cada part validado |
| Upload orphan cleanup | Job agendado (CRON) para abortar uploads `INITIATED`/`IN_PROGRESS` com mais de 24h |

---

## Estratégia de Testes Unitários

Todos os use cases e a entidade de domínio são testados com **mocks/fakes** — sem I/O real.

### Estrutura de Arquivos de Teste

```
src/
├── domain/
│   └── upload/
│       └── __tests__/
│           └── upload.entity.spec.ts
├── application/
│   └── upload/
│       └── __tests__/
│           ├── initiate-upload.usecase.spec.ts
│           ├── upload-part.usecase.spec.ts
│           ├── complete-upload.usecase.spec.ts
│           ├── abort-upload.usecase.spec.ts
│           └── get-upload-status.usecase.spec.ts
└── infrastructure/
    └── storage/
        └── __tests__/
            └── s3-upload.service.spec.ts
```

### Fakes e Mocks

| Dependência | Fake/Mock |
|-------------|-----------|
| `UploadRepository` | `InMemoryUploadRepository` — array em memória, simula queries por tenantId |
| `S3UploadService` | `FakeS3UploadService` — retorna UploadId/ETags fictícios, simula falhas sob demanda |
| `PinoLogger` | Jest mock silencioso |

### Cenários por Use Case

**InitiateUploadUseCase:**
- deve criar upload com status INITIATED para MIME válido
- deve rejeitar MIME não permitido (UploadValidationError)
- deve rejeitar fileSize > 500 MB
- deve rejeitar fileSize <= 0
- deve rejeitar fileName vazio
- deve gerar S3 key com prefixo do tenantId

**UploadPartUseCase:**
- deve registrar part com etag retornado pelo S3
- deve rejeitar partNumber fora do range (< 1 ou > totalParts)
- deve rejeitar upload que não pertence ao tenant (UploadNotFoundError)
- deve rejeitar upload com status COMPLETED ou ABORTED
- deve rejeitar chunk < 5 MB (exceto último part)
- deve atualizar status de INITIATED para IN_PROGRESS no primeiro part

**CompleteUploadUseCase:**
- deve completar upload quando todas as parts foram enviadas
- deve rejeitar se faltam parts
- deve rejeitar se ETags não conferem com os registrados
- deve rejeitar upload que não pertence ao tenant
- deve rejeitar upload com status diferente de IN_PROGRESS
- deve atualizar status para COMPLETED e registrar completedAt

**AbortUploadUseCase:**
- deve abortar upload com status INITIATED
- deve abortar upload com status IN_PROGRESS
- deve rejeitar abort de upload já COMPLETED
- deve rejeitar upload que não pertence ao tenant
- deve chamar AbortMultipartUpload no S3

**GetUploadStatusUseCase:**
- deve retornar status e lista de parts já enviadas
- deve rejeitar upload que não pertence ao tenant

**Upload Entity (domain):**
- deve calcular totalParts corretamente (ceil de fileSize / chunkSize)
- deve validar transições de status (INITIATED→IN_PROGRESS→COMPLETED)
- deve rejeitar transições inválidas (COMPLETED→IN_PROGRESS)
- deve validar MIME type na criação
- deve sanitizar fileName (remover caracteres inseguros)

### Comando de Execução

```bash
cd apps/api-app
pnpm test                          # roda todos os testes unitários
pnpm test -- --watch               # modo watch durante desenvolvimento
pnpm test -- --coverage            # com relatório de cobertura
```

---

## Protocolo de Testes Manuais (Ambiente de Desenvolvimento)

### Pré-requisitos

```bash
# 1. Subir a infraestrutura local
docker compose up -d

# 2. Provisionar recursos (S3, SQS, DynamoDB, Keycloak)
pnpm infra:bootstrap

# 3. Rodar migrations do banco
cd apps/api-app && pnpm prisma migrate dev

# 4. Iniciar a API
pnpm dev
```

A API estará em `http://localhost:3001` e o S3 (ministack) em `http://localhost:4566`.

---

### Teste 1 — Fluxo completo (happy path)

```bash
# Variáveis de ambiente para os testes
export API=http://localhost:3001
export TOKEN="<jwt-válido-do-keycloak>"

# 1.1 — Iniciar upload
curl -s -X POST "$API/uploads" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "fileName": "documento-teste.pdf",
    "mimeType": "application/pdf",
    "fileSize": 10485760
  }' | jq .

# Guardar o uploadId e totalParts retornados
export UPLOAD_ID="<uploadId-da-resposta>"
```

```bash
# 1.2 — Enviar parts (simular arquivo de 10 MB = 2 parts de 5 MB)
# Gerar arquivo de teste
dd if=/dev/urandom of=/tmp/test-part1.bin bs=5242880 count=1 2>/dev/null
dd if=/dev/urandom of=/tmp/test-part2.bin bs=5242880 count=1 2>/dev/null

# Part 1
curl -s -X PUT "$API/uploads/$UPLOAD_ID/parts/1" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/octet-stream" \
  -H "Content-Length: 5242880" \
  --data-binary @/tmp/test-part1.bin | jq .

# Part 2
curl -s -X PUT "$API/uploads/$UPLOAD_ID/parts/2" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/octet-stream" \
  -H "Content-Length: 5242880" \
  --data-binary @/tmp/test-part2.bin | jq .
```

```bash
# 1.3 — Completar upload (usar ETags retornados nos steps anteriores)
curl -s -X POST "$API/uploads/$UPLOAD_ID/complete" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "parts": [
      { "partNumber": 1, "etag": "<etag-part-1>" },
      { "partNumber": 2, "etag": "<etag-part-2>" }
    ]
  }' | jq .
```

```bash
# 1.4 — Verificar arquivo no S3 (ministack)
aws --endpoint-url=http://localhost:4566 s3 ls \
  s3://aira-documents-local/tenants/ --recursive
```

**Resultado esperado:** arquivo presente no path `tenants/{tenantId}/documents/{uploadId}/documento-teste.pdf`

---

### Teste 2 — Validações de rejeição

```bash
# 2.1 — MIME type inválido
curl -s -X POST "$API/uploads" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"fileName": "virus.exe", "mimeType": "application/x-msdownload", "fileSize": 1024}' \
  | jq .
# Esperado: 422 UPLOAD_VALIDATION_ERROR

# 2.2 — Arquivo excede 500 MB
curl -s -X POST "$API/uploads" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"fileName": "enorme.pdf", "mimeType": "application/pdf", "fileSize": 524288001}' \
  | jq .
# Esperado: 422 UPLOAD_VALIDATION_ERROR

# 2.3 — Part number fora do range
curl -s -X PUT "$API/uploads/$UPLOAD_ID/parts/99" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/octet-stream" \
  -H "Content-Length: 5242880" \
  --data-binary @/tmp/test-part1.bin | jq .
# Esperado: 422 UPLOAD_PART_INVALID

# 2.4 — Complete com parts faltantes
curl -s -X POST "$API/uploads/$UPLOAD_ID/complete" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"parts": [{"partNumber": 1, "etag": "abc"}]}' | jq .
# Esperado: 422 (parts incompletas)
```

---

### Teste 3 — Isolamento de tenant

```bash
# 3.1 — Tenant A inicia upload
export TOKEN_A="<jwt-tenant-a>"
curl -s -X POST "$API/uploads" \
  -H "Authorization: Bearer $TOKEN_A" \
  -H "Content-Type: application/json" \
  -d '{"fileName": "a.pdf", "mimeType": "application/pdf", "fileSize": 5242880}' | jq .

export UPLOAD_A="<uploadId>"

# 3.2 — Tenant B tenta acessar upload do Tenant A
export TOKEN_B="<jwt-tenant-b>"
curl -s -X GET "$API/uploads/$UPLOAD_A" \
  -H "Authorization: Bearer $TOKEN_B" | jq .
# Esperado: 404 UPLOAD_NOT_FOUND (tenant B não enxerga upload do tenant A)
```

---

### Teste 4 — Abort e retomada

```bash
# 4.1 — Iniciar upload, enviar 1 part, abortar
curl -s -X DELETE "$API/uploads/$UPLOAD_ID" \
  -H "Authorization: Bearer $TOKEN" | jq .
# Esperado: 204

# 4.2 — Tentar enviar part após abort
curl -s -X PUT "$API/uploads/$UPLOAD_ID/parts/2" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/octet-stream" \
  --data-binary @/tmp/test-part1.bin | jq .
# Esperado: 422 (upload abortado)

# 4.3 — Retomada: consultar status para saber quais parts já foram enviadas
curl -s -X GET "$API/uploads/$UPLOAD_ID" \
  -H "Authorization: Bearer $TOKEN" | jq .
# Resposta inclui uploadedParts array — client reenvia apenas as faltantes
```

---

### Teste 5 — Todos os MIME types aceitos

```bash
# Testar initiate para cada tipo (basta verificar 201 no response)
for MIME in \
  "image/png" \
  "image/jpeg" \
  "application/pdf" \
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document" \
  "application/vnd.openxmlformats-officedocument.presentationml.presentation" \
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"; do
  echo "--- $MIME ---"
  curl -s -o /dev/null -w "%{http_code}" -X POST "$API/uploads" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"fileName\": \"test\", \"mimeType\": \"$MIME\", \"fileSize\": 5242880}"
  echo ""
done
# Esperado: todos retornam 201
```

---

### Teste automatizado — Script E2E

Para executar o fluxo completo (initiate, upload de todas as parts, complete e status) de forma automatizada, use o script em `test/e2e/uploads/`:

```bash
# Pré-requisitos: API rodando (porta 3001) + LocalStack (porta 4566)
node apps/api-app/test/e2e/uploads/upload-test.js
```

O script:
1. Lê o arquivo `test/e2e/uploads/test-file.pdf` e calcula as parts automaticamente
2. Executa cada etapa do fluxo (initiate → upload parts → complete → status)
3. Ao final, exibe a URL do LocalStack para verificar o arquivo no navegador

> Use um PDF real como fixture para validar a visualização no navegador.

---

### Checklist de Validação Manual

| # | Cenário | Esperado | OK? |
|---|---------|----------|-----|
| 1 | Happy path completo (initiate → parts → complete) | 200 + arquivo no S3 | |
| 2 | MIME inválido rejeitado | 422 | |
| 3 | Arquivo > 500 MB rejeitado | 422 | |
| 4 | Part fora do range rejeitado | 422 | |
| 5 | Complete com parts faltantes rejeitado | 422 | |
| 6 | Tenant B não acessa upload de Tenant A | 404 | |
| 7 | Abort cancela upload e limpa S3 | 204 + multipart abortado | |
| 8 | Part após abort rejeitado | 422 | |
| 9 | GET status retorna parts enviadas | 200 + array correto | |
| 10 | Todos os 6 MIME types aceitos | 201 para cada | |

---

## Plano de Execução (Tasks)

### PR 1 — Domain + Infra (base)
1. Migration Prisma (`uploads` + `upload_parts`)
2. Entidade `Upload` no domain
3. Interface `UploadRepository` (port)
4. Implementação `PrismaUploadRepository`
5. Refatoração do `S3UploadService` (extrair métodos granulares)
6. Constantes em `config/constants.ts`
7. Testes unitários: entidade, repository in-memory
8. Teste de integração: PrismaUploadRepository com isolamento de tenant

### PR 2 — Application (use cases)
1. `InitiateUploadUseCase`
2. `UploadPartUseCase`
3. `CompleteUploadUseCase`
4. `AbortUploadUseCase`
5. `GetUploadStatusUseCase`
6. Testes unitários de cada use case (repo in-memory + S3 mockado)

### PR 3 — Presentation (controller + module)
1. `UploadsController` com os 5 endpoints
2. DTOs com validação Zod
3. `UploadsModule` com guards e middleware
4. Testes E2E com supertest (S3 mockado via `aws-sdk-client-mock`)

### PR 4 — Cleanup job
1. CRON job para expirar uploads abandonados (>24h sem atividade)
2. Atualiza status para `EXPIRED` + chama `AbortMultipartUploadCommand`

---

## Dependências Novas

Nenhuma nova dependência é necessária. O stack atual já possui:
- `@aws-sdk/client-s3` — operações S3
- `@nestjs/common` + `@nestjs/platform-express` — framework
- `zod` — validação
- `@prisma/client` — persistência
- `aws-sdk-client-mock` — mock para testes

---

## Decisões de Design

| Decisão | Justificativa |
|---------|---------------|
| Upload state no banco (não apenas S3) | Permite consulta de status, retomada, e cleanup de orphans sem listar multipart uploads no S3 |
| ETags validados no complete | Garante integridade — client não pode enviar lista arbitrária |
| Chunk size calculado pelo server | Evita que clients enviem chunks menores que 5 MB (mínimo S3) |
| Sem presigned URLs | Upload sempre passa pelo backend — simplifica autenticação, validação e auditoria |
| RLS + TenantGuard (dupla camada) | Segurança defense-in-depth conforme padrão do projeto |

---

## Decisões Confirmadas

1. **Autenticação**: Endpoint acessado via **API Gateway**. O JWT chega validado pelo gateway; o `api-app` extrai claims (tenantId, userId) do token já verificado.
2. **Eventos**: **Não** publicar evento SQS ao completar upload. O processamento downstream (indexação, extração) não faz parte deste serviço.
3. **Presigned URLs**: **Descartado** — não será planejado nem como evolução. Upload sempre passa pelo backend.
4. **Formatos legados**: **Apenas formatos modernos** (`.docx`, `.pptx`, `.xlsx`). Formatos legados (`.doc`, `.ppt`, `.xls`) não serão aceitos.

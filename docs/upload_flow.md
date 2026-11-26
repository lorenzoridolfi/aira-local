# Fluxo completo do upload chunkeado

```
┌──────────┐      ┌─────────────┐      ┌─────────┐      ┌────┐
│ Frontend │ ───► │ API Gateway │ ───► │ api-app │ ───► │ S3 │
└──────────┘      └─────────────┘      └─────────┘      └────┘
```

---

## 1. Frontend seleciona o arquivo (ex: relatorio.pdf, 12 MB)

O browser tem o arquivo em memória. O frontend não envia tudo de uma vez. Ele primeiro pede ao backend "quero fazer um upload" e recebe instruções de como fatiar.

---

## 2. POST /uploads — "Quero subir um arquivo"

**Frontend → Gateway → api-app**

```json
{ "fileName": "relatorio.pdf", "mimeType": "application/pdf", "fileSize": 12582912 }
```

O Gateway valida o JWT e repassa. O api-app:

- Valida MIME type e tamanho
- Pede ao S3: "abre um multipart upload" → S3 retorna um `s3UploadId`
- Salva no banco: registro na tabela `uploads` com status `INITIATED`
- Responde ao frontend:

```json
{ "uploadId": "abc-123", "chunkSize": 5242880, "totalParts": 3 }
```

Agora o frontend sabe: "preciso fatiar meu arquivo em 3 pedaços de ~5 MB".

---

## 3. Frontend fatia o arquivo e envia pedaço a pedaço

O browser faz `file.slice(0, 5MB)`, `file.slice(5MB, 10MB)`, `file.slice(10MB, 12MB)`.

Para cada fatia, faz:

```
PUT /uploads/abc-123/parts/1 — body binário do chunk
```

O api-app:

- Valida que o upload pertence ao tenant e está ativo
- Envia o chunk pro S3 com `UploadPartCommand` (com retry automático)
- S3 retorna um etag (hash do chunk)
- Salva no banco: `upload_parts` (partNumber + etag)
- Responde:

```json
{ "partNumber": 1, "etag": "a1b2c3" }
```

O frontend guarda esse etag. Repete para parts 2 e 3.

Se a internet cair no meio: o frontend faz `GET /uploads/abc-123`, descobre quais parts já foram enviadas, e reenvia apenas as faltantes. Nada se perde.

---

## 4. POST /uploads/abc-123/complete — "Terminei, fecha o upload"

Frontend envia a lista completa:

```json
{
  "parts": [
    { "partNumber": 1, "etag": "a1b2c3" },
    { "partNumber": 2, "etag": "d4e5f6" },
    { "partNumber": 3, "etag": "g7h8i9" }
  ]
}
```

O api-app:

- Confere que todas as parts estão no banco e os etags batem
- Chama `CompleteMultipartUploadCommand` no S3 → S3 junta os 3 pedaços em um único arquivo
- Atualiza banco: status → `COMPLETED`
- Responde:

```json
{ "status": "COMPLETED", "key": "tenants/.../relatorio.pdf" }
```

---

## 5. Resultado final

No S3, o arquivo `relatorio.pdf` completo (12 MB) existe como se tivesse sido enviado de uma vez só. O multipart é transparente — qualquer serviço que ler esse objeto do S3 recebe o PDF inteiro, sem saber que foi enviado em 3 pedaços.

---

## Resumo visual

```
Frontend                     api-app                         S3
   │                            │                            │
   │── POST /uploads ──────────►│── CreateMultipartUpload ──►│
   │◄── { uploadId, chunks } ──│◄── s3UploadId ────────────│
   │                            │                            │
   │── PUT /parts/1 (5MB) ────►│── UploadPart #1 ─────────►│
   │◄── { etag: "a1b2c3" } ───│◄── ETag ──────────────────│
   │                            │                            │
   │── PUT /parts/2 (5MB) ────►│── UploadPart #2 ─────────►│
   │◄── { etag: "d4e5f6" } ───│◄── ETag ──────────────────│
   │                            │                            │
   │── PUT /parts/3 (2MB) ────►│── UploadPart #3 ─────────►│
   │◄── { etag: "g7h8i9" } ───│◄── ETag ──────────────────│
   │                            │                            │
   │── POST /complete ─────────►│── CompleteMultipart ──────►│
   │◄── { COMPLETED } ─────────│◄── arquivo montado ───────│
```

O ponto-chave: o frontend controla o ritmo. Se cair a conexão, ele retoma de onde parou. O backend nunca precisa manter 500 MB em memória — cada request traz no máximo 5-100 MB, que vai direto pro S3.

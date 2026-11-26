# PLAN — CloudFront Signed URLs para Download de Documentos

## Contexto

Documentos são armazenados em bucket S3 privado (`BlockPublicAccess.BLOCK_ALL`).
Para permitir download pelo frontend, o GET de listagem/detalhe de documents retornará
um campo `signed_url` — URL temporária assinada que dá acesso de leitura ao objeto.

- **Produção/Staging:** URL assinada via CloudFront (distribuição com OAC → S3).
- **Dev local (ministack):** S3 pre-signed URL direto no ministack.

> Ministack emula a API de CloudFront (create-distribution, OAC, etc.) como metadata,
> mas **não serve conteúdo nem assina URLs**. Por isso, em dev usamos S3 pre-signed.

---

## Arquitetura

```
┌─────────────────────────────────────────────────────┐
│  DocumentUrlPort.generateSignedUrl(bucket, key)     │
└──────────────────────┬──────────────────────────────┘
                       │
        ┌──────────────┴──────────────┐
        │ AWS_ENDPOINT_URL definido?   │
        └──────────────┬──────────────┘
              │                  │
         SIM (dev)          NÃO (prod)
              │                  │
    S3PresignedUrlService   CloudFrontUrlService
              │                  │
    localhost:4566/bucket/key   https://<dist>.cloudfront.net/key
    (funcional no ministack)   (signed com keypair RSA)
```

---

## Arquivos afetados

| Camada         | Arquivo                                                    | Ação     |
|----------------|------------------------------------------------------------|----------|
| Application    | `src/application/document/ports/document-url.port.ts`      | Criar    |
| Infrastructure | `src/infrastructure/storage/s3-presigned-url.service.ts`   | Criar    |
| Infrastructure | `src/infrastructure/storage/cloudfront-url.service.ts`     | Criar    |
| Infrastructure | `src/infrastructure/storage/document-url.provider.ts`      | Criar    |
| Application    | `src/application/document/list-documents.usecase.ts`       | Modificar|
| Application    | `src/application/document/get-document.usecase.ts`         | Modificar|
| Config         | `src/config/env.ts`                                        | Modificar|
| Docker         | `docker/ministack/init-cloudfront.sh`                      | Criar    |
| Docker         | `docker-compose.yml`                                       | Modificar|
| Infra          | Module de storage (registrar provider)                     | Modificar|

---

## Contratos

### Port

```ts
// application/document/ports/document-url.port.ts
export interface DocumentUrlPort {
  generateSignedUrl(bucket: string, key: string): Promise<string>;
}
export const DOCUMENT_URL_PORT = Symbol('DocumentUrlPort');
```

### Output enriquecido

```ts
export interface DocumentWithUrl extends DocumentProps {
  signed_url: string;
}

export interface ListDocumentsOutput {
  data: DocumentWithUrl[];
  total: number;
  page: number;
  limit: number;
}
```

---

## Variáveis de ambiente (novas)

```env
# CloudFront — obrigatórias em prod/staging, ignoradas em dev
CLOUDFRONT_DOMAIN=           # ex: d1234abcdef.cloudfront.net
CLOUDFRONT_KEY_PAIR_ID=      # ex: K2XXXXXXXXX
CLOUDFRONT_PRIVATE_KEY=      # PEM da chave privada (base64 ou multiline)

# Compartilhada
SIGNED_URL_EXPIRES_IN=3600   # TTL em segundos (default 1h)
```

---

## Implementações

### S3PresignedUrlService (dev/ministack)

- Usa `@aws-sdk/s3-request-presigner` com o `S3Client` existente.
- Quando `AWS_ENDPOINT_URL=http://localhost:4566`, a URL gerada aponta para ministack.
- Funcional para download real em ambiente local.

### CloudFrontUrlService (prod/staging)

- Usa `@aws-sdk/cloudfront-signer`.
- Assina com chave privada RSA (keypair registrada na distribuição).
- URL formato: `https://{CLOUDFRONT_DOMAIN}/{s3Key}?Expires=...&Signature=...&Key-Pair-Id=...`

### Factory Provider

```ts
// infrastructure/storage/document-url.provider.ts
export const documentUrlProvider: Provider = {
  provide: DOCUMENT_URL_PORT,
  useFactory: (s3: S3Client) => {
    if (env.AWS_ENDPOINT_URL) {
      return new S3PresignedUrlService(s3);
    }
    return new CloudFrontUrlService();
  },
  inject: [S3_CLIENT],
};
```

---

## Ministack — paridade de API

Script `docker/ministack/init-cloudfront.sh` cria distribution e OAC no ministack
para manter paridade de infraestrutura (testes de CDK, validação de API calls):

```bash
awslocal cloudfront create-distribution \
  --origin-domain-name aira-documents-local.s3.localhost.localstack.cloud:4566 \
  --default-root-object index.html

awslocal cloudfront create-origin-access-control \
  --origin-access-control-config \
    Name=aira-docs-oac,SigningProtocol=sigv4,SigningBehavior=always,OriginAccessControlOriginType=s3
```

> Nota: distribuições no ministack são metadata-only. O download real usa S3 pre-signed.

---

## Dependências novas

| Pacote                          | Justificativa                    |
|---------------------------------|----------------------------------|
| `@aws-sdk/s3-request-presigner` | S3 pre-signed URLs (dev)        |
| `@aws-sdk/cloudfront-signer`    | CloudFront signed URLs (prod)   |

---

## Sequência de implementação

1. Instalar dependências npm
2. Adicionar env vars em `env.ts` + `.env.example`
3. Criar port `DocumentUrlPort`
4. Criar `S3PresignedUrlService`
5. Criar `CloudFrontUrlService`
6. Criar factory provider + registrar no module
7. Modificar `ListDocumentsUseCase` e `GetDocumentUseCase`
8. Criar init script CloudFront para ministack
9. Testes unitários (mock do port)
10. Teste de integração (ministack S3 pre-signed → download funciona)

---

## Bug fix: upload chunkeado gerando arquivos 0kb

**Causa raiz:** O content type parser de `application/octet-stream` no api-gateway
chamava `done(null)` sem repassar o stream (`_payload`). Fastify drenava o body
internamente, e `@fastify/http-proxy` com `proxyPayloads: false` encaminhava um
stream vazio ao api-app — resultando em objetos de 0 bytes no S3.

**Correção aplicada** (`apps/api-gateway/src/app.ts`):

1. Content type parser agora repassa o stream: `done(null, payload)` em vez de `done(null)`
2. Proxy `/api/app` mudou para `proxyPayloads: true` — `reply-from` detecta o Readable
   em `request.body` e faz pipe direto ao upstream sem buffer intermediário

**Impacto:** Nenhuma regressão — requests JSON (initiate, complete) são re-serializados
automaticamente pelo `reply-from` antes de enviar ao upstream (overhead negligível).

---

## Fora do escopo

- Nova distribuição CloudFront no CDK (PR de infra separado)
- Geração de keypair RSA (feito manualmente ou via CI no staging)
- Cache de signed URLs (URLs são geradas on-the-fly, TTL de 1h é suficiente)
- Streaming/proxy de download via backend (download é direto via URL assinada)

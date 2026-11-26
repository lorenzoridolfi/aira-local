# 030 — GET /app/workspaces/:id/documents → 500 em dev

**Sintoma:** `GET https://aira-plataform-gateway.mjvmobile.com.br/api/app/workspaces/7dd3a000-…/documents?page=1&limit=100` → 500.

**Causa (log do api-app, 30/09 14:18, correlation e40e6ee4-…):**
`TypeError [ERR_INVALID_ARG_TYPE]: The "privateKey.key" property must be … Received undefined`
em `CloudFrontUrlService.generateSignedUrl` ← `ListDocumentsUseCase` (assina a URL de cada documento).

`documentUrlProvider` escolhia CloudFront sempre que não havia `AWS_ENDPOINT_URL`, sem checar se
`CLOUDFRONT_DOMAIN/KEY_PAIR_ID/PRIVATE_KEY` existiam (todas `optional()` no env). Em dev (546494700342) não há
distribuição CloudFront para o bucket de documentos nem public key — só a do front. Qualquer workspace com ≥1 documento quebra.

**Fix:** CloudFront só com as três envs; senão, URL pré-assinada do S3 + warn no boot.
**Verify:** `document-url.provider.spec.ts` (5 casos); `vitest src/infrastructure src/application/document` 522/522; `tsc -p tsconfig.build.json` limpo.

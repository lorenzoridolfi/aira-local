# 030 — Summary

- `apps/api-app/src/infrastructure/storage/document-url.provider.ts`: `createDocumentUrlService` com fallback para S3 pré-assinado.
- `apps/api-app/src/infrastructure/storage/document-url.provider.spec.ts`: novo.

**Pendente:** deploy do api-app em dev. Depois do deploy a listagem volta; o link `signedUrl` só abre se a `AiraTaskRole`
tiver `s3:GetObject` em `dev-aira-bucket/*` — hoje não tem nenhuma permissão S3 (ver `.specs/features/api-app-upload-permissao-s3/PEDIDO-INFRA.md`).

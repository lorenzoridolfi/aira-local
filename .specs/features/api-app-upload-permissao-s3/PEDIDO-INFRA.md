# Pedido ao infra — liberar acesso da api-app (dev) ao bucket `dev-aira-bucket`

1. O upload de documentos em dev (`POST /api/app/uploads`) retorna 500 porque o S3 nega o acesso: `AccessDenied ... AiraTaskRole is not authorized to perform: s3:PutObject on dev-aira-bucket`.
2. A causa é que a `AiraTaskRole` (role dos containers ECS da stack `AiraPlatformDevStack`) só tem permissão para Secrets Manager e SQS, e nenhuma para S3.
3. Pedimos que seja incluída na policy dessa role: `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` e `s3:AbortMultipartUpload` no recurso `arn:aws:s3:::dev-aira-bucket/*`.
4. O `PutObject` cobre o upload em partes, o `GetObject` a leitura e o download por link temporário, o `DeleteObject` a exclusão e o `AbortMultipartUpload` o cancelamento de um upload interrompido.
5. A mudança precisa entrar no código da stack, e não direto no console, porque um ajuste manual é desfeito no próximo deploy.

---

## Evidências (29/09/2026, conta 546494700342)

- Log do api-app (`AiraPlatformDevStack-TaskDefPRDAiraAppApplicationServiceContainerLogGroup73D83BB2-JB2akLzrs17B`): `AccessDenied` em `S3UploadService.createMultipart`. Ocorrências: 2 em 22/09, 10 em 23/09, 1 em 29/09 (correlation_id `68f71ccf-ed16-4a04-8c07-50a879c50c02`).
- `AiraTaskRole` é a task role dos 6 serviços ECS do `Aira-Cluster`. Única policy: inline `TaskRoleDefaultPolicy07FC53DE` (Secrets `dev/aira/app` + SQS `dev-aira-queue.fifo`). Sem managed policy nem permissions boundary.
- O template implantado da `AiraPlatformDevStack` (recurso `TaskRole30FC0FBB`) nunca concedeu S3. CloudTrail sem alterações de policy na role em 90 dias, ou seja, não é drift.
- A bucket policy do `dev-aira-bucket` tem só o Deny de acesso sem TLS e não cita a role.
- Ações conferidas no código do api-app: `CreateMultipartUpload`/`UploadPart`/`CompleteMultipartUpload` (→ `s3:PutObject`), `AbortMultipartUpload`, `GetObject` (inclusive URL pré-assinada), `DeleteObject`.
- O `infra/cdk` deste repo concede essas permissões à role espelho `aira-task-<env>` (ministack/staging), mas não é a fonte da stack de dev.

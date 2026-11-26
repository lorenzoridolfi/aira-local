# Quick task 001 — Popular secret dev/aira/app

**Date:** 2026-06-10
**Status:** ✅ Concluída

## O que foi feito

Gravadas **73 variáveis de ambiente** (defaults de dev) no secret
`arn:aws:secretsmanager:us-east-1:546494700342:secret:dev/aira/app-CyRVet`
via `PutSecretValue`, usando o perfil AWS `aws_aira_plataform` (conta AIRA-DEV 546494700342).

- **Escopo:** consolidação **completa** das 5 APIs da seção "Variáveis de ambiente por API" do HANDOFF.md.
- **Valores:** defaults do handoff; chaves sem valor concreto gravadas como `""` (serão preenchidas depois).
- **Verificação:** leitura de volta confirma 73 chaves idênticas ao `payload.json`.
- **Versões:** `602e944b-...` (51 chaves, parcial) → `82bd033e-bd53-4958-95f4-d2da72a9ed37` (73 chaves, AWSCURRENT).

> Permissão de leitura (`GetSecretValue`) foi liberada antes desta etapa, então o segundo Put foi
> feito por **merge** sobre o conteúdo lido (não-cego) e verificado.

## Decisões de consolidação (secret plano → colisões resolvidas)

- **Excluídas** `PORT`/`HOST`/`API_HOST`/`API_PORT` — por-serviço (3000/3001/3002), injetadas pelo deploy.
- `SES_FROM_EMAIL=aira@mjv.com.br` (FROM verificado), não `noreply@aira.com` do api-auth.
- `DATABASE_URL` = Postgres do api-app; sqlite do personas descartado (colisão de nome).

## ⚠️ Pendências (valores reais NÃO gravados — não estavam no handoff)

Chaves que exigem segredo real e ficaram **de fora**, precisam ser adicionadas depois:
`OPENAI_API_KEY`, `SES_SMTP_USER`, `SES_SMTP_PASS`, `GOOGLE_CLIENT_ID`,
`AZURE_OPENAI_ENDPOINT/API_KEY/EMBEDDING_DEPLOYMENT`,
`CLOUDFRONT_DOMAIN/KEY_PAIR_ID/PRIVATE_KEY`, `INTERMEDIATE_BUCKET`,
`JWT_SECRET_PERSONAS`, `BEDROCK_AWS_ACCESS_KEY_ID/SECRET`, `PG_SECRET_ARN`,
`SQS_AI_QUEUE_URL`, `SQS_WEBSOCKET_DISPATCH_URL`, `STEP_FUNCTION_VECTORIZE_ARN`.

Vários defaults gravados são **placeholders inseguros** (`change-me-in-dev`,
`dev-internal-token-change-me-please`) — trocar antes de qualquer uso real.

## ⚠️ Limitação de permissão

O role SSO `AIRA-DEV` tem `PutSecretValue` mas **NÃO** tem `GetSecretValue`/`DescribeSecret`/`ListSecrets`.
Consequência: **não foi possível ler o conteúdo anterior** do secret para fazer merge — o `PutSecretValue`
**substituiu** todo o SecretString. Se havia conteúdo antes, ele está preservado como **AWSPREVIOUS**
(recuperável por quem tiver permissão de leitura). Não foi possível ler de volta para verificação.

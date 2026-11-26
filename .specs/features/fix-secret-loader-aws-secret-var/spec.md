# Fix: secret-loader não carrega secret na AWS (AWS_SECRET_ARN vs AWS_SECRET_NAME)

## Contexto

O **AIRA-APP-SERVICE** (ECS Fargate, conta AIRA-DEV `546494700342`, cluster `Aira-Cluster`)
está em **crash-loop** no boot:

```
TypeError: Cannot read properties of undefined (reading 'includes')
    at new PrismaService (apps/api-app/dist/infrastructure/prisma/prisma.service.js:28)
```

`PrismaService` lê `process.env.DATABASE_URL!` cru e chama `.includes('localhost')`;
`DATABASE_URL` está `undefined` porque o secret do Secrets Manager **nunca é carregado**.

## Causa raiz

Divergência de nome de variável introduzida em `3724097` (2026-06-12,
*"refactor(bootstrap): .env das APIs com vars mínimas + AWS_SECRET_ARN"*):

| Onde | Variável |
|------|----------|
| `secret-loader.ts` (api-app, api-auth, api-gateway) lê | `AWS_SECRET_ARN` |
| Task definitions ECS injetam (todas as services) | `AWS_SECRET_NAME` |
| `.env` local (atualizado no mesmo commit) | `AWS_SECRET_ARN` |

Na AWS `AWS_SECRET_ARN` é vazio → `loadSecretIntoEnv()` faz `return` cedo → nenhum valor
(`DATABASE_URL`, etc.) entra em `process.env`. O secret `dev/aira/app` **contém** `DATABASE_URL`.
api-auth/api-gateway sobem mesmo assim (não instanciam Prisma no boot); o api-app cai.

## Requisitos

- **SL-01** — WHEN `AWS_SECRET_ARN` está vazio mas `AWS_SECRET_NAME` está definido THEN
  `loadSecretIntoEnv()` SHALL usar `AWS_SECRET_NAME` como `SecretId`.
- **SL-02** — WHEN nenhum dos dois está definido THEN SHALL ser no-op (comportamento atual).
- **SL-03** — WHEN `AWS_SECRET_ARN` está definido THEN SHALL ter precedência (compat. com `.env` local).
- **SL-04** — A correção SHALL ser aplicada de forma idêntica em api-app, api-auth e api-gateway.
- **SL-05** — WHEN o `GetSecretValue` falha por erro de **autorização/credencial**
  (`AccessDeniedException`, `UnrecognizedClientException`, `ExpiredTokenException`,
  `CredentialsProviderError`) THEN `loadSecretIntoEnv()` SHALL degradar (warn + continuar),
  **mesmo em produção**, em vez de derrubar o boot — o app cai nas vars já injetadas pelo
  ambiente (bloco `secrets` da task def) + defaults. Erro de secret ausente
  (`ResourceNotFoundException`) ou JSON inválido CONTINUA fatal em produção.

## Decisão (usuário, 2026-06-15)

- Corrigir no **código** (aceitar ambos os nomes), não na infra — a task def não está no CDK deste repo.
- Escopo: código + testes + gate local. **Sem** rebuild/deploy.

## Status

✅ Implementado (2026-06-15) — `secret-loader.ts` das 3 APIs Node lê
`AWS_SECRET_ARN ?? AWS_SECRET_NAME`. Testes: 6/6 verdes em api-app, api-auth e api-gateway.
**Pendente para surtir efeito na AWS:** rebuild da imagem + redeploy das services (não feito por decisão de escopo).

## api-auth (mesmo bug, não-fatal)

`running 1/1` com `GET /health → 200`, mas spam contínuo de
`[ioredis] connect ECONNREFUSED 127.0.0.1:6379`: `REDIS_URL` caiu no default (localhost)
porque o secret não carregou. **Coberto pelo mesmo fix** do `secret-loader.ts`; resolve no redeploy.

## api-personas (`apps/api-personas-sinteticas-quali`) — dois bugs empilhados

1. **`/app/dados` PermissionError** (`config.py:10` `os.makedirs`) — crash no import.
   `dados/` é gitignored → ausente no build da CI; `/app` pertence ao root (WORKDIR) e o
   container roda `USER app` não-root → não cria o subdir.
   **Fix:** Dockerfile `RUN mkdir -p /app/dados && chown -R app:app /app` antes do `USER app`.
2. **Mesmo mismatch do secret** (`config.py:19` lia só `AWS_SECRET_ARN`).
   **Fix:** `os.getenv("AWS_SECRET_ARN") or os.getenv("AWS_SECRET_NAME", "")`.

Testes: `tests/test_config.py` → 23 passa (incl. 2 novos: fallback NAME + precedência ARN).
1 falha **pré-existente** (`test_chama_boto3_com_regiao_correta`) por `.env` local vazando
`AWS_ENDPOINT_URL` — não relacionada, confirmada via `git stash`.

## Status final (2026-06-15)

| Service | Causa | Fix | Pendência |
|---|---|---|---|
| api-app | secret não carrega → `DATABASE_URL` undefined | `secret-loader.ts` aceita ambos | redeploy |
| api-auth | secret não carrega → Redis localhost | idem | redeploy |
| api-personas | `/app/dados` + secret mismatch | Dockerfile + `config.py` | rebuild + redeploy |

## Regressão pós-rebuild: api-auth em crash-loop (2026-06-16)

Após rebuild da imagem com o fix SL-01, o `api-auth` (ECS Fargate, task
`6e1739e4d3e149caaf3475539850ce7a`) passou a **crash-loop** (exit 1):

```
AccessDeniedException: User: arn:aws:sts::546494700342:assumed-role/AiraTaskRole/...
  is not authorized to perform: secretsmanager:GetSecretValue
  on resource: arn:aws:secretsmanager:us-east-1:546494700342:secret:dev/aira/app-CyRVet
  ...
  at loadSecretIntoEnv (apps/api-auth/dist/config/secret-loader.js:17)
  at bootstrap (apps/api-auth/dist/main.js:48)
```

**Causa raiz:** o SL-01 fez o loader *finalmente* chamar `GetSecretValue` (antes fazia
`return` cedo porque `AWS_SECRET_ARN` era vazio). Isso destapou um gap de **IAM**: a
`AiraTaskRole` (compartilhada pelas 5 services) só tem permissões de SQS — **não** tem
`secretsmanager:GetSecretValue`. Em `NODE_ENV=production` o `throw err` virou crash-loop.
A *execution role* tem acesso (injeta `GOOGLE_CLIENT_ID`/`SES_SMTP_USER`/`SES_SMTP_PASS`
via bloco `secrets`); a *task role* (usada pelo SDK em runtime) não.

**Decisão (usuário, 2026-06-16):** corrigir **só no código** — sem tocar `/infra/CDK` e
**sem permissão para alterar recursos na AWS** (confirmado: `iam:PutRolePolicy` negado).

**Fix (SL-05):** `secret-loader.ts` das 3 APIs Node trata erros de autorização/credencial
como **não-fatais mesmo em produção** → degrada para env injetada + defaults em vez de
crash-loop. Misconfig real (secret ausente / JSON inválido) continua fatal.
Testes: **api-auth 7/7** (+1 novo: AccessDenied não-fatal em prod), gateway 6/6, app 6/6.

**Efeito por service (após rebuild + redeploy):**

| Service | Boot após SL-05 | Observação |
|---|---|---|
| api-auth | ✅ sobe (não cai mais) | degradado: `REDIS_URL`/JWT keys no default até o secret ser legível |
| api-gateway | ✅ sobe | idem (tolera secret ausente) |
| api-app | ⚠️ ainda cai | exige `DATABASE_URL` (Prisma) que só vem do secret — código não resolve |

**Resolução completa (requer infra — fora do meu escopo/permissão), escolher 1:**
1. Conceder `secretsmanager:GetSecretValue` sobre `dev/aira/app-*` à `AiraTaskRole`, **ou**
2. Injetar as chaves restantes (`DATABASE_URL`, `REDIS_URL`, JWT keys, …) via bloco
   `secrets` da task definition (usa a execution role, que já tem acesso).

## Fora de escopo

- Hardening do `PrismaService` (ler `env.DATABASE_URL` validado em vez de `process.env` cru).
- Falha pré-existente de isolamento em `test_config.py` (depende do `.env` local).
- Alteração de IAM/task-definition (sem permissão na conta AWS; `/infra/CDK` desconsiderado).

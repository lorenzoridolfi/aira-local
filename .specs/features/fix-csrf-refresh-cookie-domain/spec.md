# Fix CSRF "token ausente" no /auth/refresh (COOKIE_DOMAIN + REFRESH_COOKIE_PATH no secret) Specification

## Problem Statement

Em produção, `POST https://aira-plataform-gateway.mjvmobile.com.br/api/auth/refresh` retorna **403** com `{"code":"CSRF_INVALID","message":"CSRF token ausente"}` (idem `/auth/logout`). Isso quebra o refresh de sessão (refresh-on-boot e troca de cliente `mjv-*`), travando/deslogando usuários.

### Runtime real (ECS Fargate, confirmado via AWS CLI 2026-06-17)

> O deploy vivo **não é EKS**. Os manifests `infra/k8s/*` e o CDK EKS do repo **não** descrevem o ambiente no ar.

- Conta `546494700342` (AIRA-DEV), região `us-east-1`, cluster ECS **`Aira-Cluster`**.
- Serviços: **`AIRA-AUTH-SERVICE`**, `AIRA-GATEWAY-SERVICE` (Fargate).
- Task-def do api-auth (`AiraPlatformDevStackTaskDefPRDAiraAuthBE43F763:14`): o container recebe apenas `AWS_DEFAULT_REGION`, `AWS_SECRET_NAME` (= `dev/aira/app`) e `SMTP_PORT` como env plain, e `GOOGLE_CLIENT_ID`/`SES_SMTP_*` via `secrets`. **Todo o resto do env de runtime é carregado pelo próprio app a partir do secret `dev/aira/app`** (secret-loader `apps/api-auth/src/config/secret-loader.ts:82-85`, que faz `process.env[key]=value` por chave). **A fonte de verdade da config é o Secrets Manager `dev/aira/app`, não o repo.**

| Componente | Host | Servidor |
| --- | --- | --- |
| Frontend (SPA) | `aira-plataform.mjvmobile.com.br` | Apache 2.4 (estático) |
| API / Gateway | `aira-plataform-gateway.mjvmobile.com.br` | gateway (ECS Fargate / ALB) |

Front e gateway são **subdomínios do mesmo `mjvmobile.com.br` → same-site**.

### Causa raiz (confirmada na fonte de verdade)

O `/auth/refresh` usa **double-submit cookie** (`apps/api-auth/src/presentation/auth/guards/csrf.guard.ts:17-26`): exige **simultaneamente** o cookie `aira_csrf` **e** o header `x-csrf-token`. O front monta o header **lendo o cookie via JS** (`apps/web/src/lib/api.ts:46`, `AuthProvider.tsx:165`). Faltando cookie **ou** header → `403 "CSRF token ausente"`.

Valores lidos do secret `dev/aira/app`:

| Chave | Valor vivo | Efeito |
| --- | --- | --- |
| `COOKIE_DOMAIN` | **ausente** → default `''` | `aira_csrf` é setado **host-only** no domínio do gateway. Como front e gateway são hosts distintos, o JS do SPA **não consegue ler** `aira_csrf` via `document.cookie` → header `x-csrf-token` não é enviado → **403 "CSRF token ausente"**. ⬅️ causa direta |
| `REFRESH_COOKIE_PATH` | **ausente** → default `/auth` | O browser chama `/api/auth/refresh`, mas `aira_rt` (HttpOnly) tem `Path=/auth` → **não é enviado** nessa rota. Latente: surge como erro de refresh assim que o CSRF for corrigido (o `CsrfGuard` roda antes). ⬅️ precisa entrar junto |
| `COOKIE_SECURE` | **ausente** → default `false` | Cookies setados sem `Secure`. Funciona sob HTTPS, mas é higiene de prod definir `true`. |
| `GATEWAY_BASE_PATH` | `/api` | ✔️ confirma que o caminho do browser é `/api/...` |
| `CORS_ORIGIN` | `*` | Gateway reflete a origin com `credentials:true` (`origin: '*' ? true : …`) → CORS **não** bloqueia. |
| `FRONTEND_URL` | `https://aira-plataform-gateway.mjvmobile.com.br/api` | Suspeito/provavelmente errado (deveria ser a origin do SPA), mas **não** é o que quebra o CSRF — ver Out of Scope / nota. |

Como `SameSite=lax` é hardcoded (`auth.controller.ts:237`) e o tráfego é same-site, o cookie **é enviado** ao gateway — o problema é exclusivamente a **legibilidade pelo JS** (COOKIE_DOMAIN) e, em seguida, o **path** do `aira_rt`.

### Decisão (usuário, 2026-06-17)

Corrigir via **`COOKIE_DOMAIN=mjvmobile.com.br`** (escopo same-site, sem nova infra; descartado o proxy `/api/*` same-origin). Sem alteração de código — `cookieOptions` já aplica `env.COOKIE_DOMAIN` quando presente (`auth.controller.ts:241-243`). Aplicação no **secret `dev/aira/app`** + novo deployment do `AIRA-AUTH-SERVICE`.

## Goals

- [ ] `aira_csrf` (e `aira_rt`) passam a ser setados com `Domain=mjvmobile.com.br` → legíveis/enviáveis em `*.mjvmobile.com.br`.
- [ ] `aira_rt` passa a ser enviado em `/api/auth/refresh` (`REFRESH_COOKIE_PATH=/api/auth`).
- [ ] `POST /api/auth/refresh` e `/auth/logout` voltam a `200` a partir do SPA.

## Out of Scope

| Item | Razão |
| --- | --- |
| Proxy `/api/*` same-origin (CloudFront/Apache) | Descartado pela decisão; exigiria nova infra |
| CSRF via token em corpo/header (não-cookie) | Desnecessário no cenário same-site |
| Código de aplicação (controller/guard/front) | Fix é 100% config |
| Manifests `infra/k8s` / CDK EKS | Não descrevem o ambiente ECS vivo — editar não afeta prod |
| Corrigir `FRONTEND_URL` | Provavelmente errado, mas fora do sintoma do CSRF; tratar à parte após confirmar uso (CORS interno do api-auth / redirect OAuth). Anotado como follow-up. |

---

## Requirements

### CSRF-01: COOKIE_DOMAIN no domínio-pai ⭐ MVP

**WHEN** o api-auth seta os cookies de auth **THEN** **SHALL** usar `Domain=mjvmobile.com.br` (chave `COOKIE_DOMAIN` no secret `dev/aira/app`), tornando `aira_csrf` legível pelo JS do SPA em `aira-plataform.mjvmobile.com.br`.

**Verificação**: após login real, `aira_csrf` no DevTools mostra `Domain=.mjvmobile.com.br`; chamada seguinte a `/api/auth/refresh` inclui o header `x-csrf-token` e responde `200`.

### CSRF-02: REFRESH_COOKIE_PATH casa com o caminho do browser ⭐ MVP

**WHEN** o browser chama `/api/auth/refresh` **THEN** `REFRESH_COOKIE_PATH` **SHALL** ser `/api/auth` para que `aira_rt` (HttpOnly) seja enviado. (Confirmado ausente no secret → hoje default `/auth`.) Ref.: `[[project_refresh_cookie_path_basepath]]`.

### CSRF-03: COOKIE_SECURE em produção

**WHEN** cookies são setados sob HTTPS **THEN** `COOKIE_SECURE` **SHALL** ser `true`. `SameSite` permanece `lax` (tráfego same-site) — não trocar para `None`.

---

## Considerações / Riscos

- **Escopo do cookie ampliado**: `Domain=mjvmobile.com.br` faz `aira_rt`/`aira_csrf` irem a **todos** os `*.mjvmobile.com.br`. Inerente (front e gateway só compartilham o apex). `aira_rt` é HttpOnly + validado server-side; `aira_csrf` é nonce. Risco baixo, registrado.
- **Leading dot**: `mjvmobile.com.br` ≡ `.mjvmobile.com.br` (RFC 6265). Usaremos `mjvmobile.com.br`.
- **Recarga do valor**: o secret-loader lê em **boot** → exige **novo deployment** do `AIRA-AUTH-SERVICE` (`--force-new-deployment`) para os pods relerem o secret.
- **Mutação de secret de produção**: ação sensível e outward-facing → aplicar só após aprovação explícita; snapshot dos valores atuais antes.
- **Sem IaC do ECS no repo**: a stack ECS viva não vem de `/infra/CDK`; a config é mantida direto no Secrets Manager. Não há manifesto no repo para sincronizar (`[[project_ecs_taskrole_secret_gap]]`).

## Plano de execução (proposto — aguardando aprovação)

Pré-requisito: `AWS_PROFILE=aws_aira_plataform`, `AWS_REGION=us-east-1` (SSO ativo, validado).

1. **Snapshot**: salvar o `SecretString` atual de `dev/aira/app` em arquivo local (rollback).
2. **Atualizar o secret** `dev/aira/app`: adicionar/definir `COOKIE_DOMAIN=mjvmobile.com.br`, `REFRESH_COOKIE_PATH=/api/auth`, `COOKIE_SECURE=true` (merge no JSON existente, preservando todas as outras chaves) via `aws secretsmanager put-secret-value`.
3. **Redeploy**: `aws ecs update-service --cluster Aira-Cluster --service AIRA-AUTH-SERVICE --force-new-deployment` e aguardar estabilizar.
4. **Verificar (CSRF-01/02)**: login real pelo SPA → DevTools: `aira_csrf` com `Domain=.mjvmobile.com.br`; `POST /api/auth/refresh` → `200` com `x-csrf-token` no request e `aira_rt` enviado; `/auth/logout` → `200`; boot do SPA sem 403.
5. **Follow-up (separado)**: avaliar `FRONTEND_URL` (deveria ser a origin do SPA) e `CORS_ORIGIN=*`.

## Knowledge Verification

- Código: `csrf.guard.ts`, `auth.controller.ts`, `env.ts`, `secret-loader.ts`, `apps/web/src/lib/api.ts`, `AuthProvider.tsx` — lidos e citados.
- Runtime: ECS (`Aira-Cluster`/`AIRA-AUTH-SERVICE`), task-def e secret `dev/aira/app` inspecionados via AWS CLI; DNS/HTTP confirmaram hosts do front/gateway e ausência de proxy `/api` same-origin (2026-06-17).
- Memórias: `[[project_refresh_cookie_path_basepath]]`, `[[project_gateway_base_path_api]]`, `[[project_api_auth_own_cors]]`, `[[project_ecs_taskrole_secret_gap]]`, `[[reference_aws_aira_dev_account]]`, `[[project_localstack_secret_seed]]`.

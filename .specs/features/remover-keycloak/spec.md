# Spec — Remover Keycloak (remoção limpa, reimplementação posterior)

**Status:** Aguardando aprovação (pré-Execute)
**Tipo:** Large / removal-only
**Criada:** 2026-06-13

## Objetivo

Remover **completamente** a implementação do Keycloak do projeto — código de aplicação
(api-auth), infraestrutura (CDK, Docker, K8s, ECR, CI) e scripts de bootstrap/provisionamento —
sem deixar código morto, dependências órfãs, variáveis de ambiente obsoletas ou middlewares
legados. **Esta entrega é apenas a remoção.** A reimplementação da autenticação (Google
id_token → token exchange) virá numa spec separada.

## Decisões do usuário (travadas)

| # | Decisão |
|---|---------|
| D1 | **Remover agora, reimplementar depois** — esta spec é só a remoção limpa. |
| D2 | **Endpoints da api-auth viram stub `501 Not Implemented`** — paths/controllers preservados, miolo Keycloak removido. |
| D3 | **Remover toda a infra Keycloak** — CDK + docker-compose + `docker/keycloak/` + `infra/k8s/keycloak.yaml` + ECR `aira/keycloak` + `build:keycloak` no GitLab CI. |
| D4 | **Fora do escopo (não tocar):** api-gateway, api-app, api-personas, front-end. |

## Escopo IN

- **api-auth**: remover todo código Keycloak (clients, ports, modules, use-cases acoplados);
  rotas HTTP preservadas como stub 501.
- **CDK** (`infra/cdk`): remover secret do client Keycloak, repo ECR `aira/keycloak`, parâmetro
  `keycloakJwksUrl` e injeções/grants associados.
- **Docker**: remover serviço `keycloak` do `docker-compose.yml` e o diretório `docker/keycloak/`.
- **K8s** (`infra/k8s`): remover `keycloak.yaml`; remover env `KEYCLOAK_*` dos manifests/patches da
  **api-auth** e dos ConfigMaps locais. **Preservar** o que o gateway consome.
- **CI** (`.gitlab-ci.yml`): remover job `build:keycloak` e `keycloak` do loop de deploy.
- **Scripts** (`scripts/dev`, `scripts/dev/remediation`): remover scripts 100% Keycloak; em scripts
  mistos, remover só os blocos Keycloak, preservando todo o resto.
- **Env**: remover `KEYCLOAK_*` exclusivos da api-auth/container de `.env`, `.env.example` e payloads
  de secret; **preservar** as vars consumidas pelo gateway.

## Escopo OUT (e por quê)

- **api-gateway** — fora do escopo (D4). Continua validando JWT via JWKS Keycloak; mantém suas
  env `KEYCLOAK_*`.
- **api-app** / **api-personas** / **web** — estrutura expressamente proibida de alterar (D4).
- **RDS/Postgres compartilhado, secret `aira-db`, ConfigMaps compartilhados** — preservados;
  só o schema/recursos exclusivos do Keycloak saem.
- **Purga do schema `keycloak` no RDS** e **delete do secret AWS `aira/*/keycloak/client-secret`** —
  fora do escopo de código; listados como follow-up operacional (não automatizados aqui).

## Consequências conhecidas (documentadas, esperadas)

1. **Login inoperante até a reimplementação.** Os endpoints `/auth/*` retornam 501; o gateway
   (intocado) ainda espera JWT Keycloak via JWKS, que deixará de existir.
2. **api-app → api-auth quebra funcionalmente.** `auth-roles.client.ts` / `auth-provision.client.ts`
   da api-app chamam `/internal/roles/*`, que passam a responder 501. api-app fica intocada (D4).
3. **`AppProvisionClient` (api-auth→api-app) fica preservado mas sem chamador** até a reimplementação
   (instrução: "não remover nada relacionado à API-APP").

## Decisão em aberto (confirmar na aprovação)

**OD1 — Destino da infra não-Keycloak da api-auth que fica órfã com o stub 501:**
`GoogleAuthClient` (verificação do id_token Google), `RedisTokenClient` (password-reset) e
`SES mailer`. Não são Keycloak, mas perdem o chamador quando os use-cases saem.

- **Recomendação (A):** **preservar** esses clients (Google, Redis, mailer) + `AppProvisionClient`
  como scaffolding para a reimplementação, removendo apenas a fiação/uso Keycloak. Mantém deps
  (`ioredis`, `nodemailer`, `@aws-sdk/client-ses`). Risco: ficam temporariamente sem consumidor.
- Alternativa (B): remover também esses clients e suas deps órfãs (remoção mais agressiva de "código
  morto"), reconstruindo tudo na reimplementação.

> Marcar A ou B na aprovação. O `tasks.md` assume **(A)** por padrão.

## Requisitos

| ID | Requisito | Verificação |
|----|-----------|-------------|
| RK-01 | Remover todo código Keycloak da api-auth: `infrastructure/keycloak/*`, `domain/ports/keycloak-*.port.ts`, e use-cases acoplados ao Keycloak. | `grep -ri keycloak apps/api-auth/src` → 0 ocorrências (exceto comentários de stub, se houver). |
| RK-02 | Rotas HTTP da api-auth preservadas, retornando 501 sem dependência de Keycloak. | App sobe; cada rota `/auth/*` e `/internal/roles/*` responde 501. |
| RK-03 | `AppProvisionClient` e qualquer integração api-auth→api-app preservados. (OD1=A: Google/Redis/mailer também.) | Arquivos presentes; build verde. |
| RK-04 | Env `KEYCLOAK_*` exclusivas da api-auth/container removidas; vars consumidas pelo gateway preservadas. | `apps/api-auth/src/config/env.ts` sem `KEYCLOAK_*`; gateway env intacto. |
| RK-05 | CDK sem Keycloak: secret client, ECR `aira/keycloak`, `keycloakJwksUrl` param/injeção/grant. | `grep -ri keycloak infra/cdk` → 0; `cdk synth` ok. |
| RK-06 | `docker-compose.yml` sem serviço `keycloak`; diretório `docker/keycloak/` removido. | `docker compose config` válido; postgres preservado. |
| RK-07 | `infra/k8s/keycloak.yaml` removido; `KEYCLOAK_*` da api-auth removidas dos manifests/patches/configs locais; gateway preservado. | `grep -ri keycloak infra/k8s` só restante é o que o gateway consome (documentado). |
| RK-08 | `.gitlab-ci.yml` sem `build:keycloak` e sem `keycloak` no loop de deploy. | `grep -i keycloak .gitlab-ci.yml` → 0. |
| RK-09 | Scripts 100% Keycloak removidos; scripts mistos sem blocos Keycloak, resto preservado. | `configure-keycloak.mjs`, `audit-keycloak.mjs`, `seed-customer-user.mjs`, `remediation/apply-kc-aws-gaps.mjs` ausentes; `bootstrap-local.mjs`/`eks-local.mjs`/`provision-aws.mjs` sem chamadas Keycloak e com o resto intacto. |
| RK-10 | Sem código morto / deps órfãs; build + lint + testes da api-auth verdes. | `pnpm --filter api-auth build && lint && test` verdes. |

## Inventário de remoção (referência — do mapeamento)

### api-auth (RK-01/02/03/04)
- **Remover:** `infrastructure/keycloak/{keycloak-auth.client,keycloak-admin.client,keycloak.module}.ts`,
  `domain/ports/{keycloak-auth,keycloak-admin}.port.ts`,
  `application/use-cases/{email-password-login,google-sso-callback,google-verify,refresh-token,logout,forgot-password,reset-password}.use-case.ts` (os que dependem de Keycloak),
  `application/utils/jwt.ts` (decode de JWT Keycloak), injection tokens Keycloak em `config/constants.ts`,
  vars `KEYCLOAK_*` em `config/env.ts` e `secret-loader`.
- **Stub 501:** `presentation/auth/auth.controller.ts`, `presentation/internal/internal-roles.controller.ts`
  (manter paths; remover injeção de use-cases; retornar 501).
- **Preservar:** `infrastructure/app/*` (AppProvisionClient → api-app). OD1=A: `infrastructure/google/*`,
  `infrastructure/redis/*`, `infrastructure/mailer/*`.

### CDK (RK-05)
- `infra/cdk/lib/secrets-construct.ts` → remover `keycloakClientSecret`.
- `infra/cdk/lib/ecr-construct.ts` → remover repo `keycloak`.
- `infra/cdk/lib/aira-platform-stack.ts` → remover param `keycloakJwksUrl`, injeção e grant.
- `infra/cdk/lib/websocket-api-construct.ts` → remover prop `keycloakJwksUrl` + env `KEYCLOAK_JWKS_URL` (Lambda authorizer permanece).

### Docker (RK-06)
- `docker-compose.yml` → remover serviço `keycloak` (preservar `postgres`).
- `docker/keycloak/` → remover diretório (`Dockerfile`, `realm-aira.json`).

### K8s (RK-07)
- Remover `infra/k8s/keycloak.yaml`.
- `infra/k8s/api-auth.yaml` → remover `KEYCLOAK_*`.
- `infra/k8s/local/local-config.yaml`, `local/patch-deployments.yaml` → remover `KEYCLOAK_*` da api-auth.
- **Preservar** `infra/k8s/api-gateway.yaml` (`KEYCLOAK_BASE_URL` do gateway) — documentar.
- `15-network-policy.yaml` → remover menção "Keycloak" do comentário.

### CI (RK-08)
- `.gitlab-ci.yml` → remover `build:keycloak` e `keycloak` do loop de deploy.

### Scripts (RK-09)
- Remover: `scripts/dev/configure-keycloak.mjs`, `scripts/dev/audit-keycloak.mjs`,
  `scripts/dev/seed-customer-user.mjs`, `scripts/dev/remediation/apply-kc-aws-gaps.mjs`.
- Editar (remover só Keycloak): `scripts/dev/bootstrap-local.mjs` (chamada a configure-keycloak),
  e verificar `eks-local.mjs` / `provision-aws.mjs`.

### Env (RK-04/07)
- Remover `KEYCLOAK_*` exclusivas da api-auth/container de `.env`, `.env.example`,
  `.specs/quick/001-secret-dev-aira-app/payload.json`. **Preservar** as do gateway
  (`KEYCLOAK_BASE_URL`, `KEYCLOAK_PUBLIC_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_AZP_ALLOWLIST`,
  `KEYCLOAK_CLIENT_ID`).

## Follow-up operacional (fora desta entrega)
- Purgar schema `keycloak` no RDS após validação.
- Deletar secret AWS `aira/*/keycloak/client-secret` e secret k8s `aira-kc`.
- Reimplementação da auth (spec separada).

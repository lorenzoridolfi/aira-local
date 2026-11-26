# SUMMARY — Remover Keycloak (execução)

**Branch:** `chore/remover-keycloak` · **Status:** concluído (pré-MR) · **Data:** 2026-06-13

## Decisões aplicadas
- **D1** Remover agora, reimplementar depois (só remoção).
- **D2** Rotas da api-auth → stub `501 Not Implemented` (contrato preservado).
- **D3** Toda a infra Keycloak removida.
- **OD1 = A** Preservados `GoogleAuthClient`, `RedisTokenClient`, `SES mailer` e `AppProvisionClient` como scaffolding.
- **WS authorizer** → fiação Keycloak removida (vira deny-all stub), por decisão do usuário.

## O que foi feito (commits)
1. `refactor(api-auth)` — removido `infrastructure/keycloak/*`, ports `keycloak-*`, 7 use-cases acoplados e `utils/jwt`; rotas `/auth/*` e `/internal/roles/*` como stub 501 (InternalTokenGuard preservado); env `KEYCLOAK_*` e injection tokens removidos; specs de stub cobrindo 501.
2. `chore(infra)` — CDK (secret do client, ECR `aira/keycloak`, `keycloakJwksUrl` param/injeção/grant, grant órfão no `eks-stack`); `websocket-authorizer` → deny-all stub (sem `jose`/`@aws-sdk/client-dynamodb`); Docker (serviço `keycloak` + `docker/keycloak/`, db `keycloak` no postgres-init); K8s (`keycloak.yaml`, `KEYCLOAK_*` da api-auth, configs locais); CI (`build:keycloak` + deploy loop); scripts (configure/audit/seed/apply-kc-aws-gaps removidos; bootstrap-local/eks-local/provision-aws limpos); env (mantidas só as 5 vars do gateway).

## Gates
- api-auth: typecheck ✅ · test **10/10** ✅ · build ✅
- CDK: build (tsc) ✅ · test 13✅/2 falhas **pré-existentes** (SQS 4≠6, Lambda 2≠10) não relacionadas a Keycloak (confirmado em árvore limpa)
- docker compose config ✅ · sweeps de `keycloak` no escopo zerados (sobram só refs intencionais: gateway, `keycloakId` do contrato api-app, comentários de stub)
- **lint**: `eslint .` quebrado em todo o repo (ESLint 9 sem flat config) — **pré-existente**, fora do escopo

## Preservado (fora do escopo / por instrução)
- **api-gateway** — continua validando JWT via JWKS Keycloak; mantém suas env `KEYCLOAK_*` (BASE_URL, PUBLIC_URL, REALM, AZP_ALLOWLIST, CLIENT_ID).
- **api-app**, **api-personas**, **web** — intocados.
- **Postgres/RDS compartilhado**, secret `aira-kc` (ainda usado por SES/Google), ConfigMaps compartilhados.
- `AppProvisionClient` e infra não-Keycloak da api-auth (Google/Redis/mailer).

## Consequências conhecidas (esperadas)
- **Login inoperante** até a reimplementação: `/auth/*` → 501; gateway e WS authorizer rejeitam todos os tokens.
- **api-app → api-auth** `/internal/roles/*` → 501 (api-app intocada).
- `AppProvisionClient` sem chamador até a reimplementação.

## Follow-up operacional (fora desta entrega)
- Regenerar `infra/cdk/cdk.out/` via `cdk synth` (templates gerados ainda citam keycloak).
- Purgar schema `keycloak` no RDS; deletar secret AWS `aira/*/keycloak/client-secret` e secret k8s `aira-kc` (se não mais usado por SES/Google).
- Reimplementação da auth (Google id_token → token exchange) em spec separada.
- (Opcional, pré-existente) corrigir flat config do ESLint 9 e os 2 testes CDK pré-existentes.

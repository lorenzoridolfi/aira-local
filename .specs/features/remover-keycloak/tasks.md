# Tasks — Remover Keycloak

**Assume OD1 = (A)**: preservar `GoogleAuthClient`, `RedisTokenClient`, `SES mailer` e `AppProvisionClient`.
Se o usuário escolher (B), as tasks T1/T2 ampliam a remoção.

Legenda: `[P]` = paralelizável (sem dependência entre si).

---

## Fase 1 — api-auth (código)

### T1 — Remover clients/ports/modules Keycloak da api-auth
- **What:** Apagar `infrastructure/keycloak/{keycloak-auth.client,keycloak-admin.client,keycloak.module}.ts` e `domain/ports/{keycloak-auth,keycloak-admin}.port.ts`. Remover injection tokens Keycloak de `config/constants.ts`. Remover `application/utils/jwt.ts` (decode de JWT Keycloak) se não usado por código preservado.
- **Where:** `apps/api-auth/src/infrastructure/keycloak/`, `apps/api-auth/src/domain/ports/`, `apps/api-auth/src/config/constants.ts`, `apps/api-auth/src/application/utils/jwt.ts`
- **Depends on:** —
- **Reuses:** —
- **Done when:** arquivos removidos; nenhum import remanescente aponta para eles.
- **Gate:** `grep -ri keycloak apps/api-auth/src/infrastructure apps/api-auth/src/domain` → 0.

### T2 — Remover use-cases acoplados ao Keycloak
- **What:** Apagar os use-cases que dependem dos clients Keycloak: `email-password-login`, `google-sso-callback`, `google-verify`, `refresh-token`, `logout`, `forgot-password`, `reset-password`. Remover seus registros nos módulos de presentation.
- **Where:** `apps/api-auth/src/application/use-cases/`, `apps/api-auth/src/presentation/auth/auth.module.ts`, `apps/api-auth/src/presentation/internal/internal.module.ts`
- **Depends on:** T1
- **Done when:** use-cases removidos; módulos não referenciam mais providers Keycloak.
- **Gate:** build não acusa símbolo ausente.

### T3 — Stub 501 nos controllers HTTP (preservar contrato de rotas)
- **What:** Manter os paths de `AuthController` (`/auth/login`, `/auth/google`, `/auth/callback`, `/auth/google/verify`, `/auth/refresh`, `/auth/logout`, `/auth/forgot-password`, `/auth/reset-password`) e `InternalRolesController` (`/internal/roles/swap`, `/internal/roles/users/provision-admin`), removendo injeção de use-cases e retornando `501 Not Implemented` (`HttpStatus.NOT_IMPLEMENTED`), com mensagem PT-BR sentence case (ex: "Autenticação em reimplementação").
- **Where:** `apps/api-auth/src/presentation/auth/auth.controller.ts`, `apps/api-auth/src/presentation/internal/internal-roles.controller.ts`
- **Depends on:** T2
- **Done when:** app sobe; cada rota responde 501; sem import de Keycloak.
- **Tests:** spec (vitest) verificando 501 em cada rota preservada.
- **Gate:** `pnpm --filter api-auth test` verde.

### T4 — Remover env `KEYCLOAK_*` da api-auth (preservar gateway)
- **What:** Remover `KEYCLOAK_BASE_URL/PUBLIC_URL/REALM/CLIENT_ID/CLIENT_SECRET` etc. do schema Zod `config/env.ts` e referências em `secret-loader.ts`. **Não** tocar nas vars do gateway.
- **Where:** `apps/api-auth/src/config/env.ts`, `apps/api-auth/src/config/secret-loader.ts`
- **Depends on:** T1
- **Done when:** schema sem `KEYCLOAK_*`; app valida env e sobe.
- **Gate:** `grep -i keycloak apps/api-auth/src/config` → 0.

### T5 — Limpeza de deps órfãs da api-auth
- **What:** Conferir `apps/api-auth/package.json`. (Keycloak usa `fetch` nativo — sem dep dedicada a remover.) Com OD1=A, manter `ioredis`/`nodemailer`/`@aws-sdk/client-ses`. Remover só o que ficou 100% órfão.
- **Where:** `apps/api-auth/package.json`
- **Depends on:** T1–T4
- **Done when:** sem deps órfãs; `pnpm install` limpo.
- **Gate:** `pnpm --filter api-auth build && pnpm --filter api-auth lint` verdes.

---

## Fase 2 — Infraestrutura

### T6 [P] — CDK sem Keycloak
- **What:** Remover `keycloakClientSecret` (`secrets-construct.ts`); repo `keycloak` (`ecr-construct.ts`); param `keycloakJwksUrl` + injeção + grant (`aira-platform-stack.ts`); prop `keycloakJwksUrl` + env `KEYCLOAK_JWKS_URL` (`websocket-api-construct.ts`, mantendo a Lambda authorizer).
- **Where:** `infra/cdk/lib/{secrets-construct,ecr-construct,aira-platform-stack,websocket-api-construct}.ts`
- **Done when:** `grep -ri keycloak infra/cdk` → 0; `cdk synth` ok.
- **Gate:** `pnpm --filter <cdk> build` + `cdk synth` sem erro.

### T7 [P] — Docker sem Keycloak
- **What:** Remover serviço `keycloak` do `docker-compose.yml` (preservar `postgres` e remover `depends_on: keycloak` órfãos em outros serviços, se houver). Remover diretório `docker/keycloak/`.
- **Where:** `docker-compose.yml`, `docker/keycloak/`
- **Done when:** `docker compose config` válido; sem referência a keycloak.
- **Gate:** `docker compose config -q`.

### T8 [P] — K8s sem Keycloak (preservar gateway)
- **What:** Remover `infra/k8s/keycloak.yaml`. Remover `KEYCLOAK_*` de `api-auth.yaml`, `local/local-config.yaml`, `local/patch-deployments.yaml`. **Preservar** `api-gateway.yaml`. Limpar menção "Keycloak" do comentário em `15-network-policy.yaml`.
- **Where:** `infra/k8s/`
- **Done when:** `keycloak.yaml` ausente; api-auth manifests sem `KEYCLOAK_*`; gateway intacto.
- **Gate:** `grep -rni keycloak infra/k8s` retorna só linhas do gateway (documentadas).

### T9 [P] — GitLab CI sem Keycloak
- **What:** Remover job `build:keycloak` e `keycloak` do loop de deploy.
- **Where:** `.gitlab-ci.yml`
- **Done when:** `grep -i keycloak .gitlab-ci.yml` → 0.
- **Gate:** YAML válido.

---

## Fase 3 — Scripts de bootstrap/provisionamento

### T10 [P] — Remover scripts 100% Keycloak
- **What:** Apagar `scripts/dev/configure-keycloak.mjs`, `scripts/dev/audit-keycloak.mjs`, `scripts/dev/seed-customer-user.mjs`, `scripts/dev/remediation/apply-kc-aws-gaps.mjs`.
- **Where:** `scripts/dev/`, `scripts/dev/remediation/`
- **Done when:** arquivos removidos; nenhum outro script os importa/chama (verificar).
- **Gate:** `grep -rl "configure-keycloak\|audit-keycloak\|apply-kc-aws-gaps\|seed-customer-user" scripts` → 0.

### T11 — Remover blocos Keycloak de scripts mistos (preservar o resto)
- **What:** Em `bootstrap-local.mjs`: remover a chamada a `configure-keycloak` e logs relacionados, **sem** tocar no resto (AWS profile, vault decrypt, ministack, validação de endpoints). Verificar e, se houver, limpar Keycloak de `eks-local.mjs` e `provision-aws.mjs`.
- **Where:** `scripts/dev/bootstrap-local.mjs`, `scripts/dev/eks-local.mjs`, `scripts/dev/provision-aws.mjs`
- **Depends on:** T10
- **Done when:** scripts rodam sem o passo Keycloak; restante intacto (instrução 6).
- **Gate:** `grep -i keycloak scripts/dev/bootstrap-local.mjs scripts/dev/eks-local.mjs scripts/dev/provision-aws.mjs` → 0.

---

## Fase 4 — Env / config

### T12 [P] — Limpar env files (preservar vars do gateway)
- **What:** Remover `KEYCLOAK_*` exclusivas da api-auth/container de `.env`, `.env.example`, `.specs/quick/001-secret-dev-aira-app/payload.json`. **Preservar** `KEYCLOAK_BASE_URL/PUBLIC_URL/REALM/AZP_ALLOWLIST/CLIENT_ID` (gateway). Resolver o `KEYCLOAK_CLIENT_ID` duplicado.
- **Where:** `.env`, `.env.example`, `.specs/quick/001-secret-dev-aira-app/payload.json`
- **Done when:** só restam as vars do gateway, sem duplicatas.
- **Gate:** revisão manual; gateway ainda lê suas vars.

---

## Fase 5 — Verificação final

### T13 — Gate global
- **What:** Build + lint + test da api-auth; `cdk synth`; `docker compose config`; sweep final de `grep -ri keycloak` nas áreas em escopo (api-auth, infra/cdk, docker, infra/k8s exceto gateway, scripts, .gitlab-ci).
- **Depends on:** T1–T12
- **Done when:** todos os gates verdes; consequências conhecidas documentadas no SUMMARY.
- **Gate:** `pnpm --filter api-auth build && lint && test` + sweeps zerados (exceto gateway documentado).

---

## Mapa de dependências

```
T1 → T2 → T3
T1 → T4
T1..T4 → T5
T6 [P]  T7 [P]  T8 [P]  T9 [P]   (infra, independentes entre si e da Fase 1)
T10 [P] → T11
T12 [P]
(T1..T12) → T13
```

## Notas de risco
- **api-app/gateway quebram funcionalmente** (501 / JWKS órfã) — esperado (D1/D4), documentar no SUMMARY.
- **Não** remover `postgres`, `aira-db`, ConfigMaps compartilhados, nem vars do gateway.
- Purga do schema `keycloak` no RDS e delete de secrets AWS/k8s = follow-up operacional, fora daqui.

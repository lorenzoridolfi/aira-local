# Provisionamento de usuário MJV via Google SSO com feature flags desligadas

## Problem Statement

No login Google SSO de um usuário MJV, o `id_token` chega ao `POST /auth/google` (api-auth), que já busca o usuário na api-app (`GET /internal/users/by-email`) e, se não existir (404), provisiona via `POST /internal/users/provision`. Hoje o usuário é criado com `featureFlags = null`, e como `feature-flags.ts` mantém `DEFAULT_ON = ['workspaces']`, a flag `workspaces` resolve como **`true`** por padrão. O requisito é que um usuário MJV recém-criado nasça com **todas as feature flags desligadas**.

## Goals

- [ ] Ao provisionar um **novo** usuário com e-mail `@mjv.com.br`, persistir `featureFlags` de forma que **todas** as flags efetivas resolvam `false` (incluindo `workspaces`).
- [ ] Não alterar o comportamento de usuários já existentes nem de e-mails de outros domínios.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Backfill de usuários MJV já existentes | Decisão do usuário: "não tocar" — regra vale só na criação |
| Aplicar a regra a domínios não-MJV | Decisão do usuário: gating só em `@mjv.com.br`; outros domínios mantêm comportamento atual (`featureFlags = null`) |
| Catálogo explícito de todas as flags (Personas, Pesquisa Quali, …) | Decisão do usuário: persistir só `workspaces:false`; as demais já resolvem `false` por ausência |
| Alterar `appRole` / lógica de tenant / roles | Pedido é exclusivamente sobre feature flags |
| Mudar a verificação do id_token ou o contrato de wire api-auth↔api-app | A criação já ocorre; só muda o que é gravado no momento do create na api-app |
| Flags por assignment (`MjvCustomerAssignment.featureFlags`) | Baseline do pedido é o nível do usuário (mjv-* sem tenantId → usa `user.featureFlags`) |

---

## User Stories

### P1: Novo usuário MJV nasce com tudo desligado ⭐ MVP

**User Story**: Como plataforma, quando um usuário MJV faz login pela primeira vez via Google SSO, quero criá-lo com todas as feature flags desligadas, para que ele não tenha acesso a nenhuma ferramenta até habilitação explícita por um admin.

**Why P1**: É o objetivo central do pedido.

**Acceptance Criteria**:

1. WHEN o `POST /internal/users/provision` recebe um usuário **inexistente** (por `keycloakId`) com e-mail terminando em `@mjv.com.br` THEN o sistema SHALL criar o registro com `featureFlags = [{ name: 'workspaces', enable: false }]`.
2. WHEN esse usuário é posteriormente lido por `GET /internal/users/by-email` **sem `tenantId`** THEN `toEffectiveFeatureFlags` SHALL retornar `workspaces: false` (e nenhuma outra flag `true`).
3. WHEN o e-mail provisionado **não** termina em `@mjv.com.br` THEN o sistema SHALL manter o comportamento atual (`featureFlags = null`).
4. WHEN o usuário **já existe** (match por `keycloakId`) THEN o sistema SHALL apenas atualizar `lastAccessAt` e NÃO SHALL alterar `featureFlags`.

**Independent Test**: chamar `provision` com `keycloakId` novo + e-mail `@mjv.com.br`, depois `by-email` sem tenant → conferir `featureFlags.workspaces === false`. Repetir com `@gmail.com` → `featureFlags` ausente/`{ workspaces: true }`. Repetir `provision` com o mesmo `keycloakId` → flags inalteradas.

---

## Edge Cases

- WHEN o e-mail tem domínio com case misto (ex. `User@MJV.com.br`) THEN a verificação de domínio SHALL ser case-insensitive.
- WHEN no futuro `DEFAULT_ON` ganhar novas flags THEN a baseline gravada SHALL desligar **todas** as default-on (derivar de `DEFAULT_ON`, não hardcode de `'workspaces'`) — mantém o invariante "tudo false".
- WHEN o e-mail é de subdomínio (ex. `x@sub.mjv.com.br`) THEN NÃO SHALL ser tratado como MJV (match exato de `mjv.com.br`), salvo decisão futura.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| MJVFF-01 | P1 | Tasks | Pending |
| MJVFF-02 | P1 | Tasks | Pending |
| MJVFF-03 | P1 | Tasks | Pending |
| MJVFF-04 | P1 | Tasks | Pending |

**Coverage:** 4 total, 0 mapeadas a tasks, 4 não mapeadas ⚠️ (até a aprovação)

---

## Abordagem técnica (design inline)

Sem decisões arquiteturais novas — o ponto de criação já existe. Mudança contida na api-app:

1. **Helper de domínio MJV** — `apps/api-app/src/domain/shared/mjv-domain.ts` (novo): `MJV_EMAIL_DOMAIN = 'mjv.com.br'` + `isMjvEmail(email): boolean` (case-insensitive, match exato do domínio após `@`).
2. **Baseline de flags desligadas** — em `apps/api-app/src/domain/shared/feature-flags.ts`, exportar `defaultOffFeatureFlags(): FeatureFlag[]` que deriva de `DEFAULT_ON` → `[{ name: 'workspaces', enable: false }]`. Evita magic string e mantém o invariante se `DEFAULT_ON` crescer.
3. **Gravação na criação** — em `apps/api-app/src/infrastructure/prisma/user.repository.ts`, no branch `create` de `upsert()` (linha ~78), definir `featureFlags: isMjvEmail(params.email) ? defaultOffFeatureFlags() : undefined`. Branch `existing` permanece intocado (só `lastAccessAt`). `createForTenant` fora de escopo (não é o caminho do Google SSO).
4. **Testes (vitest)** — spec do `user.repository` cobrindo MJVFF-01..04 e spec do helper `isMjvEmail` (mjv.com.br true; gmail.com false; case-insensitive; subdomínio false). Runner: `pnpm --filter api-app test`.

**Não muda:** api-auth, contrato de wire, DTO de provision (o `email` já vem no body).

---

## Success Criteria

- [ ] Novo usuário `@mjv.com.br` provisionado tem `workspaces: false` nas flags efetivas (sem tenant).
- [ ] Usuários de outros domínios e usuários já existentes ficam inalterados.
- [ ] `pnpm --filter api-app test` verde nos specs novos/alterados.

# Prova de origem gateway → api-app (Gateway Origin Trust)

## Contexto

O fluxo de autenticação gateway → api-app **já está implementado**:

1. O **api-gateway** valida o access token RS256 emitido pela api-auth (`plugins/auth.ts`): só `RS256`, `iss = AUTH_ISSUER`, `azp`/`aud` contra allowlist.
2. O **api-gateway** apaga headers de contexto forjados pelo cliente e re-deriva do token (`plugins/tenant-context.ts`): `x-tenant-id`, `x-app-roles`, `x-user-sub/email/name`.
3. O **api-app** NÃO valida JWT — confia nos headers via `GatewayContextGuard` (global `APP_GUARD`), e autoriza por role no `RolesGuard`.

**Lacuna de segurança:** o `GatewayContextGuard` confia em `x-tenant-id`/`x-app-roles` **sem nenhuma prova de que vieram do gateway**. Se o api-app for alcançável diretamente na rede (fora do gateway), qualquer requisição pode forjar esses headers e obter acesso total com qualquer role — inclusive `mjv-admin`. Não há segredo compartilhado nem assinatura ligando o gateway ao api-app (diferente das rotas internas, que já usam `x-internal-token`).

> Restrição do pedido: **não considerar `infra/CDK`**. A defesa de rede (security groups) está fora de escopo; a proteção precisa ser em camada de aplicação.

## Objetivo

Fazer o api-app **provar que a requisição passou pelo gateway** antes de confiar nos headers de contexto, rejeitando chamadas diretas/forjadas — espelhando a convenção de segredo compartilhado já existente (`x-internal-token` / `INTERNAL_UPLOAD_TOKEN`).

## Escopo

| ID | Requisito | Prioridade |
|----|-----------|-----------|
| GAT-01 | Gateway anexa `x-gateway-token` (= `GATEWAY_APP_TOKEN`) em **toda** requisição proxy para `/app`, e **somente** para `/app` (personas/auth fora de escopo) | Must |
| GAT-02 | Gateway sanitiza `x-gateway-token` recebido do cliente (apaga antes de qualquer derivação) — cliente não pode forjar | Must |
| GAT-03 | Novo env `GATEWAY_APP_TOKEN` no gateway (string, `min(16)`, default de dev), carregado via Secrets Manager em prod (mesma esteira do `INTERNAL_UPLOAD_TOKEN`) | Must |
| APP-01 | `GatewayContextGuard` (rotas não-`@Public`) exige `x-gateway-token === GATEWAY_APP_TOKEN`; ausente ou divergente → **401**, **antes** da checagem de `x-tenant-id` | Must |
| APP-02 | Novo env `GATEWAY_APP_TOKEN` no api-app (string, `min(16)`, **mesmo default de dev** do gateway) | Must |
| APP-03 | Rotas internas (`@Public` + `InternalAuthMiddleware`, p.ex. `users`, `documents`, `internal-migrate`) permanecem intactas — **não** exigem `x-gateway-token` | Must |
| SEC-01 | Resposta de rejeição não vaza detalhe sensível (mensagem genérica, sem ecoar o token) | Should |
| TST-01 | Teste unit no gateway: `x-gateway-token` é injetado no proxy `/app` e sanitizado quando vem do cliente | Must |
| TST-02 | Teste unit no api-app: guard rejeita (sem/errado) e aceita (correto) em rota não-`@Public`; rota `@Public` ignora | Must |

## Fora de escopo

- `infra/CDK` e configuração de rede (security groups, service mesh).
- Assinatura HMAC do contexto (ligando token ao payload + timestamp anti-replay) — ver "Decisões" / enhancement futuro.
- api-personas e api-auth (mantêm seus modelos atuais).
- Rotação automatizada do segredo.

## Arquivos afetados

### api-gateway
- `src/config/env.ts` — adicionar `GATEWAY_APP_TOKEN`.
- `src/plugins/tenant-context.ts` — adicionar `x-gateway-token` à lista de sanitização (delete).
- `src/app.ts` — no registro do proxy `/app`, injetar `x-gateway-token` via `replyOptions.rewriteRequestHeaders`.
- `src/__tests__/` — novo spec do header de origem.

### api-app
- `src/config/env.ts` — adicionar `GATEWAY_APP_TOKEN` (mesmo default de dev).
- `src/common/guards/gateway-context.guard.ts` — exigir `x-gateway-token` antes da checagem de tenant.
- `src/common/guards/__tests__/gateway-context.guard.spec.ts` — estender testes.

### Config (sem CDK)
- `.env.example` — documentar `GATEWAY_APP_TOKEN`.

## Critérios de aceite

- Requisição via gateway (token válido) → `/app/...` → api-app recebe `x-gateway-token` correto → 200 normalmente.
- Requisição direta ao api-app em rota protegida (sem `x-gateway-token` ou valor errado) → **401**.
- Requisição direta a rota interna (`@Public`) com `x-internal-token` válido → continua **200** (não exige `x-gateway-token`).
- Cliente tentando forjar `x-gateway-token` na borda → header apagado pelo gateway e re-injetado pelo gateway (forja ignorada).
- Gates verdes: `pnpm --filter api-gateway test`, `pnpm --filter api-app test`, `typecheck` e `lint` em ambos.

> Operacional (sem código/CDK): adicionar `GATEWAY_APP_TOKEN` ao secret do Secrets Manager de ambos os serviços. O `secret-loader` já faz spread para `process.env`, então nenhuma mudança no loader é necessária.

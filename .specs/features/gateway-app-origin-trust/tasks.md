# Tasks — Prova de origem gateway → api-app

Ordem por dependência. `[P]` = paralelizável. Gate de cada task: `typecheck` + `test` do app afetado.

---

## T1 — Gateway: env `GATEWAY_APP_TOKEN` [P]
- **What:** Adicionar `GATEWAY_APP_TOKEN: z.string().min(16).default('dev-gateway-app-token-change-me')` ao `EnvSchema`.
- **Where:** `apps/api-gateway/src/config/env.ts`
- **Reuses:** padrão do `INTERNAL_UPLOAD_TOKEN` (linha 44).
- **Done when:** typecheck verde; `env.GATEWAY_APP_TOKEN` tipado.
- **Req:** GAT-03

## T2 — api-app: env `GATEWAY_APP_TOKEN` [P]
- **What:** Adicionar `GATEWAY_APP_TOKEN: z.string().min(16).default('dev-gateway-app-token-change-me')` (MESMO default de T1).
- **Where:** `apps/api-app/src/config/env.ts`
- **Reuses:** padrão do `INTERNAL_UPLOAD_TOKEN` (linha 27).
- **Done when:** typecheck verde; default idêntico ao do gateway.
- **Req:** APP-02

## T3 — Gateway: sanitizar `x-gateway-token` no tenant-context
- **What:** Adicionar `delete request.headers['x-gateway-token'];` ao bloco de sanitização.
- **Where:** `apps/api-gateway/src/plugins/tenant-context.ts` (junto dos demais `delete`, ~linha 19).
- **Depends on:** —
- **Done when:** header do cliente é apagado em toda rota (inclusive pública).
- **Req:** GAT-02

## T4 — Gateway: injetar `x-gateway-token` no proxy `/app`
- **What:** No registro do proxy `/app`, adicionar `replyOptions.rewriteRequestHeaders` que espalha headers e seta `'x-gateway-token': env.GATEWAY_APP_TOKEN`. **Preservar** o `onError` atual.
- **Where:** `apps/api-gateway/src/app.ts` (~linha 153, bloco do proxy `/app`).
- **Depends on:** T1
- **Done when:** apenas o proxy `/app` injeta o header; `/personas` e `/auth` inalterados.
- **Req:** GAT-01

## T5 — Gateway: testes de origem [P after T3,T4]
- **What:** Spec novo cobrindo: (a) `rewriteRequestHeaders` adiciona `x-gateway-token` com o valor do env; (b) `tenant-context` apaga `x-gateway-token` forjado pelo cliente.
- **Where:** `apps/api-gateway/src/__tests__/gateway-app-token.spec.ts` (mirror de `tenant-context.spec.ts`).
- **Depends on:** T3, T4
- **Done when:** `pnpm --filter api-gateway test` verde.
- **Req:** TST-01

## T6 — api-app: exigir `x-gateway-token` no `GatewayContextGuard`
- **What:** Em rota não-`@Public`, antes da checagem de tenant: ler `x-gateway-token` e comparar com `env.GATEWAY_APP_TOKEN`; ausente/divergente → `UnauthorizedException('Origem não confiável')`. Importar `env` de `../../config/env`.
- **Where:** `apps/api-app/src/common/guards/gateway-context.guard.ts`
- **Depends on:** T2
- **Done when:** rota `@Public` continua retornando `true` cedo; rota protegida sem token → 401.
- **Req:** APP-01, APP-03, SEC-01

## T7 — api-app: estender testes do guard
- **What:** Adicionar casos: (a) sem `x-gateway-token` → `UnauthorizedException`; (b) token errado → `UnauthorizedException`; (c) token correto + `x-tenant-id` → passa e popula `req.user`; (d) rota `@Public` ignora o token. Atualizar casos existentes para incluir `x-gateway-token` válido onde esperam sucesso.
- **Where:** `apps/api-app/src/common/guards/__tests__/gateway-context.guard.spec.ts`
- **Depends on:** T6
- **Done when:** `pnpm --filter api-app test` verde.
- **Req:** TST-02

## T8 — Documentar `.env.example`
- **What:** Adicionar `GATEWAY_APP_TOKEN=` com comentário (segredo compartilhado gateway↔app; mesmo valor nos dois serviços; em prod vem do Secrets Manager).
- **Where:** `.env.example` (raiz)
- **Depends on:** —
- **Done when:** documentado próximo de `INTERNAL_UPLOAD_TOKEN`.
- **Req:** GAT-03/APP-02 (doc)

---

## Gate final (antes de commit)
```
pnpm --filter api-gateway typecheck && pnpm --filter api-gateway lint && pnpm --filter api-gateway test
pnpm --filter api-app typecheck && pnpm --filter api-app lint && pnpm --filter api-app test
```

## Verificação manual sugerida (local, gateway→app)
1. Subir gateway + api-app com o mesmo `GATEWAY_APP_TOKEN`.
2. Request autenticada via gateway em rota protegida → 200.
3. Request direta ao api-app (curl, sem `x-gateway-token`, com `x-tenant-id` forjado) → 401.
4. Request direta a rota interna `@Public` com `x-internal-token` válido → 200.

## Pendência operacional (fora de código/CDK)
- Adicionar `GATEWAY_APP_TOKEN` (valor forte, ≥16) aos secrets do Secrets Manager de **api-gateway** e **api-app** com **o mesmo valor**.

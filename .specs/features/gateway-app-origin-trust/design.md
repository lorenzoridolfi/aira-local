# Design — Prova de origem gateway → api-app

## Decisão central: token estático compartilhado (não HMAC)

Espelhamos a convenção **já existente** no repo: `INTERNAL_UPLOAD_TOKEN` + header `x-internal-token`, presente em ambos os serviços com `z.string().min(16)` e default de dev. O gateway→app usa o mesmo padrão com um segredo **separado** (`GATEWAY_APP_TOKEN` / `x-gateway-token`), por dois motivos:

1. **Separação de responsabilidades** — `x-internal-token` protege rotas service-to-service `@Public`; `x-gateway-token` prova que rotas de usuário passaram pelo gateway. Segredos distintos evitam que vazamento de um comprometa o outro.
2. **Consistência e baixo risco** — mesma esteira de Secrets Manager, mesma forma de validação (comparação de string), mesmo formato de env.

**HMAC assinando o contexto (tenant+roles+sub+timestamp)** seria mais forte (anti-replay, liga token ao payload), mas diverge da convenção e adiciona complexidade. Registrado como **enhancement futuro** em STATE/deferred, não neste escopo.

## Fluxo alvo

```
Cliente ──JWT──▶ api-gateway
                   │  authPlugin: valida RS256/iss/azp (já existe)
                   │  tenant-context: DELETE headers forjados (inclui x-gateway-token) + re-deriva contexto
                   │  proxy /app: rewriteRequestHeaders injeta x-gateway-token = GATEWAY_APP_TOKEN
                   ▼
              api-app  GatewayContextGuard (rota não-@Public):
                   1. x-gateway-token === GATEWAY_APP_TOKEN ?  não → 401
                   2. x-tenant-id presente ?                    não → 401
                   3. popula req.user.roles a partir de x-app-roles
              RolesGuard: autoriza por role
```

Rotas internas (`@Public` + `InternalAuthMiddleware`): inalteradas — pulam o `GatewayContextGuard`, seguem com `x-internal-token`.

## Componente 1 — api-gateway

### env.ts
```ts
GATEWAY_APP_TOKEN: z.string().min(16).default('dev-gateway-app-token-change-me'),
```
Carregado em prod pelo Secrets Manager via a mesma esteira do `INTERNAL_UPLOAD_TOKEN` (ver `main.ts`/secret-loader). **Sem mudança de CDK.**

### tenant-context.ts (sanitização)
Adicionar à lista de `delete` já existente (junto de `x-internal-token`, `x-tenant-id`, ...):
```ts
delete request.headers['x-gateway-token'];
```
Garante que o cliente não injete o header na borda — só o gateway o anexa, no proxy.

### app.ts (injeção, escopo /app)
No registro do proxy `/app`, injetar via `replyOptions.rewriteRequestHeaders` (hook do `@fastify/http-proxy` que roda ao montar a requisição upstream, depois dos `onRequest`):
```ts
await app.register(httpProxy, {
  upstream: env.API_APP_URL,
  prefix: '/app',
  rewritePrefix: '',
  // ...
  replyOptions: {
    rewriteRequestHeaders: (_req, headers) => ({
      ...headers,
      'x-gateway-token': env.GATEWAY_APP_TOKEN,
    }),
    onError: (reply) => { void reply.status(502).send({ code: 'UPSTREAM_UNAVAILABLE', message: 'serviço indisponível' }); },
  },
});
```
**Escopo:** somente o proxy `/app`. `/personas` e `/auth` não recebem o header (fora de escopo).

> Nota: o atual `replyOptions` do `/app` só tem `onError`. Preservar `onError` ao adicionar `rewriteRequestHeaders`.

## Componente 2 — api-app

### env.ts
```ts
GATEWAY_APP_TOKEN: z.string().min(16).default('dev-gateway-app-token-change-me'),
```
**Mesmo default de dev do gateway** — senão o fluxo local gateway→app quebra (401).

### gateway-context.guard.ts
Inserir a checagem **antes** da checagem de tenant, em rota não-`@Public`:
```ts
const gatewayToken = req.headers['x-gateway-token'];
if (!gatewayToken || gatewayToken !== env.GATEWAY_APP_TOKEN) {
  throw new UnauthorizedException('Origem não confiável');  // genérico (SEC-01)
}
```
Mantém o restante (tenant + popular `req.user`) inalterado. Import de `env` de `../../config/env`.

## Riscos e mitigação

| Risco | Mitigação |
|------|-----------|
| Quebrar rotas internas (service-to-service não passa pelo gateway) | São `@Public` → o guard retorna `true` antes da checagem. Coberto por TST-02 + APP-03. |
| Default de dev divergente entre serviços → 401 local | Mesma string literal de default nos dois env.ts; teste manual local. |
| Upload route do gateway (`/documents`, usa `x-internal-token` direto p/ rota `@Public`) | Não passa pelo proxy `/app` nem pelo `GatewayContextGuard` → inalterado. |
| Ambiente `test` do gateway não registra authPlugin/tenant-context | Injeção testada no nível do helper/registro; guard do app testado por instância direta. |
| Segredo em texto plano no header (replay se vazar) | Aceito neste escopo; HMAC anti-replay fica como enhancement. |

## Não-objetivos confirmados
- Nenhuma alteração em `infra/`, CDK, k8s ou networking.
- Nenhuma mudança em api-personas / api-auth.

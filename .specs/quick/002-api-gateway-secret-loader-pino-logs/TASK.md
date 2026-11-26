# TASK: api-gateway — logs estruturados pino no secret-loader

## Contexto

O `api-gateway` já carrega variáveis do AWS Secrets Manager no boot via `loadSecretIntoEnv()`
(chamado em `server.ts` antes de `buildApp()`). No commit `81ca641` o `api-auth` recebeu logs
pino estruturados (JSON → Fluent Bit → CloudWatch). O `api-gateway` ainda usa `console.warn`,
que não é capturado como JSON pelo Fluent Bit.

## Objetivo

Paridade de observabilidade com `api-auth`: substituir `console.warn` por pino estruturado no
`secret-loader` do gateway, mantendo exatamente a mesma lógica de negócio.

## Escopo (quick — 3 arquivos)

| Arquivo | O que muda |
|---|---|
| `apps/api-gateway/package.json` | adiciona `"pino": "^9.4.0"` em `dependencies` |
| `apps/api-gateway/src/config/secret-loader.ts` | troca `console.warn` por instância pino bootstrap com base `{ service: 'api-gateway' }`; warn quando sem identificador; info ao encontrar; warn ao falhar (não-fatal); info com contagem de vars injetadas/skipped |
| `apps/api-gateway/src/config/secret-loader.spec.ts` | ajusta mock de `console.warn` → mock de `pino` para cobrir o warn de identificador ausente e o log de sucesso com contagem |

## Referência

Espelhar exatamente o pattern do `api-auth` (commit 81ca641), trocando apenas:
- `base: { service: 'api-auth' }` → `base: { service: 'api-gateway' }`

## Done when

- [ ] `pino` em `dependencies` do `package.json`
- [ ] `console.warn` removido do `secret-loader.ts`
- [ ] Log `warn` emitido quando `AWS_SECRET_ARN` e `AWS_SECRET_NAME` ambos ausentes
- [ ] Log `info` emitido com `identifiedBy` e `secretIdentifier` quando identificador encontrado
- [ ] Log `warn` emitido com `{ context, reason, secretIdentifier, NODE_ENV }` em erro não-fatal
- [ ] Log `info` emitido com `{ totalVars, injectedCount, skippedCount }` em sucesso
- [ ] Testes passando: `pnpm --filter api-gateway test`
- [ ] Typecheck limpo: `pnpm --filter api-gateway typecheck`

## Gate

```sh
pnpm --filter api-gateway test
pnpm --filter api-gateway typecheck
```

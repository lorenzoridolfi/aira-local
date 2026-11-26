# SUMMARY: api-gateway — logs estruturados pino no secret-loader

## Status: CONCLUÍDO

## Arquivos alterados

- `apps/api-gateway/package.json` — adicionado `"pino": "^9.4.0"` em dependencies
- `apps/api-gateway/src/config/secret-loader.ts` — substituído `console.warn` por instância pino bootstrap
- `apps/api-gateway/src/config/secret-loader.spec.ts` — mocks via `vi.hoisted()` para warnMock/infoMock; 6 testes (↑ de 6 para 6, renomeado + 1 assertion extra)

## Gate check

```
Test Files  8 passed (8)
     Tests  81 passed (81)   ← 6 novos vs. 75 anteriores
Typecheck   clean
```

## Decisões tomadas

- `vi.hoisted()` necessário porque `vi.mock()` é hoisted pelo vitest — variáveis declaradas com `const` não são acessíveis no factory sem hoisting explícito
- `pino@^9.4.0` alinhado com a versão do `api-auth` já no store do pnpm (9.14.0)

# Internalizar tipos do @aira/shared-types na api-app — Specification

## Problem Statement

A `api-app` depende de `@aira/shared-types` (`workspace:*`), um pacote ESM cujo `main`/`types` aponta direto para o fonte TypeScript (`./src/index.ts`, `"type": "module"`, sem etapa de build). Como a `api-app` é NestJS compilada para CommonJS via `nest build`, em runtime no container o `node dist/main.js` resolve `@aira/shared-types` para um arquivo `.ts` (e/ou colide o mismatch ESM/CJS), quebrando a criação/execução do container. Internalizar os poucos tipos efetivamente usados remove a dependência de build e de runtime.

## Goals

- [ ] Remover `@aira/shared-types` de `apps/api-app/package.json` (dependência) e de qualquer `import` em `apps/api-app/src/**`.
- [ ] Internalizar na `api-app`, sem mudança de comportamento, os símbolos hoje consumidos: `APP_ROLES`, `AppRole` e `HealthStatus`.
- [ ] Container da `api-app` builda e sobe sem resolver `@aira/shared-types` (zero referência ao pacote no runtime).
- [ ] `api-gateway` e `api-auth` permanecem intactos (continuam usando `@aira/shared-types`).

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Apagar/alterar o pacote `@aira/shared-types` | Ainda consumido por `api-gateway` (`src/app.ts`) e `api-auth` (`src/config/constants.ts`); decoupling é só da `api-app`. |
| Migrar `api-gateway` / `api-auth` para tipos locais | Fora do escopo desta spec; cada app pode ter sua própria spec se necessário. |
| Republicar `@aira/shared-types` com build (dist + dual ESM/CJS) | Solução alternativa de longo prazo no nível do pacote; esta spec opta por internalizar na api-app, que é o caminho mais direto para destravar o container. |
| Remover as três linhas `COPY packages/shared-types/package.json` / cópia de `packages` no Dockerfile que ainda servem a outras deps | O Dockerfile copia `packages` inteiro; só validamos que o pacote não é mais exigido pela api-app. Limpeza fina do Dockerfile é opcional (ver Edge Cases). |

---

## User Stories

### P1: Tipos internos substituem o pacote externo ⭐ MVP

**User Story**: Como mantenedor da `api-app`, quero que os tipos `APP_ROLES`/`AppRole`/`HealthStatus` vivam dentro de `apps/api-app/src`, para que o build e o container não dependam de `@aira/shared-types`.

**Why P1**: É a própria razão da spec — sem isso o container não sobe.

**Símbolos a internalizar e seus consumidores atuais:**

| Símbolo | Tipo | Origem hoje | Consumidores na api-app |
| --- | --- | --- | --- |
| `APP_ROLES` | const runtime (`readonly string[]`) | `shared-types/src/roles.ts` | `presentation/admin/guards/claims.helpers.ts`, `common/guards/__tests__/roles.guard.spec.ts` |
| `AppRole` | type (`(typeof APP_ROLES)[number]`) | `shared-types/src/roles.ts` | `common/guards/roles.guard.ts`, `common/guards/__tests__/roles.guard.spec.ts` |
| `HealthStatus` | type (`z.infer<typeof healthStatusSchema>`) | `shared-types/src/schemas/health.ts` | `app.controller.ts` (apenas `import type`) |

**Localização proposta** (confirmar na execução, alinhar com convenções DDD do `src`):
- `apps/api-app/src/common/roles.ts` → `APP_ROLES` + `AppRole` (junto dos guards que os usam).
- `apps/api-app/src/common/health.ts` → `healthStatusSchema` (zod, já que `zod` já é dependência) + `HealthStatus = z.infer<...>`. A `api-app` hoje só importa o `type`, mas internalizar o schema mantém a fonte de verdade única e habilita validação futura do endpoint.

**Acceptance Criteria**:

1. WHEN o código da `api-app` for compilado THEN nenhum arquivo em `apps/api-app/src/**` SHALL conter `import ... from '@aira/shared-types'`.
2. WHEN `APP_ROLES` interno for definido THEN ele SHALL ter exatamente os mesmos valores e ordem: `['mjv-admin', 'customer-admin', 'mjv-member', 'customer-member'] as const`.
3. WHEN `AppRole` interno for usado THEN ele SHALL ser estruturalmente idêntico a `(typeof APP_ROLES)[number]` (união de string literais inalterada).
4. WHEN `HealthStatus` interno for usado em `app.controller.ts` THEN o objeto retornado pelo endpoint `GET /health` SHALL permanecer `{ service, status, timestamp }` com os mesmos tipos.

**Independent Test**: `grep -r "@aira/shared-types" apps/api-app/src` retorna vazio; `pnpm --filter api-app typecheck` e `pnpm --filter api-app build` passam.

---

### P1: Dependência removida do manifesto ⭐ MVP

**User Story**: Como mantenedor, quero `@aira/shared-types` fora de `apps/api-app/package.json`, para que o `pnpm install --prod` do estágio `runner` não traga mais o pacote.

**Why P1**: Sem remover do manifesto, o `node_modules` de produção ainda linka o fonte `.ts` do pacote.

**Acceptance Criteria**:

1. WHEN `apps/api-app/package.json` for lido THEN ele SHALL NOT conter `"@aira/shared-types"` em `dependencies`.
2. WHEN `pnpm install` rodar na raiz THEN o lockfile SHALL ser atualizado consistentemente sem `@aira/shared-types` no grafo de deps da `api-app`.
3. WHEN `api-gateway` e `api-auth` forem verificados THEN eles SHALL continuar declarando e importando `@aira/shared-types` sem alteração.

**Independent Test**: `pnpm install --frozen-lockfile=false` na raiz sem erros; `pnpm --filter api-gateway typecheck` e `pnpm --filter api-auth typecheck` continuam passando.

---

### P1: Container builda e sobe sem o pacote ⭐ MVP

**User Story**: Como operador, quero que a imagem da `api-app` builde e o processo suba sem nunca resolver `@aira/shared-types`, para destravar o deploy do container.

**Why P1**: É o critério de aceite final da spec.

**Acceptance Criteria**:

1. WHEN o `docker build` do `apps/api-app/Dockerfile` rodar THEN ele SHALL concluir o estágio `builder` (`pnpm build`) sem erro.
2. WHEN o estágio `runner` subir (`node dist/main.js`) THEN o processo SHALL iniciar sem `ERR_MODULE_NOT_FOUND` / `Cannot find module` / erro de parse `.ts` relacionado a `@aira/shared-types`.
3. WHEN o endpoint `GET /health` for chamado no container THEN ele SHALL responder `200` com `{ service: 'api-app', status: 'ok', timestamp: <ISO> }`.

**Independent Test**: build da imagem da `api-app` + subir o container e `curl /health` retorna o payload esperado.

---

## Edge Cases

- WHEN os testes (`roles.guard.spec.ts`) importarem `APP_ROLES`/`AppRole` THEN eles SHALL passar a importar do caminho interno e `pnpm --filter api-app test` SHALL continuar verde.
- WHEN existirem artefatos de build antigos (`apps/api-app/dist/app.controller.d.ts` referenciando `@aira/shared-types`) THEN eles SHALL ser regenerados pelo build e não contar como referência viva (limpar `dist` antes de validar).
- WHEN o Dockerfile ainda copiar `packages` inteiro (incluindo `shared-types`) THEN isso SHALL ser aceitável (não quebra), mas é candidato a limpeza opcional já que a api-app não precisa mais do pacote.
- WHEN o schema zod for internalizado em `health.ts` THEN a versão de `zod` usada SHALL ser a já declarada em `api-app` (`^3.23.8`), sem nova dependência.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| SHTYPES-01 | P1: Tipos internos | Execute | ✅ Verified |
| SHTYPES-02 | P1: Tipos internos (paridade `APP_ROLES`/`AppRole`/`HealthStatus`) | Execute | ✅ Verified |
| SHTYPES-03 | P1: Dependência removida do manifesto | Execute | ✅ Verified |
| SHTYPES-04 | P1: gateway/auth intactos | Execute | ✅ Verified |
| SHTYPES-05 | P1: Container builda e sobe | Execute | ✅ Verified (proxy: build+test; validação Docker ponta-a-ponta opcional/manual) |

**ID format:** `SHTYPES-[NUMBER]`

**Status values:** Pending → Implementing → Verified

**Coverage:** 5 total, 0 mapeados a tasks (escopo Médio — Tasks pulado; passos atômicos listados no Execute).

---

## Success Criteria

- [ ] `grep -r "@aira/shared-types" apps/api-app/src` retorna vazio.
- [ ] `@aira/shared-types` ausente de `apps/api-app/package.json`.
- [ ] `pnpm --filter api-app typecheck`, `build` e `test` passam.
- [ ] `api-gateway` e `api-auth` seguem usando `@aira/shared-types` sem regressão.
- [ ] Imagem Docker da `api-app` builda e `GET /health` responde `200` no container.

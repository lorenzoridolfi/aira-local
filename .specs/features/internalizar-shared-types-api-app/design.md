# Internalizar tipos do @aira/shared-types na api-app — Design

**Spec**: `.specs/features/internalizar-shared-types-api-app/spec.md`
**Status**: Approved

---

## Architecture Overview

Substituição 1:1 de uma dependência de pacote externo (`@aira/shared-types`) por dois módulos internos na `api-app`, sem mudança de comportamento. Não há nova arquitetura: apenas movemos a *fonte da verdade* dos símbolos consumidos para dentro do `src` da própria app e reescrevemos os `import` (de bare specifier para caminho relativo). Os módulos internos espelham exatamente a estrutura do pacote original (`roles` e `health`).

```mermaid
graph LR
    subgraph antes["Antes (quebra container)"]
        A1[app.controller.ts] -->|@aira/shared-types| P[("@aira/shared-types\nsrc/*.ts ESM, sem build")]
        A2[roles.guard.ts] -->|@aira/shared-types| P
        A3[claims.helpers.ts] -->|@aira/shared-types| P
        A4[roles.guard.spec.ts] -->|@aira/shared-types| P
    end
    subgraph depois["Depois (autocontido)"]
        B1[app.controller.ts] -->|./common/health| H[src/common/health.ts]
        B2[roles.guard.ts] -->|../roles| R[src/common/roles.ts]
        B3[claims.helpers.ts] -->|../../../common/roles| R
        B4[roles.guard.spec.ts] -->|../../roles| R
    end
```

> `mermaid-studio` não está instalado — diagrama inline. Recomendo instalar para renderização SVG/validação (menção única).

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `roles.ts` (fonte original) | `packages/shared-types/src/roles.ts` | Copiar conteúdo verbatim para `api-app/src/common/roles.ts` (remover só a semântica ESM `.js` — não há imports internos aqui). |
| `health.ts` (fonte original) | `packages/shared-types/src/schemas/health.ts` | Copiar `healthStatusSchema` + `HealthStatus` para `api-app/src/common/health.ts`. |
| `zod` | já em `api-app/package.json` (`^3.23.8`) | Reusar a dependência existente para o schema de health — nenhuma dep nova. |
| Convenção de imports relativos | todo o `src` (sem path alias; `baseUrl: "."`) | Novos imports seguem caminho relativo, como o resto do código. |

### Integration Points

| System | Integration Method |
| --- | --- |
| Guards (`RolesGuard`, `claims.helpers`) | Passam a importar `APP_ROLES`/`AppRole` de `src/common/roles.ts`; assinatura e valores inalterados. |
| `AppController` `GET /health` | Passa a importar `HealthStatus` de `src/common/health.ts`; contrato de resposta inalterado. |
| `pnpm` workspace / lockfile | Remoção de `@aira/shared-types` de `api-app/package.json` exige `pnpm install` para atualizar o lockfile. |
| Dockerfile (`api-app`) | Nenhuma mudança obrigatória; o pacote deixa de ser exigido pelo grafo de deps da app. |

---

## Components

### `roles.ts` (interno)

- **Purpose**: Fonte única das roles de aplicação dentro da api-app.
- **Location**: `apps/api-app/src/common/roles.ts`
- **Interfaces**:
  - `export const APP_ROLES = ['mjv-admin', 'customer-admin', 'mjv-member', 'customer-member'] as const` — paridade exata (valores + ordem) com o original.
  - `export type AppRole = (typeof APP_ROLES)[number]`
- **Dependencies**: nenhuma.
- **Reuses**: conteúdo verbatim de `packages/shared-types/src/roles.ts`.

### `health.ts` (interno)

- **Purpose**: Schema/contrato do payload do endpoint de health.
- **Location**: `apps/api-app/src/common/health.ts`
- **Interfaces**:
  - `export const healthStatusSchema = z.object({ service: z.string(), status: z.enum(['ok','degraded','down']), timestamp: z.string().datetime() })`
  - `export type HealthStatus = z.infer<typeof healthStatusSchema>`
- **Dependencies**: `zod` (já presente).
- **Reuses**: conteúdo de `packages/shared-types/src/schemas/health.ts`.

### Mudanças nos consumidores (reescrita de import)

| Arquivo | Import atual | Import novo |
| --- | --- | --- |
| `src/app.controller.ts` | `import type { HealthStatus } from '@aira/shared-types'` | `import type { HealthStatus } from './common/health'` |
| `src/common/guards/roles.guard.ts` | `import { type AppRole } from '@aira/shared-types'` | `import { type AppRole } from '../roles'` |
| `src/presentation/admin/guards/claims.helpers.ts` | `import { APP_ROLES } from '@aira/shared-types'` | `import { APP_ROLES } from '../../../common/roles'` |
| `src/common/guards/__tests__/roles.guard.spec.ts` | `import { APP_ROLES, type AppRole } from '@aira/shared-types'` | `import { APP_ROLES, type AppRole } from '../../roles'` |

> Caminhos relativos derivados da árvore real: `roles.ts` mora em `src/common/`; `roles.guard.ts` está em `src/common/guards/` (`../roles`); `claims.helpers.ts` em `src/presentation/admin/guards/` (`../../../common/roles`); o spec em `src/common/guards/__tests__/` (`../../roles`).

### Manifesto

- `apps/api-app/package.json`: remover a linha `"@aira/shared-types": "workspace:*"` de `dependencies`.

---

## Data Models

Inalterados — apenas reposicionados. Tipos efetivos:

```typescript
// src/common/roles.ts
export const APP_ROLES = ['mjv-admin', 'customer-admin', 'mjv-member', 'customer-member'] as const;
export type AppRole = (typeof APP_ROLES)[number];

// src/common/health.ts
export type HealthStatus = {
  service: string;
  status: 'ok' | 'degraded' | 'down';
  timestamp: string;
};
```

**Relationships**: `AppRole` é consumido pelos guards; `HealthStatus` pelo `AppController`. Nenhuma relação com Prisma/DB.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Caminho relativo de import incorreto | Capturado por `pnpm --filter api-app typecheck`/`build` antes do merge | Nenhum (falha em CI/local, não em runtime) |
| `APP_ROLES` divergir do original (ordem/valor) | Coberto por `roles.guard.spec.ts` (verifica `mjv-admin` e ordem) + critério SHTYPES-02 | Nenhum se os testes passarem |
| Artefato `dist/` antigo referenciando `@aira/shared-types` | Limpar `dist` (`pnpm --filter api-app clean`) antes de validar | Nenhum (artefato regenerado) |
| Regressão em gateway/auth | Não tocamos esses apps; rodar `typecheck` deles como sanidade | Nenhum |

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
| --- | --- | --- |
| Apagar o pacote vs. só desacoplar a api-app | Só desacoplar | `api-gateway` e `api-auth` ainda importam `@aira/shared-types`; remover quebraria os dois. |
| Onde colocar os tipos internos | `src/common/` | `common/` já abriga guards/decorators transversais; `AppRole` é usado por guards e o módulo fica adjacente. Sem path alias no projeto, caminhos relativos são a norma. |
| Trazer o schema zod de health vs. só o `type` | Trazer schema + tipo | `zod` já é dependência; manter `healthStatusSchema` preserva a fonte única do original e habilita validação futura do endpoint, com custo ~zero. (Alternativa type-only é válida se o objetivo for o mínimo absoluto.) |
| Limpeza do Dockerfile (parar de copiar `packages/shared-types`) | Fora de escopo (opcional) | O Dockerfile copia `packages` inteiro; não copiar só esse pacote não simplifica nada e arrisca quebrar caso outra dep transitiva mude. Não é necessário para destravar o container. |

---

## Resolved Decisions

- **Schema zod em `health.ts`**: ✅ trazer `healthStatusSchema` + `HealthStatus = z.infer<...>` (decidido pelo usuário). `health.ts` reproduz o original verbatim (com `import { z } from 'zod'`).

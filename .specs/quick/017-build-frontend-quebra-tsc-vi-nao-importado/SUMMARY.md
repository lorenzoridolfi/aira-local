# 017 — SUMMARY

**Branch:** `fix/build-frontend-tsc-vi-import` (de `origin/develop` @ `5639b4ff`)

## O que foi feito

`apps/web/src/features/aira-squad/canvas-routes.test.tsx:16` — uma linha:

```diff
-import { describe, it, expect } from "vitest";
+import { describe, it, expect, vi } from "vitest";
```

O arquivo usa `vi.mock("@/providers/TenantProvider", ...)` na linha 23. Como o
`apps/web/tsconfig.json` não declara `types: ["vitest/globals"]` e o `include` é `["src"]`
(os `.test.tsx` entram no typecheck do build de produção), `vi` não existia para o `tsc`.

## Gates

| Gate | Antes | Depois |
|---|---|---|
| `npx tsc -b --force` (apps/web) | 2 erros (TS2304 + TS2347), ambos neste arquivo | **0 erros** |
| `pnpm run build` (= `tsc -b && vite build`) | falha no `tsc`, sem `dist/` | **✓ built in 20.15s**, `dist/` gerado |
| `npx vitest run canvas-routes.test.tsx` | — | **13 passed** |

Node 24.15.0. Os 2 erros eram o conjunto **inteiro** de erros de `tsc` do `apps/web` — não
havia mais nada escondido atrás deles.

O `dist/` gerado no gate foi removido antes do commit.

## Efeito no pipeline

O `cp -a dist $CODEBUILD_SRC_DIR_devops` do POST_BUILD falhava só porque o `dist` nunca
existia. Com o `vite build` concluindo, a fase volta a ter o que copiar.

## Pendente

Este fix vai para `develop`. Os 6 CodeBuild disparam de **`homolog`**, não de develop — o
build do FRONTEND só refaz depois da promoção `develop` → `homolog`.

## Fora de escopo

Nenhum gate anterior ao pipeline roda `tsc -b`; a suíte local usa `tsc --noEmit` e vinha
tratando estes 2 erros como baseline aceitável (ver quadro de gates da quick 016). Uma guarda
de `tsc -b` no CI do web evitaria que o próximo erro de tipo em teste só apareça no build de
homolog. Não implementado — decisão do usuário.

# 017 — Build do FRONTEND quebrado em homolog: `vi` não importado no teste de rotas do canvas

**Origem (18/08, 16:08 BRT):** pipeline `FRONTEND`, execução `469e1adb-baef-4a52-a78d-6987b3296bcd`,
build `FRONTEND:ffd0daea-bab0-49dd-8d31-0cce767e2e2c` — **FAILED**.
Disparado pelo merge `!385` (`develop` → `homolog`, commit `dc074c31`).

## O erro

```
[Container] Running command pnpm run build
> web@1.0.0 build > tsc -b && vite build

src/features/aira-squad/canvas-routes.test.tsx(23,1):  error TS2304: Cannot find name 'vi'.
src/features/aira-squad/canvas-routes.test.tsx(24,24): error TS2347: Untyped function calls may not accept type arguments.
 ELIFECYCLE  Command failed with exit code 1.
```

Cascata na fase seguinte — sintoma, não causa:

```
[Container] Running command cp -a dist $CODEBUILD_SRC_DIR_devops
cp: cannot stat 'dist': No such file or directory
```

Sem `dist`, **não há imagem nova**: o stage `deploy` do pipeline segue servindo o artefato de
18/08 12:00 (task def `...AiraFrontBB2E77B0:75`). Homolog está congelado no estado anterior.

## Causa raiz

`canvas-routes.test.tsx:16` importa `{ describe, it, expect }` do vitest, mas a linha 23 usa
`vi.mock(...)`. O `apps/web/tsconfig.json` **não declara `types: ["vitest/globals"]`** e o
`include` é `["src"]` — ou seja, os `.test.tsx` entram no `tsc -b` do build de produção e
`vi` não existe como global. O TS2347 da linha 24 é consequência: sem o tipo de `vi.mock`,
`importOriginal` fica sem assinatura e o argumento de tipo é recusado.

Introduzido em `70fa09ca feat(web): telas do aira-squad propagam o customer selecionado`.
Presente em `develop` **e** `homolog`.

### Por que passou despercebido

O SUMMARY de `.specs/quick/016-...` registra, no quadro de gates, `npx tsc --noEmit` →
"2 erros (`canvas-routes.test.tsx`)" **nos dois lados** (baseline e branch) e trata como
baseline pré-existente aceitável. É baseline para a suíte local; **não** para o pipeline,
que roda `tsc -b` como porta do `vite build`. Repo nunca-verde no typecheck ⇒ o primeiro
build que passar pelo `tsc` quebra.

## O que fazer

**T1 — corrigir o import** (1 arquivo, 1 linha)

- Onde: `apps/web/src/features/aira-squad/canvas-routes.test.tsx:16`
- O quê: `import { describe, it, expect, vi } from "vitest";`
- Pronto quando: `npx tsc -b --force` em `apps/web` termina com **0 erros**
- Testes: `npx vitest run src/features/aira-squad/canvas-routes.test.tsx` → 13/13
- Gate: `pnpm run build` em `apps/web` produz `dist/`

**T2 — reexecutar o pipeline**

- Merge do fix em `develop` → promoção para `homolog` (é de `homolog` que os 6 CodeBuild
  disparam), ou `aws codepipeline start-pipeline-execution --name FRONTEND` após o merge.
- Pronto quando: stage `Build` = `Succeeded` e `deploy` publica task def nova.

## Verificação já feita (18/08, local, Node 24.15.0)

| Medição | Antes | Com o fix |
|---|---|---|
| `npx tsc -b` em `apps/web` | 2 erros, ambos em `canvas-routes.test.tsx` | **0 erros** |
| `vitest run canvas-routes.test.tsx` | — | **13 passed** |

Nenhum outro erro de `tsc` no `apps/web`: os 2 do build eram o conjunto inteiro. A edição foi
aplicada, medida e **revertida** — a working tree segue limpa até aprovação.

## Fora de escopo (registrar, não fazer agora)

O `tsc -b` do build cobre `src/**` inclusive testes, mas nenhum gate anterior ao pipeline
executa `tsc -b`. Uma guarda no CI do web (ou no pre-push) que rode `tsc -b` evitaria que o
próximo erro de tipo em teste só apareça no deploy de homolog. Decisão do usuário.

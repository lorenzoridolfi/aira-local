# Mover `packages/web/*` para dentro de `apps/web`

## Objetivo

Consolidar os pacotes do design system consumidos pelo front-end —
`@aira/ui` e `@aira/design-tokens` — para **dentro** de `apps/web`, eliminando a
dependência de uma pasta `packages/` irmã (fora de `apps/web`) que polui o contexto
de build/organização. Decisão do usuário (2026-06-13): mover mesmo assim, mantendo-os
como pacotes do pnpm workspace (não vendorizar).

**Movimento:**

```
packages/web/aira-ui            ->  apps/web/packages/aira-ui
packages/web/aira-design-tokens ->  apps/web/packages/aira-design-tokens
```

## Contexto / decisões de escopo

| Decisão | Valor |
|---|---|
| Objetivo | Mover mesmo assim (consolidar dentro de `apps/web`) |
| Escopo | **Apenas** `packages/web/*` (aira-ui + aira-design-tokens) |
| Fronteira | **Manter** como pacotes pnpm workspace (`@aira/*` via `workspace:*`) |

### Fatos apurados (que tornam o move viável e barato)

- `aira-ui` e `aira-design-tokens` estão commitados como **pastas normais** no monorepo
  (`git ls-tree` = `040000 tree`), **não** como submodules. O `packages/web/.gitmodules`
  é **vestigial** (sem `.git` próprio nas pastas). → o move é `git mv`, sem mecânica de submodule.
- Os **434 imports `@aira/ui` / `@aira/design-tokens`** em `apps/web` resolvem **por nome de
  pacote** (symlink do pnpm em `node_modules`). **Não mudam** com o move.
- O que quebra são **paths relativos / globs literais** que apontam para `packages/web/...`.

## Fora de escopo

- **NÃO** mover `packages/eslint-config`, `packages/tsconfig`, `packages/shared-types`
  (consumidos também pelas APIs backend — mover quebraria os backends).
- **NÃO** vendorizar / inlinar código em `apps/web/src` (mantém-se a fronteira de workspace).
- **NÃO** corrigir o buildspec do CodeBuild `FRONTEND` aqui — a linha `docker build` indevida
  é tratada na spec `web-codebuild-context-fix` (decisão: remover a linha). Este move é
  ortogonal a ela.

## Consumidores impactados (mapa de referências a `packages/web`)

| # | Arquivo | Tipo de referência | Ação |
|---|---|---|---|
| C1 | `pnpm-workspace.yaml` | glob `packages/web/*` | Trocar por `apps/web/packages/*`; remover entrada órfã |
| C2 | `apps/web/Dockerfile` | `COPY packages/web/...` (4 linhas) | Reapontar para `apps/web/packages/...` |
| C3 | `apps/web/src/index.css` | `@source "../../../packages/web/..."` | `@source "../packages/..."` |
| C4 | `apps/web/knip.json` | `ignore: aira-ui/**`, `aira-design-tokens/**` | `packages/aira-ui/**`, `packages/aira-design-tokens/**` |
| C5 | `apps/docs/astro.config.mjs` | `path.join(root, "packages/web/...")` | `apps/web/packages/...` |
| C6 | `apps/docs/src/styles/global.css` | `@source "../../../../packages/web/aira-ui/src/..."` | `.../apps/web/packages/aira-ui/src/...` |
| C7 | `apps/docs/src/components/ComponentPreview.tsx` | `import.meta.glob` literal | reapontar literal |
| C8 | `apps/docs/src/components/ComponentStatesPreview.tsx` | `import.meta.glob` literal | reapontar literal |
| C9 | `apps/docs/src/lib/catalog-discovery.ts` | `import.meta.glob` literais | reapontar literais |
| C10 | `apps/docs/src/lib/catalog-discovery.test.ts` | mocks de path | reapontar (senão o teste falha) |
| C11 | `.github/workflows/ci.yml` | `git diff -- packages/web/aira-design-tokens/README.md` | reapontar path |
| C12 | `README.md` (raiz) | links de doc | reapontar |
| C13 | `packages/web/README.md` + `AGENTS.md` | doc da pasta a ser removida | mover p/ `apps/web/packages/` ou remover |
| C14 | `packages/web/.gitmodules` | vestigial | remover |
| C15 | `pnpm-lock.yaml` | paths de pacote workspace | regenerar via `pnpm install` |

> Observação sobre `import.meta.glob` (C7–C10): o Vite exige **string literal** no glob —
> o caminho não pode ser computado. A troca é mecânica `packages/web` → `apps/web/packages`
> mantendo a mesma profundidade de `../` (ambas as origens estão a 3 níveis da raiz).

## Requisitos

- **R1** — `aira-ui` e `aira-design-tokens` ficam em `apps/web/packages/*`, com histórico git
  preservado (`git mv`).
- **R2** — pnpm workspace continua descobrindo os dois pacotes; `@aira/ui` e `@aira/design-tokens`
  resolvem via `workspace:*`; lockfile regenerado sem erro.
- **R3** — Build de `apps/web` (`tsc -b && vite build`) verde; Tailwind ainda enxerga as classes
  dos pacotes (`@source`), sem CSS faltando.
- **R4** — Build/catálogo de `apps/docs` verde; `import.meta.glob` resolve os componentes/patterns.
- **R5** — CI (`ci.yml`) e docs (`README.md`) reapontados; `packages/web` removido; `.gitmodules`
  vestigial removido.
- **R6** — `grep -rn "packages/web"` no repo (fora de `.specs`, `docs/superpowers`, históricos)
  não retorna nenhuma referência funcional remanescente.

## Critérios de aceite (gate final)

```bash
pnpm install --frozen-lockfile=false      # sem erro de workspace
pnpm --filter web build                   # tsc -b && vite build  -> verde
pnpm --filter web typecheck && pnpm --filter web lint
pnpm --filter docs build                  # Astro build -> verde (se docs estiver no escopo de CI)
test -d apps/web/packages/aira-ui && test -d apps/web/packages/aira-design-tokens
! test -d packages/web                     # pasta antiga removida
grep -rn "packages/web" apps infra .github pnpm-workspace.yaml README.md || echo "limpo"
```

## Riscos

- **import.meta.glob de `apps/docs`** é o ponto mais frágil: se um literal ficar errado, o
  catálogo silenciosamente não descobre componentes (build passa, página vazia). Verificar
  contagem de páginas pós-move.
- **Tailwind `@source`**: se o glob errar, classes do DS somem do CSS final sem erro de build
  (regressão visual). Verificar visualmente / via diff de tamanho do CSS.
- **Cache do pnpm/turbo/vite**: limpar `node_modules/.vite`, `.turbo` se houver resolução presa.

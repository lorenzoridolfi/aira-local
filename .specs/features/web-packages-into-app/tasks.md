# Tasks — Mover `packages/web/*` para `apps/web/packages/*`

Ordem importa: o `git mv` (T1) vem primeiro; refs (T2–T6) podem ser paralelas após T1;
regen do lockfile + verificação (T7–T8) por último. Sugestão: 1 commit atômico por tarefa,
ou um único commit "refactor(web): move design-system packages into apps/web".

---

## T1 — Mover as pastas com histórico (R1)
- **What:** `git mv packages/web/aira-ui apps/web/packages/aira-ui` e idem para
  `aira-design-tokens`. Criar `apps/web/packages/` antes.
- **Where:** `packages/web/*` → `apps/web/packages/*`
- **Done when:** as duas pastas existem em `apps/web/packages/`, `git status` mostra renames.
- **Gate:** `test -d apps/web/packages/aira-ui && test -d apps/web/packages/aira-design-tokens`

## T2 — Workspace + lockfile base (R2) — depende de T1
- **What:** em `pnpm-workspace.yaml`, trocar `- 'packages/web/*'` por `- 'apps/web/packages/*'`
  e remover a linha redundante `- 'packages/web/*'`/entradas órfãs. Manter `apps/*`, `packages/*`,
  `infra/cdk`.
- **Where:** `pnpm-workspace.yaml`
- **Done when:** glob aponta para o novo local; nenhuma entrada cita `packages/web`.
- **Gate:** `pnpm install --frozen-lockfile=false` roda sem erro de "package not found".

## T3 — Refs de build do `apps/web` (R3) — depende de T1
- **What:**
  - `apps/web/Dockerfile`: as 4 linhas `COPY packages/web/aira-ui...` /
    `...aira-design-tokens...` → `apps/web/packages/...`. (As cópias de manifesto e de fonte.)
  - `apps/web/src/index.css`: `@source "../../../packages/web/aira-ui/src"` →
    `@source "../packages/aira-ui/src"`; idem tokens → `@source "../packages/aira-design-tokens"`.
  - `apps/web/knip.json`: `ignore` `aira-ui/**` → `packages/aira-ui/**`;
    `aira-design-tokens/**` → `packages/aira-design-tokens/**`.
- **Where:** `apps/web/Dockerfile`, `apps/web/src/index.css`, `apps/web/knip.json`
- **Done when:** nenhum desses arquivos cita `packages/web`.
- **Gate:** `pnpm --filter web build` verde **após** T2.

## T4 — Refs do `apps/docs` (R4) — depende de T1
- **What:** trocar `packages/web` → `apps/web/packages` em:
  - `apps/docs/astro.config.mjs` (2 `path.join` + comentário)
  - `apps/docs/src/styles/global.css` (`@source`)
  - `apps/docs/src/components/ComponentPreview.tsx` (2 globs)
  - `apps/docs/src/components/ComponentStatesPreview.tsx` (2 globs)
  - `apps/docs/src/lib/catalog-discovery.ts` (6 globs)
  - `apps/docs/src/lib/catalog-discovery.test.ts` (chaves de mock)
  Manter a mesma quantidade de `../` (troca pura de segmento).
- **Where:** `apps/docs/**`
- **Done when:** nenhum arquivo de `apps/docs` cita `packages/web`.
- **Gate:** `pnpm --filter docs test` (catalog-discovery) e `pnpm --filter docs build` verdes;
  conferir que a contagem de componentes/patterns descobertos não caiu.

## T5 — CI + docs do projeto (R5) — depende de T1
- **What:**
  - `.github/workflows/ci.yml`: `packages/web/aira-design-tokens/README.md` →
    `apps/web/packages/aira-design-tokens/README.md`.
  - `README.md` (raiz): links `packages/web/aira-ui` / `packages/web/aira-design-tokens` →
    novos paths.
  - `packages/web/README.md` + `packages/web/AGENTS.md`: mover p/ `apps/web/packages/` (ou
    remover se obsoletos — decidir no execute).
- **Where:** `.github/workflows/ci.yml`, `README.md`, `packages/web/README.md`, `packages/web/AGENTS.md`
- **Done when:** CI e README reapontados; conteúdo de doc preservado ou descartado conscientemente.

## T6 — Remover resíduo `packages/web` + `.gitmodules` (R5) — depende de T1,T5
- **What:** após mover ui/tokens/docs, `packages/web/` só conterá `.gitmodules` (+ `.DS_Store`).
  Remover `packages/web/.gitmodules` (vestigial) e a pasta `packages/web` inteira.
- **Where:** `packages/web/`
- **Done when:** `! test -d packages/web`.
- **Gate:** `git status` limpo nesse caminho.

## T7 — Regenerar lockfile + caches (R2) — depende de T2..T6
- **What:** `pnpm install` (regen `pnpm-lock.yaml`); limpar `apps/web/node_modules/.vite`,
  `.turbo` se necessário. Verificar se `apps/web/package-lock.json` (npm, residual) deve ser
  removido — decidir no execute (é artefato de build standalone antigo).
- **Where:** raiz
- **Done when:** lockfile atualizado e versionado; `@aira/*` resolvem via symlink novo.

## T8 — Gate final / verificação completa (R3,R4,R6) — depende de tudo
- **What:** rodar a bateria de aceite da spec.
- **Gate:**
  ```bash
  pnpm --filter web build && pnpm --filter web typecheck && pnpm --filter web lint
  pnpm --filter docs build
  grep -rn "packages/web" apps infra .github pnpm-workspace.yaml README.md \
    | grep -v node_modules || echo "limpo"
  ```
- **Done when:** builds verdes, sem refs funcionais a `packages/web`, app web sobe e renderiza
  com estilos do DS (sem regressão visual de Tailwind).

---

### Notas de execução
- Profile/Node: usar **Node 24 via nvm** (default v16 quebra pnpm — ver memória).
- Commits atômicos; mensagem co-autor conforme convenção do repo (assinar Claude Opus 4.8).
- Não tocar buildspec do CodeBuild aqui (escopo da spec `web-codebuild-context-fix`).

# @aira/docs

Site de documentação do Aira Design System. Astro 6 + React 19 + Tailwind v4, gerando ~81 páginas estáticas a partir do `@aira/ui`.

## Como rodar

### Pré-requisitos
- Node ≥ 20.11
- pnpm ≥ 9
- Estar dentro do monorepo `aira-plataform-develop` com `pnpm install` rodado pelo menos uma vez no root

### Dev server (hot-reload)
```bash
pnpm --filter docs dev
```
Abre em `http://localhost:5811` — se a porta tiver ocupada, sobe em `:5812` automaticamente.

### Build estático (produção)
```bash
pnpm --filter docs build
```
Saída em `apps/docs/dist/`. Deploy em qualquer CDN (S3, Cloudflare Pages, Vercel, GitHub Pages — tudo HTML/CSS/JS puro, zero servidor).

### Preview do build
```bash
pnpm --filter docs preview
```
Sobe o `dist/` em `http://localhost:4321` — útil pra validar o que vai pro deploy.

### Testes
```bash
pnpm --filter docs exec vitest run
```

## Comandos pelo turbo (opcional)

Se quiser usar o pipeline do turbo (a partir do root do monorepo):
```bash
pnpm dev          # roda todos os dev servers (incluindo docs)
pnpm build        # builda tudo
```

## O que tem dentro

```
src/
├── pages/
│   ├── index.astro                      Landing
│   └── docs/
│       ├── index.astro                  Introdução
│       ├── installation.astro
│       ├── components/[id].astro        Rota dinâmica — 1 file gera ~60 HTMLs
│       ├── patterns/[id].astro          Idem para patterns
│       └── tokens/                      colors, typography, spacing, radius, animations
├── components/
│   ├── ComponentPreview.tsx             React island (única hidratação na página)
│   ├── PropsTable.astro / CodeBlock.astro / etc
│   └── tokens/                          Páginas React dos tokens (copia do catalog antigo)
├── layouts/                             BaseLayout + DocsLayout
├── config/navigation.ts                 Grupos da sidebar
├── lib/catalog-discovery.ts             Lê *.meta.ts + *.preview.tsx via import.meta.glob
└── styles/global.css                    Tailwind v4 + tokens
```

## Como adicionar um componente novo

Não precisa mexer nesse projeto. Basta criar dois arquivos co-localizados com o componente em `apps/web/packages/aira-ui/src/components/`:

1. `meu-componente.tsx` — o componente em si
2. `meu-componente.meta.ts` — descrição/props/exemplos (ver `button.meta.ts` como modelo)
3. `meu-componente.preview.tsx` — preview React renderizado dentro da ilha

Na próxima `pnpm --filter docs build`, a página `/docs/components/meu-componente` aparece automaticamente. Auto-discovery via `import.meta.glob` em `src/lib/catalog-discovery.ts`.

Pra ele aparecer no grupo correto da sidebar, adicione uma entrada em `src/config/navigation.ts` no objeto `componentGroups`. Sem entrada, cai no grupo "Other".

## Troubleshooting

**Erro `Cannot find module '@astrojs/internal-helpers/path'`**
`preserveSymlinks: true` no `astro.config.mjs` quebra resolução interna do Astro em pnpm workspace. **Não reative essa flag.** `import.meta.glob` continua funcionando com paths relativos sem ela.

**Preview da ilha sai em branco / serializa `null`**
Funções não atravessam o SSR boundary do Astro. O `ComponentPreview.tsx` recebe `id`/`category` (strings) e faz `import.meta.glob().then()` no `useEffect` para carregar o módulo `*.preview.tsx` no client. Não tente passar a função `preview` direto como prop.

**Build lento na primeira vez (~40s)**
Normal — Vite caches em `node_modules/.vite/` ficam quentes na 2ª rodada (~7s). Não rodar `pnpm clean` se não precisar.

**Port 5811 sempre ocupada**
Outro processo Node pegou. `tasklist //FI "IMAGENAME eq node.exe"` no Windows pra ver quais. Astro cai pra 5812 sozinho de qualquer forma.

## Status

- ✅ Componentes auto-descobertos (66 entries) + 7 patterns
- ✅ Token pages: Colors, Typography, Spacing, Radius, Animations
- ✅ Catalog interno (`apps/web/packages/aira-ui/catalog/`) decomissionado
- ⏭️ MDX guides — não há conteúdo long-form definido ainda
- ⚠️ Standalone `D:\Git\aira-docs` — deletar manualmente quando o lock do Windows liberar

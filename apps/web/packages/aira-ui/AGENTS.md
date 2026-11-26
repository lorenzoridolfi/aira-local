# @aira/ui — Component Library

Biblioteca de 56 componentes UI (shadcn/ui + Radix) extraída do aira2 para consumo por múltiplos projetos.

## Estrutura

```
aira-ui/
├── src/
│   ├── index.ts              # Barrel export de todos os componentes
│   ├── lib/utils.ts          # cn() utility (clsx + tailwind-merge)
│   └── components/           # 52 componentes .tsx
├── package.json              # Exports: ".", "./lib/utils", "./components/*"
└── tsconfig.json
```

## Importação

```tsx
// Componente individual (recomendado — tree-shaking)
import { Button } from "@aira/ui/components/button";
import { Dialog, DialogContent } from "@aira/ui/components/dialog";

// Utility
import { cn } from "@aira/ui/lib/utils";

// Barrel (todos os componentes — usar com cautela)
import { Button, Dialog } from "@aira/ui";
```

## Como integrar em um novo projeto React + Vite + Tailwind v4

### 1. Instalar

```bash
npm install ../aira-ui ../aira-design-tokens
```

Isso cria links locais no `package.json`:
```json
{
  "@aira/ui": "file:../aira-ui",
  "@aira/design-tokens": "file:../aira-design-tokens"
}
```

### 2. Instalar peer dependencies

```bash
npm install react react-dom \
  @radix-ui/react-accordion @radix-ui/react-alert-dialog @radix-ui/react-aspect-ratio \
  @radix-ui/react-avatar @radix-ui/react-checkbox @radix-ui/react-collapsible \
  @radix-ui/react-context-menu @radix-ui/react-dialog @radix-ui/react-dropdown-menu \
  @radix-ui/react-hover-card @radix-ui/react-label @radix-ui/react-menubar \
  @radix-ui/react-navigation-menu @radix-ui/react-popover @radix-ui/react-progress \
  @radix-ui/react-radio-group @radix-ui/react-scroll-area @radix-ui/react-select \
  @radix-ui/react-separator @radix-ui/react-slider @radix-ui/react-slot \
  @radix-ui/react-switch @radix-ui/react-tabs @radix-ui/react-toggle \
  @radix-ui/react-toggle-group @radix-ui/react-tooltip @radix-ui/react-visually-hidden \
  class-variance-authority clsx lucide-react tailwind-merge \
  cmdk embla-carousel-react input-otp motion react-day-picker \
  react-hook-form react-resizable-panels recharts sonner vaul
```

### 3. Configurar `vite.config.ts`

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    preserveSymlinks: true,
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
    ],
  },
  server: {
    fs: { allow: ['..'] },
  },
});
```

**Pontos críticos:**
- `preserveSymlinks: true` — evita React duplicado via symlink
- `optimizeDeps.include` — força pré-bundle do React (evita CJS/ESM mismatch)
- `server.fs.allow: ['..']` — permite Vite ler arquivos do `@aira/ui` fora da raiz

### 4. Configurar `tsconfig.json`

```json
{
  "compilerOptions": {
    "preserveSymlinks": true,
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"],
      "@aira/ui/components/*": ["./node_modules/@aira/ui/src/components/*"],
      "@aira/ui/lib/*": ["./node_modules/@aira/ui/src/lib/*"]
    }
  }
}
```

### 5. Configurar CSS (Tailwind v4)

No arquivo CSS principal do projeto (ordem importa — preset de tokens ANTES do
core do Tailwind para o `@theme` ser aplicado):

```css
/* 1. Preset de tokens (fonts, variáveis OKLCH, keyframes) */
@import "@aira/design-tokens/tailwind-preset.css";

/* 2. Tailwind core */
@import "tailwindcss";

/* 3. Scanner: aponta para o SRC REAL do aira-ui em disco.
      NÃO apontar para node_modules/@aira/ui — em setups com npm install file:
      o node_modules vira junction/symlink, e no Windows o scanner oxide do
      Tailwind v4 NÃO atravessa junctions. Resultado: UI fica sem classes.
      Contar pastas de src/index.css até o submodule em disco. */
@source "../../../MJV-design-system/aira-ui/src";
@source "../../../MJV-design-system/aira-design-tokens";

/* 4. Regras globais — SEMPRE dentro de @layer base.
      Fora de @layer, regras unlayered vencem qualquer @layer (inclusive
      @layer utilities) e quebram utilities de border-color como
      data-[state=active]:border-primary, border-accent, etc. */
@layer base {
  :where(*, ::before, ::after) { border-color: var(--border); }
}
```

**Regra crítica do `@source` no Windows:** o scanner oxide do Tailwind v4 não
atravessa junctions/symlinks. Se o consumidor instalou o DS via
`npm install file:../MJV-design-system/aira-ui`, o `node_modules/@aira/ui`
é junction — apontar `@source` para lá faz o scanner não achar nenhuma classe.
Apontar para o path real resolve.

Para projetos dentro de worktrees git (`.worktrees/feature-x/app/`), adicionar
um segundo par de `@source` com mais níveis de `../` (worktrees aninhadas
têm 5 níveis até o irmão `MJV-design-system/`). Tailwind v4 ignora
silenciosamente paths inexistentes, então manter ambos é seguro:

```css
@source "../../../MJV-design-system/aira-ui/src";
@source "../../../MJV-design-system/aira-design-tokens";
@source "../../../../../MJV-design-system/aira-ui/src";
@source "../../../../../MJV-design-system/aira-design-tokens";
```

### 6. Design Tokens (opcional)

O pacote `@aira/design-tokens` expõe:
- `tokens.json` — tokens brutos (cores OKLCH, tipografia, spacing, radius)
- `css/variables.css` — CSS custom properties
- `css/base.css` — estilos base
- `css/components.css` — estilos de componentes
- `tailwind-preset.css` — preset Tailwind completo

## Regras para modificar componentes

- Editar APENAS em `aira-ui/src/components/` — nunca duplicar no projeto consumidor
- `aira-ui` NÃO deve ter `node_modules` próprio — o projeto consumidor provê todas as deps
- Após editar um componente, o HMR do Vite atualiza automaticamente nos projetos consumidores
- Componentes que dependem de contexto específico do app (ex: `sonner.tsx` com ThemeProvider) devem ficar no projeto consumidor, não aqui

## Catálogo: convenção de co-localização

Toda adição ou alteração de componente deve atualizar **três arquivos no mesmo commit**:

```
src/components/<name>.tsx           # o componente em si
src/components/<name>.preview.tsx   # default export: ({ size? }) => ReactNode (CatalogPreview)
src/components/<name>.meta.ts       # default export: CatalogMeta (de @aira/ui/lib/catalog-meta)
```

Patterns seguem a mesma convenção em `src/patterns/`. Tokens (colors, typography, spacing, radius, animations) têm template próprio em `catalog/pages/tokens/` — não passam por essa convenção.

O catálogo descobre os pares automaticamente via `import.meta.glob` em `catalog/lib/discover.ts`. Não há registro central — o que está co-localizado **é** o que aparece no sidebar.

Regras:

- Adicionar componente novo → criar os 3 arquivos juntos
- Renomear componente → renomear os 3 arquivos juntos
- Mudar API (variants/sizes/props) → atualizar `meta.props`, `meta.examples` e o `preview.tsx`
- Remover componente → remover os 3 arquivos juntos
- Pra componentes que ainda não têm exemplos canônicos, marque `incomplete: true` no meta — o catálogo pode renderizar um chip "needs examples"

## Projetos que consomem @aira/ui

| Projeto | Local |
|---------|-------|
| aira2 | `D:\Git\aira2` |

## Decisões de Design — Componentes

### Sidebar (`sidebar.tsx`)

- **Borda lateral (estado expandido):** O container usa `border-r border-border` explicitamente na variante padrão (não-floating, não-inset). Sem o `border-border` explícito o Tailwind pode não herdar corretamente a cor do token `--border`. Quando colapsado, a borda é removida via `globals.css` com `[data-state="collapsed"] [data-slot="sidebar-container"] { border: none !important }`.

### Button (`button.tsx`) — estado disabled

- **Padrão unificado:** todos os variants usam `bg-muted text-muted-foreground/50 opacity-100` no estado disabled, aplicado na classe base do CVA (`button.tsx:26`). O fundo `--muted` neutro + texto `--muted-foreground` a 50% garante contraste suficiente para leitura, com `opacity-100` mantendo o bg visível (opacity abaixo de 100% tornaria o bg quase transparente).
- Também desativado: `pointer-events-none`, `cursor-not-allowed`.
- Fonte de verdade: o produto `new-ux-ui` consome o Button sem override, então o visual produzido pelo DS É o visual do disabled.
- **Não confundir com** `input:disabled` / `textarea:disabled` do preset (`aira-design-tokens/tailwind-preset.css:285-288`), que usam `opacity: 0.5` puro — comportamento intencional para inputs, não para buttons.

### ScrollArea (`scroll-area.tsx`)

- **Thumb:** invisível por padrão (`bg-accent/0`), aparece em `accent/30` ao hover com `transition-colors`. Não usar `bg-border` — o thumb deve seguir o token `--accent`.

```tsx
// Correto
className="bg-accent/0 hover:bg-accent/30 relative flex-1 rounded-full transition-colors"
```

### Scrollbar nativo (utilitário `scrollbar-hover`)

Para `div` com `overflow-y-auto` que precisam do mesmo padrão visual do ScrollArea, usar a classe `scrollbar-hover` definida no `globals.css` do projeto consumidor:

```css
.scrollbar-hover {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
  transition: scrollbar-color 0.2s;
}
.scrollbar-hover:hover {
  scrollbar-color: oklch(from var(--accent) l c h / 0.3) transparent;
}
/* + pseudo-elementos ::-webkit-scrollbar-* para Chrome/Safari */
```

---

## Troubleshooting

| Problema | Solução |
|----------|---------|
| Tela branca | Verificar: (1) symlink em `node_modules/@aira/ui`, (2) `aira-ui` sem `node_modules` próprio, (3) rodar `npm install` no consumidor |
| React duplicado / hooks crash | `preserveSymlinks: true` no vite.config + tsconfig. Deletar `aira-ui/node_modules` se existir |
| Classes Tailwind não aplicam | Adicionar `@source "../../node_modules/@aira/ui/src/components"` no CSS |
| Erro de tipo em componente | Conferir que peer deps estão instaladas no projeto consumidor |
| `ResizablePanelGroup` undefined / "type is invalid" | Conflito de versão do `react-resizable-panels`: `aira-ui/node_modules` pode ter v4 (exports `Group`) enquanto o consumidor usa v2 (exports `PanelGroup`). Fix: adicionar alias no `vite.config.ts` do consumidor forçando a versão local: `'react-resizable-panels': path.resolve(__dirname, './node_modules/react-resizable-panels')` |
| Cor da borda do Sidebar errada | Adicionar `border-border` explícito na classe do `sidebar-container` — `border-r` sozinho pode não herdar o token correto |

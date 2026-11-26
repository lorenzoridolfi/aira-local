# @aira/design-tokens

Design tokens canônicos do **Aira 2.0** — cores OKLCH, tipografia, espaçamento, border-radius, animações e assets de marca.

Fonte única de verdade visual para qualquer projeto do ecossistema Aira.

> **Tabelas auto-geradas.** As tabelas de cores, tipografia, espaçamento, radius e animações deste README são geradas a partir de `css/variables.css` (valores em runtime) + `tokens.json` (metadata). Edite as **fontes**, depois rode `pnpm gen:docs` (ou `pnpm --filter @aira/design-tokens gen:docs` na raiz do monorepo). Não edite o conteúdo entre `<!-- gen:*:start -->` e `<!-- gen:*:end -->` à mão — será sobrescrito.

### Automação

- **`pnpm gen:docs`** — regenera as 12 tabelas marcadas neste README a partir de `variables.css` + `tokens.json`.
- **`pnpm gen:tokens-changelog [rev]`** — compara o estado atual com `HEAD` (ou um tag/commit específico) e escreve uma seção `[unreleased]` em `CHANGELOG.tokens.md` listando tokens adicionados/removidos/modificados. A seção é idempotente — re-execute para iterar; renomeie manualmente para `vX.Y.Z — YYYY-MM-DD` ao publicar.
- **Pre-commit hook** (`.githooks/pre-commit`, ativado pelo `prepare` na raiz do monorepo): quando você commita uma alteração em `variables.css` ou `tokens.json`, o hook roda `gen:docs` e re-stagia o README automaticamente.
- **CI check** (`.github/workflows/ci.yml`, step *Design tokens docs in sync*): roda `gen:docs` no PR e falha se o README estiver fora de sincronia.

## Arquitetura

O Aira usa **shadcn/ui como framework base** e **Tailwind CSS v4 como complemento**. Os dois trabalham juntos — não são alternativas.

```
shadcn/ui (convenção de tokens + componentes CVA)
  └── Tailwind CSS v4 (utilitários + color-mix())
        └── CSS Variables OKLCH (este package)
```

### Pipeline de tokens

```
CSS Variables (OKLCH)     ← :root e .dark definem os valores
  → @theme inline         ← expõe vars para o Tailwind v4 sem wrapper
    → color-mix()         ← Tailwind gera bg-primary/10, bg-accent/20 etc.
      → Classes utilitárias  ← bg-primary, text-foreground, border-border
        → shadcn/ui CVA      ← componentes tipados com variantes
          → cn()             ← clsx + tailwind-merge resolve conflitos
```

**Por que `@theme inline` sem wrapper?** Tailwind v4 usa `color-mix(in oklch, var(--color-primary) 10%, transparent)` para gerar opacidade. Se o valor tivesse wrapper `oklch()`, o `color-mix()` quebraria. O `@theme inline` passa `var(--primary)` direto — que já contém o valor OKLCH completo.

## Estrutura

```
aira-design-tokens/
├── tokens.json              # W3C Design Tokens (source of truth)
├── tailwind-preset.css      # Drop-in para shadcn/ui + Tailwind v4
├── css/
│   ├── variables.css        # CSS custom properties standalone (todos os tokens)
│   ├── base.css             # Tipografia + reset em CSS puro (sem @apply)
│   └── components.css       # Classes .btn, .tab-aira etc. em CSS puro
├── assets/
│   ├── aira-icon.svg        # Estrela/asterisco rosa
│   └── aira-logo-full.svg   # Logo "AIRA" completo
├── package.json
└── README.md
```

## Uso

### shadcn/ui + Tailwind CSS v4 (recomendado)

No `globals.css` do projeto:

```css
@import "@aira/design-tokens/tailwind-preset.css";
@import "tailwindcss";
```

O preset inclui tudo:

- Google Fonts (DM Sans + Inter)
- `@theme` com fonts e animações (shimmer, shine-border)
- CSS variables OKLCH (`:root` + `.dark`) — todos os 115+ tokens
- `@theme inline` para Tailwind color-mix() funcionar
- Typography base (h1–h4, p, labels, .text-sm, .text-caption, .text-tiny)
- Disabled states, focus rings
- Classes de componente (`.btn`, `.tab-aira`, `.aira-card-interactive`)

### CSS puro (sem Tailwind, sem shadcn)

```css
@import "@aira/design-tokens/css/variables.css";
@import "@aira/design-tokens/css/base.css";
@import "@aira/design-tokens/css/components.css";
```

| Arquivo | O que fornece |
|---------|--------------|
| `variables.css` | Todos os CSS custom properties (cores, radius, fonts, escala tipográfica) |
| `base.css` | Tipografia aplicada (h1-h3 DM Sans, body Inter), focus rings, disabled states |
| `components.css` | Classes `.btn`, `.btn-secondary`, `.tab-aira`, `.aira-card-interactive` |

Requer Google Fonts no HTML:
```html
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
```

Os arquivos `base.css` e `components.css` usam `color-mix(in oklch, ...)` para opacidade — funciona em todos os browsers modernos sem Tailwind.

### Programático (JS/TS)

```ts
import tokens from "@aira/design-tokens/tokens.json";

// tokens.color.light.primary.$value → "oklch(62.35% 0.200 296.5)"
// tokens.typography.fontSize.h1.$value → "48px"
// tokens.spacing["4"].$value → "16px"
```

## Paleta de cores

Todas as cores usam **OKLCH** — espaço perceptualmente uniforme que garante que `color-mix()` produza transparências corretas (`bg-primary/10`, `bg-accent/20`).

### Semânticas

> Tabela gerada automaticamente a partir de `css/variables.css`. Edite o CSS, não o markdown — depois rode `pnpm --filter @aira/design-tokens gen:docs` (ou `pnpm gen:docs` se estiver no package).

<!-- gen:colors:semantic:start -->
| Token | Light | Dark | Description |
| --- | --- | --- | --- |
| `--background` | `oklch(98.5% 0.006 264.5)` | `oklch(13.0% 0.010 264.4)` | Slate-50 |
| `--foreground` | `oklch(34.0% 0.013 264.4)` | `oklch(98.5% 0 0)` | Zinc-700 |
| `--card` | `oklch(100% 0 0 / 0.3)` | `oklch(21% 0.006 285.885 / 0.3)` | White @ 30% alpha — surfaces suaves sobre background |
| `--card-foreground` | `oklch(34.0% 0.013 264.4)` | `oklch(98.5% 0 0)` | Zinc-700 |
| `--popover` | `oklch(100% 0 0)` | `oklch(13.0% 0.010 264.4)` | White |
| `--popover-foreground` | `oklch(34.0% 0.013 264.4)` | `oklch(98.5% 0 0)` | Zinc-700 |
| `--primary` | `oklch(62.35% 0.200 296.5)` | `oklch(62.35% 0.200 296.5)` _(same)_ | Violet-500 |
| `--primary-foreground` | `oklch(100% 0 0)` | `oklch(100% 0 0)` _(same)_ | White |
| `--primary-hover` | `oklch(56% 0.205 296.5)` | `oklch(70% 0.180 296.5)` | Violet-600 — darker shade for hover state |
| `--secondary` | `oklch(61.8% 0.208 268.3)` | `oklch(100% 0.18 264.4)` | Indigo-500 |
| `--secondary-foreground` | `oklch(42.0% 0.020 264.0)` | `oklch(82% 0.012 264.4)` | Slate-600/700 midpoint |
| `--muted` | `oklch(92.2% 0 0 / 0.8)` | `oklch(26.9% 0 0 / 0.6)` | Indigo-50 / Slate-100 |
| `--muted-foreground` | `oklch(55.6% 0 0)` | `oklch(70.8% 0 0)` | Slate-500 |
| `--accent` | `oklch(61.8% 0.208 268.3)` | `oklch(75% 0.22 268.3)` | Indigo-500 (same light & dark) |
| `--accent-foreground` | `oklch(30.5% 0.105 268.3)` | `oklch(98.5% 0.010 264.4)` | Indigo-900 |
| `--destructive` | `oklch(52.8% 0.211 27.3)` | `oklch(68.2% 0.211 27.3)` | Red-600 |
| `--destructive-foreground` | `oklch(100% 0 0)` | `oklch(98.5% 0 0)` | White |
| `--success` | `oklch(51.8% 0.155 155.0)` | `oklch(64.5% 0.155 155.0)` | Green-700 |
| `--success-foreground` | `oklch(100% 0 0)` | `oklch(13.0% 0.010 264.4)` | White |
| `--warning` | `oklch(76.5% 0.170 70.0)` | `oklch(81.0% 0.160 90.0)` | Amber-500 |
| `--warning-foreground` | `oklch(55.5% 0.144 66.5)` | `oklch(22.0% 0.050 70.0)` | Amber-700 |
| `--info` | `oklch(61.8% 0.208 268.3)` | `oklch(65.0% 0.208 268.3)` | Indigo-500 |
| `--info-foreground` | `oklch(100% 0 0)` | `oklch(13.0% 0.010 264.4)` | White |
| `--border` | `oklch(94.8% 0.030 264.0)` | `oklch(27% 0.006 264.4)` | Indigo-100 |
| `--input` | `oklch(90.5% 0.010 264.0)` | `oklch(42% 0.012 264.4)` | Slate-200 |
| `--ring` | `oklch(61.8% 0.208 268.3)` | `oklch(61.8% 0.208 268.3)` _(same)_ | Indigo-500 |
| `--shimmer-highlight` | `oklch(100% 0 0 / 0.7)` | `oklch(100% 0 0 / 0.08)` | White 70% |
<!-- gen:colors:semantic:end -->

#### Notas de implementação

- `--secondary` no dark vai a `oklch(100% 0.18 264.4)` (L=100% saturado). Não é a cor final do chip — é o reservatório que `color-mix(... 10%, transparent)` precisa para gerar `bg-secondary/10` visível.
- `--accent` no dark é **mais claro** que no light (`75%` vs `61.8%`) para que `bg-accent/10` e `/20` (hovers) tenham contraste.
- `--input` no dark foi clareado para `oklch(42%)` (era 22.8%, invisível contra `--background`).

### Status / Source

<!-- gen:colors:source:start -->
| Token | Light | Dark | Description |
| --- | --- | --- | --- |
| `--source-news` | `oklch(52.8% 0.211 27.3)` | `oklch(68.2% 0.211 27.3)` | Red-600 |
| `--source-social` | `oklch(55.0% 0.180 250.0)` | `oklch(62.0% 0.170 250.0)` | Blue-600 |
| `--source-research` | `oklch(61.8% 0.208 268.3)` | `oklch(65.0% 0.208 268.3)` | Indigo-500 |
| `--source-tech` | `oklch(51.8% 0.155 155.0)` | `oklch(64.5% 0.155 155.0)` | Green-700 |
| `--source-analytics` | `oklch(62.5% 0.200 290.0)` | `oklch(66.0% 0.200 290.0)` | Violet-500 |
<!-- gen:colors:source:end -->

### Charts

<!-- gen:colors:chart:start -->
| Token | Light | Dark |
| --- | --- | --- |
| `--chart-1` | `oklch(65.0% 0.180 42.0)` | `oklch(57.0% 0.170 250.0)` |
| `--chart-2` | `oklch(58.0% 0.120 175.0)` | `oklch(62.0% 0.120 162.0)` |
| `--chart-3` | `oklch(40.0% 0.070 203.0)` | `oklch(68.0% 0.160 55.0)` |
| `--chart-4` | `oklch(75.0% 0.130 80.0)` | `oklch(65.0% 0.150 295.0)` |
| `--chart-5` | `oklch(72.0% 0.165 55.0)` | `oklch(60.0% 0.175 350.0)` |
<!-- gen:colors:chart:end -->

### Sidebar

<!-- gen:colors:sidebar:start -->
| Token | Light | Dark |
| --- | --- | --- |
| `--sidebar-foreground` | `oklch(34.0% 0.013 264.4)` | `oklch(98.5% 0 0)` |
| `--sidebar-primary` | `oklch(62.35% 0.200 296.5)` | `oklch(62.35% 0.200 296.5)` |
| `--sidebar-primary-foreground` | `oklch(100% 0 0)` | `oklch(98.5% 0 0)` |
| `--sidebar-accent` | `oklch(61.8% 0.208 268.3 / 0.1)` | `oklch(61.8% 0.208 268.3 / 0.1)` |
| `--sidebar-accent-foreground` | `oklch(34.0% 0.013 264.4)` | `oklch(98.5% 0 0)` |
| `--sidebar-border` | `oklch(94.8% 0.030 264.0)` | `oklch(22.8% 0.006 264.4)` |
| `--sidebar-ring` | `oklch(62.35% 0.200 296.5)` | `oklch(62.35% 0.200 296.5)` |
<!-- gen:colors:sidebar:end -->

### Brand

<!-- gen:colors:brand:start -->
| Token | Value | Description |
| --- | --- | --- |
| `--aira-pink` | `#ED6BFF` | Aira logo/icon star color |
| `indigo` | `#6366f1` | Space color |
| `violet` | `#8b5cf6` | Space color |
| `purple` | `#a855f7` | Space color |
| `fuchsia` | `#d946ef` | Space color |
| `pink` | `#ec4899` | Space color |
| `rose` | `#f43f5e` | Space color |
| `red` | `#ef4444` | Space color |
| `orange` | `#f97316` | Space color |
| `yellow` | `#eab308` | Space color |
| `lime` | `#84cc16` | Space color |
| `green` | `#22c55e` | Space color |
| `teal` | `#14b8a6` | Space color |
| `cyan` | `#06b6d4` | Space color |
| `blue` | `#3b82f6` | Space color |
| `slate` | `#6474a4` | Space color |
| `stone` | `#78716c` | Space color |
<!-- gen:colors:brand:end -->

A cor `--aira-pink` é fixa — não muda com tema. As `space-colors` (`indigo`, `violet`, `purple`, …) são paleta predefinida usada na customização de espaços.

### Regra de opacidade light vs dark

O secondary e accent mudam entre modos. Para compensar contraste:

```css
/* Light: 10% sobre branco = sutil */
/* Dark:  20-30% sobre escuro = visível */
hover:bg-accent/10 dark:hover:bg-accent/20
bg-secondary/10 dark:bg-secondary/30
```

## Tipografia

### Fontes

<!-- gen:typography:family:start -->
| Family | Value | Use |
| --- | --- | --- |
| `heading` | `'DM Sans', sans-serif` | h1-h3 headings |
| `body` | `'Inter', sans-serif` | h4, p, buttons, labels, inputs |
| `mono` | `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace` | code, tabular numbers, terminal output — system stack (no custom load) |
<!-- gen:typography:family:end -->

### Escala

<!-- gen:typography:scale:start -->
| Token | Size | Use |
| --- | --- | --- |
| `--text-h1` | 48px | Title (DM Sans 600) |
| `--text-h2` | 30px | Section title (DM Sans 600) |
| `--text-h3` | 24px | Subtitle (DM Sans 600) |
| `--text-h4` | 20px | Card title (Inter 600) |
| `--text-h5` | 18px | Modal/feature title (Inter 600) |
| `--text-h6` | 14px | Section title in cards (Inter 600) |
| `--text-body` | 16px | Default body text (Inter 400) |
| `--text-small` | 14px | Buttons, labels (Inter 500) |
| `--text-caption` | 12px | Annotations (Inter 400) |
| `--text-tiny` | 10px | Micro text (Inter 500, 0.05em) |
<!-- gen:typography:scale:end -->

### Line height

<!-- gen:typography:lineheight:start -->
| Token | Value | Use |
| --- | --- | --- |
| `tight` | 1.2 | h1-h2 |
| `snug` | 1.3 | h3 |
| `normal` | 1.4 | h4, caption |
| `relaxed` | 1.6 | body text |
<!-- gen:typography:lineheight:end -->

### Letter spacing

<!-- gen:typography:letterspacing:start -->
| Token | Value | Use |
| --- | --- | --- |
| `heading` | `-0.02em` | h1-h3 |
| `subhead` | `-0.01em` | h4 |
| `tiny` | `0.05em` | 10px micro text |
<!-- gen:typography:letterspacing:end -->

### Regras de aplicação

O `tailwind-preset.css` e o `css/base.css` aplicam essas regras automaticamente:

```css
/* Headings: DM Sans, weight 600, letter-spacing tight */
h1, h2, h3 { font-family: var(--font-dm-sans); font-weight: 600; }

/* Interface: Inter para TODO o resto */
h4, p, span, div, li, a, button, input, label, small {
  font-family: var(--font-inter);
}

/* Classes utilitárias de tamanho */
.text-sm, button, input, label { font-size: var(--text-small); font-weight: 500; }
.text-caption, small, .text-xs { font-size: var(--text-caption); }
.text-tiny { font-size: var(--text-tiny); letter-spacing: 0.05em; }
```

## Espaçamento

Grid base de **4px**. Valores permitidos:

<!-- gen:spacing:start -->
| Step | Pixels | Tailwind |
| --- | --- | --- |
| 1 | 4px | `p-1` `gap-1` |
| 2 | 8px | `p-2` `gap-2` |
| 3 | 12px | `p-3` `gap-3` |
| 4 | 16px | `p-4` `gap-4` |
| 6 | 24px | `p-6` `gap-6` |
| 8 | 32px | `p-8` `gap-8` |
| 1.5 | 6px | `p-1.5` `gap-1.5` |
<!-- gen:spacing:end -->

### Ritmo vertical

```
space-y-2 → dentro de grupos (label + input)
space-y-4 → entre campos de form
space-y-6 → entre seções de form
gap-4     → entre cards em grid
```

## Border radius

<!-- gen:radius:start -->
| Token | Value | Use |
| --- | --- | --- |
| `--radius` | `0.375rem` | 6px — Default |
| `--radius-xl` | `1.5rem` | 24px — Modals, alert dialogs |
| `--radius-lg` | `1rem` | 16px — Cards, sheets, sections |
| `--radius-md` | `0.75rem` | 12px — Popovers, dropdowns |
| `--radius-button-md` | `0.5rem` | 8px — Default buttons, inputs |
| `--radius-button-sm` | `0.375rem` | 6px — Small buttons |
| `--radius-button-xs` | `0.25rem` | 4px — Extra small buttons |
| `--radius-xs` | `0.25rem` | 4px — Checkboxes, Tooltips |
| `--radius-xxs` | `0.125rem` | 2px — Focus rings |
| `--radius-full` | `9999px` | Pill — Avatars, badges |
| `--radius-nested` | `calc(var(--radius-lg) - 4px)` |  |
<!-- gen:radius:end -->

## Sombras

**Design flat.** Não usar sombras em cards, botões ou ícones.

Elevação é comunicada via:
- `border border-border` (separação)
- `bg-accent/10` no hover (interatividade)
- Opacidade diferenciada light/dark

## Animações

### Durações de transição

<!-- gen:animations:transition:start -->
| Speed | Duration | Use |
| --- | --- | --- |
| fast | 200ms | Quick state changes |
| default | 300ms | Standard transitions |
| slow | 500ms | Longer animations |
<!-- gen:animations:transition:end -->

### `--animate-*` utilities (Tailwind v4 `@theme`)

Declaradas no `tailwind-preset.css` dentro de `@theme {}`. Tailwind v4 gera
as utilities `animate-*` automaticamente:

| Token | Duração | Utility | Uso |
|-------|---------|---------|-----|
| `--animate-shimmer` | 1.8s | `animate-shimmer` | Skeleton loaders (slide horizontal) |
| `--animate-shimmer-text` | 1.5s | `animate-shimmer-text` | Texto com gradiente correndo |
| `--animate-shine-border` | `var(--duration)` | `animate-shine-border` | Border com brilho passando |
| `--animate-fade-in` | 0.4s | `animate-fade-in` | Entrada de elementos (opacity + translateY 8px) |
| `--animate-pulse-glow` | 2s | `animate-pulse-glow` | Box-shadow oscilando entre 0 e 20px4px de primary @ 15-30% |

`animate-fade-in` e `animate-pulse-glow` foram absorvidos do consumidor
new-ux-ui (audit 2026-04-24, D4) — antes cada projeto redefinia
localmente.

## Scrollbar global

O preset declara estilos webkit dentro de `@layer base`:

```css
::-webkit-scrollbar        { width: 6px; height: 6px; }
::-webkit-scrollbar-track  { background: transparent; }
::-webkit-scrollbar-thumb  { background: var(--border); border-radius: 3px; }
::-webkit-scrollbar-thumb:hover { background: var(--muted-foreground); }
```

Barra fina, neutra, com hover ganhando contraste via `--muted-foreground`.
Funciona em ambos os modes via tokens. Firefox usa `scrollbar-width` e o
default neutro do DS é suficiente; consumidor pode override via classe
custom (`scrollbar-hover`) no escopo local quando precisar.

Adicionado em audit 2026-04-24, D9 — antes cada consumidor redefinia.

## Dark mode

Implementado via classe `.dark` no `<html>`. Todas as CSS variables são redefinidas no bloco `.dark { }`.

Tokens que **não mudam** entre modos:
- `--primary` (Violet-500)
- `--ring` (Indigo-500)
- `--aira-pink` (#ED6BFF, brand)
- `--radius-*` (geometria)
- `--text-*` (escala tipográfica)
- `--font-dm-sans`, `--font-inter`

### Tokens propositalmente "estranhos" no dark

Três tokens foram intencionalmente ajustados (audit 2026-04-24, D1) para
resolver problemas de visibilidade no dark mode quando usados com opacity:

- **`--input`** vai de `oklch(22.8%)` → `oklch(42%)` no dark — antes o
  L=22.8% ficava quase preto contra `--background` `oklch(13%)`, deixando
  bordas e `dark:bg-input/30` invisíveis.
- **`--secondary`** vai de `oklch(22.8%)` → `oklch(100% 0.18 264.4)` no
  dark. O L=100% saturado parece estranho mas é o reservatório que
  `color-mix(... 10%, transparent)` precisa para gerar chip visível em
  `bg-secondary/10`. Não é a cor final dos chips.
- **`--accent`** vai de `oklch(61.8%)` → `oklch(75% 0.22 268.3)` no dark
  — o accent precisa ser MAIS claro no dark para `bg-accent/10` e `/20`
  (hovers) terem contraste suficiente.

Light mode mantém valores "normais" — esses ajustes só afetam visualizações dark.

## Logo e marca

### Assets SVG

| Arquivo | Dimensão | Uso |
|---------|----------|-----|
| `assets/aira-icon.svg` | 24×26 viewBox | Favicon, ícone de app, ícone sidebar |
| `assets/aira-logo-full.svg` | 63.85×24 viewBox | Header, splash, login |

### Regras visuais

- **Estrela:** sempre `#ED6BFF` — não varia com tema
- **Texto "AIRA":** usa `currentColor` — adapta automaticamente a light/dark
- **Hover interativo:** `opacity: 0.7` → `opacity: 0.5` no active
- **Tamanho mínimo:** ícone 24px, logo completo 32px de altura

### Uso em React

Este package distribui os assets SVG (`assets/aira-icon.svg`,
`assets/aira-logo-full.svg`) — não inclui um componente React. O
componente `AiraLogo` vive em cada consumidor (ex: aira2 e new-ux-ui).

Há uma proposta pendente para promover o `AiraLogo` para `@aira/ui`
(decisão pendente do owner — envolve resolver branding entre AIRA
produto e MJV company).

Até lá, importar o asset diretamente:

```tsx
import airaIcon from "@aira/design-tokens/assets/aira-icon.svg";
import airaLogoFull from "@aira/design-tokens/assets/aira-logo-full.svg";

<img src={airaIcon} alt="Aira" className="h-6 w-6" />
<img src={airaLogoFull} alt="Aira" className="h-8 w-auto" />
```

Ou copiar para o projeto consumidor um componente React que renderize o
SVG inline (permite usar `currentColor` no texto e `fill` fixo para a
estrela `#ED6BFF`).

## Stack de referência

| Camada | Tecnologia | Papel |
|--------|-----------|-------|
| **Base** | **shadcn/ui** (Radix UI) | Componentes acessíveis, convenção de tokens |
| Complemento | Tailwind CSS v4.2+ (`@tailwindcss/vite`) | Utilitários, color-mix(), responsividade |
| Variantes | class-variance-authority (CVA) | Tipagem de variantes de componentes |
| Class merge | `cn()` = clsx + tailwind-merge | Resolve conflitos de classes |
| Forms | react-hook-form + zod | Validação tipada |
| Icons | lucide-react | Iconografia |
| Toasts | sonner | Feedback temporal |
| Animations | motion (framer-motion) | Animações complexas |

## Adicionando componentes novos (shadcn/ui)

O Aira usa [shadcn/ui](https://ui.shadcn.com) como base de componentes. Não é uma dependência npm — são arquivos copiados para `src/components/ui/` que você customiza livremente.

### Instalar componente existente no shadcn

```bash
npx shadcn@latest add <componente>

# Exemplos:
npx shadcn@latest add combobox
npx shadcn@latest add date-picker
```

O CLI respeita o `components.json` do projeto. Após instalar, verificar que cores usam tokens semânticos e testar dark mode.

### Catálogo completo

https://ui.shadcn.com/docs/components

### Decisão: shadcn vs criar do zero

```
Componente genérico (select, dialog, tabs)?
  → shadcn: npx shadcn@latest add <nome>

Componente de negócio (RadarCard, ChatMessage)?
  → Criar em src/features/<feature>/components/
  → Compor usando primitivos shadcn (Card, Badge, Button, etc.)

Extensão de variante existente?
  → Adicionar no CVA do componente (não criar wrapper)
```

### Helper `cn()`

```tsx
import { cn } from "@/lib/utils";
// cn = clsx + tailwind-merge — resolve conflitos de classes automaticamente
<div className={cn("p-4 bg-card", isActive && "bg-primary/10", className)} />
```

## Regras obrigatórias

1. **Hierarquia:** shadcn/ui é o framework base, Tailwind complementa. Ambos juntos.
2. **Cores:** SEMPRE tokens semânticos (`bg-primary`), NUNCA Tailwind direto (`bg-violet-500`) ou hex inline
3. **Tipografia:** DM Sans para h1–h3, Inter para tudo mais. Usar escala `--text-*`
4. **Espaçamento:** múltiplos de 4px apenas
5. **Radius:** tokens `--radius-*`, nunca valores arbitrários
6. **Sombras:** não usar — elevação via bordas + opacidade
7. **Opacidade:** diferenciar light/dark (`/10` light, `/20` dark)
8. **Componentes:** verificar shadcn/ui primeiro, depois compor com primitivos existentes, só criar do zero em último caso
9. **OKLCH:** sem wrapper `hsl()` — `@theme inline` passa `var(--token)` direto

## Claude Skill

Este package tem uma [skill associada](D:\Git\SkillAgent\skills\frontend\aira-design-system\SKILL.md) que o Claude auto-detecta ao trabalhar com UI Aira.

Há também um [guardian](D:\Git\SkillAgent\skills\frontend\design-system-guardian\SKILL.md) que pergunta se alterações em tokens devem ser propagadas para este package.

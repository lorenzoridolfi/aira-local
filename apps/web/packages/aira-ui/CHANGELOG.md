# @aira/ui — Changelog

Histórico de mudanças relevantes do design system. Releases que quebram contrato (renames, props removidas, comportamento divergente) recebem **BREAKING** no título e linka pro `MIGRATION.md`.

## 2.4.0 — 2026-05-08

### Adicionado — primitivos novos + variantes para padrões reusados em `new-ux-ui`

Auditoria do `new-ux-ui` levantou padrões inline duplicados que mereciam virar primitivo do DS. 4 componentes novos + 7 expansões de API (todos não-breaking).

#### Componentes novos

- **`SectionCard`** (`section-card.tsx`) — Card "flat" (sem `CardHeader`/`CardContent`) com title + icon + children. Substitui o `ChartCard` que vivia em `new-ux-ui/src/features/research/components/`. 11 callers (DimensionChart, DemograficosBlock, AdminDashboard).
- **`FeedCard`** (`feed-card.tsx`) — Card clicável com title + subtitle (ReactNode livre) + lista de items + "Ver tudo" no hover. Variantes `stacked`/`inline`. Substitui `MiniFeedCard`. Subtitle é livre — caller passa `<span className={toneText.X}>` para coloração de status (mantém DS independente de tone-class do projeto).
- **`FilterToolbar`** (`filter-toolbar.tsx`) — Search + clear automático + slot `actions` para botões/view toggles. Substitui `SyntheticUsersFilters`. 3 callers (PersonasStep, HomeQualiView, HomePersonasView).
- **`LabeledProgress`** (`labeled-progress.tsx`) — Header (label + meta) + Progress. Props `labelClassName`/`metaClassName` para customizar tipografia. Substitui ~5 ocorrências inline (`TenantStoragePanel`, `TenantTokensPanel` main bar + 3 breakdown bars).

#### Heading — variantes h5/h6

`Heading` ganha variantes para cobrir os tamanhos mais usados em chrome de aplicação:
- `h5` — 18px font-semibold (modal/feature titles).
- `h6` — 14px font-semibold (section titles em cards/painéis).

Diferente de h1-h4, h5/h6 **não** aplicam `font-dm-sans` — herdam Inter do body, casando com texto inline que já estava em Inter. Caller pode override via `className="font-dm-sans"`.

Refactor interno: `font-dm-sans` saiu de "base classes" do CVA e foi para cada variante h1-h4 individualmente. Mesmo resultado visual; permite que h5/h6 omitam a fonte de display.

Tokens correspondentes (`--text-h5`, `--text-h6`) em `@aira/design-tokens` 2.3.0.

#### CardTitle — props `size` e `lines`

`CardTitle` ganha duas props para o padrão "card title em grid uniforme" (que estava sendo reinventado em 4 cards: PersonaCard, WorkspaceCard, SpaceCardMjv, QualiCard):

```tsx
<CardTitle size="sm" lines={2}>
  {label}
</CardTitle>
```

- `size="default"` (16px, padrão shadcn — backward compat) ou `"sm"` (14px).
- `lines={N}` — aplica `line-clamp-N` + altura fixa `N × 1.25em` + `leading-[1.25em]` + `text-left` (alinha cards num grid mesmo com títulos de tamanhos diferentes).

#### Badge — variante `chip`

`Badge` ganha variante `chip` para o padrão "avatar pill interativo" (usado pelo `TenantSwitcher`):

```tsx
<Badge variant="chip" asChild>
  <DropdownMenuTrigger>
    <Avatar />
    Tenant Name
    <ChevronDown />
  </DropdownMenuTrigger>
</Badge>
```

Visual: `bg-secondary text-secondary-foreground gap-1.5 pl-1 cursor-pointer hover:bg-accent/10`. Usa tokens semânticos (sem opacidades arbitrárias). Funciona com `asChild` independente do tag (não exige `<a>`, diferente do hover do variant `secondary`).

#### Outras expansões de API

- **Button** — novo size `icon-sm` (32px), preenche o gap entre `icon-xs` (28px) e `icon` (40px).
- **Dialog** — `DialogContent` ganha prop `showCloseButton?: boolean` (default `true`). Quando `false`, esconde o X superior — útil para fluxos onde o close é forçado por callback externo.
- **Input** — adicionado `focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50` (ring de foco que estava ausente — faltava parity com Button/Tabs).
- **Popover** — novos sub-componentes `PopoverHeader`, `PopoverTitle`, `PopoverDescription` para padronizar header de popovers complexos.
- **Separator** — `data-slot` renomeado de `"separator-root"` para `"separator"` (alinha com convenção dos outros componentes do DS).
- **Toggle** — sizes `xs` (28px) e `2xs` (24px) adicionados, alinhando com a escala do Button.
- **ToggleGroup** — prop `spacing?: number` (default 0). Quando 0, items grudados (border compartilhada). Quando > 0, gap CSS via `--gap` custom property.

#### Catálogo

Os componentes novos (`section-card`, `feed-card`, `filter-toolbar`, `labeled-progress`) ainda **não têm** os pares `<name>.preview.tsx` + `<name>.meta.ts` co-localizados (convenção do AGENTS.md). Pendente para próximo passe — o catálogo não vai listar essas entradas até os arquivos serem criados.

#### Arquivos tocados
- `src/components/badge.tsx`, `button.tsx`, `card.tsx`, `dialog.tsx`, `heading.tsx`, `input.tsx`, `popover.tsx`, `separator.tsx`, `toggle.tsx`, `toggle-group.tsx`.
- Novos: `src/components/section-card.tsx`, `feed-card.tsx`, `filter-toolbar.tsx`, `labeled-progress.tsx`.

## 2.3.0 — 2026-05-07

### Catalog refactor (interno) + DS bug fixes

Cataloging refatorado pra ser fonte visual confiável. Agora o catálogo descobre componentes via `import.meta.glob` de pares co-localizados `<name>.preview.tsx` + `<name>.meta.ts` em `src/components/` e `src/patterns/`. Removidos `catalog/previews.tsx` (1049 linhas) e o `catalog/registry.ts` inflado (~2600 linhas) — agora cada componente carrega seu próprio preview e meta no mesmo commit. Convenção documentada no AGENTS.md.

Build chain alinhado com a receita prescrita aos consumidores:
- `catalog.css` agora importa o preset ANTES de tailwindcss (ordem correta)
- Re-aplicação de `border-color: var(--border)` após o preflight do Tailwind v4 (caso contrário borders ficavam currentColor)
- `vite.catalog.config.ts` ganhou `preserveSymlinks: true`, `optimizeDeps.include` para React, `server.fs.allow: ['..']`
- tsconfig paths para `@aira/ui/*` resolverem dentro do próprio pacote

DS bug fixes (afeta consumidores):
- `cn()` agora estende `tailwind-merge` reconhecendo as font-size custom (`text-h1-h4`, `text-body`, `text-small`, `text-caption`, `text-tiny`). Sem isso, conflitos como `text-small` + `text-caption` (Button base + size=xs) vazavam ambas as classes pro DOM e a ordem do CSS decidia qual aplicava.
- Button `secondary` hover passou de `bg-accent/10` pra `bg-accent/20 dark:bg-accent/30` — em light mode `--secondary` e `--accent` são o mesmo valor, então hover a /10 era visualmente um no-op.
- Button disabled em dark mode agora usa `bg-muted/80` + `text-muted-foreground/60` (per-property) pra leitura mais nítida.

Public exports e APIs dos componentes não mudaram. Consumer projects não precisam atualizar nada.

## 2.2.0 — 2026-05-07

### BREAKING — `<Button variant="loading">` removido (use `isLoading` prop)

A variant `loading` no CVA forçava todo botão pra um look único (violet primary + opacity-65), independente da variant original. Comportamento inconsistente: um destructive em loading deixava de ser vermelho; opacity-65 confundia com disabled mas nem era disabled de verdade.

#### Comportamento novo

`isLoading={true}` agora **reusa exatamente os styles de `disabled:` da variant atual** — destructive em loading continua vermelho-atenuado, ghost continua transparente, etc. Spinner permanece como feedback de "processando". Visualmente: idêntico a `disabled`, mas com `<Loader2>` na frente.

| Antes (`variant="loading"`) | Depois (`isLoading`) |
|---|---|
| Sempre violet + opacity-65 | Herda disabled-style da variant |
| `cursor-wait` via variant | `disabled:cursor-wait` (override do base `disabled:cursor-not-allowed`) |
| Sem `aria-busy` | `aria-busy="true"` |
| Spinner sem `aria-hidden` | `aria-hidden="true"` (decorativo) |
| Sem anúncio SR | `<span className="sr-only">Loading</span>` |

#### Migração

`variant="loading"` direto era undocumented internal — uso externo era zero (grep limpo). Se algum consumer dependia, migrar pra:

```tsx
// Antes
<Button variant="loading">…</Button>

// Depois
<Button isLoading>…</Button>
```

#### Arquivos tocados
- `src/components/button.tsx` — remove variant `loading` do CVA, refatora branch isLoading.
- `catalog/registry.ts` — props doc atualizada (sem `loading` na union).

## 2.1.2 — 2026-05-07

### Fixed — Button text vertical centering (1px optical offset)

Texto do Button aparecia levemente deslocado pra cima — o gap superior era ~1px menor que o inferior em todos os sizes. Causa: o `text-small`/`text-caption` aplica line-height ~1.5 (21px @ fz=14px); a *line-box* expandida era centralizada pelo `items-center`, mas o glyph do Inter dentro dela tem ascender 96.8% e descender 27.3% — assimetria que coloca o baseline mais alto do que o centro geométrico da line-box.

Fix: adicionado `leading-none` (line-height: 1) na base do CVA. A line-box passa a ter o tamanho do font-size puro, e o `items-center` centraliza o glyph propriamente.

| Size | Antes (top/bottom) | Depois |
|---|---|---|
| xs | 6.59 / 7.41 | 7 / 7 |
| sm | 9.5 / 10.5 | 10 / 10 |
| md | 11.5 / 12.5 | 12 / 12 |
| lg | 13.5 / 14.5 | 14 / 14 |

#### Arquivos tocados
- `src/components/button.tsx` — base CVA: `text-small` → `text-small leading-none`.

## 2.1.1 — 2026-05-07

### Fixed — Button typografia alinhada aos tokens DS (não Tailwind crus)

Mesma correção que rodou em Tabs 2.0.3. Button usava `text-sm`/`text-xs`/`text-[11px]` (Tailwind padrão / arbitrários) — line-heights 1.25/1, letter-spacing 0. Trocado para `text-small` / `text-caption` / `text-tiny` (DS, line-height 1.4/1.4/1.2 + letter-spacing pareada onde aplica).

| Size | Antes | Depois |
|---|---|---|
| md / default / lg | `text-sm` (LH 1.25) | `text-small` (LH 1.4) |
| xs | `text-xs` (LH 1) | `text-caption` (LH 1.4) |
| 2xs | `text-[11px]` arbitrário | `text-tiny` (LH 1.2 + letter-spacing 0.05em) |

Note: 2xs era 11px, vai virar 10px (mesmo do `text-tiny` token DS) — diferença visual de 1px com letter-spacing levemente positivo. Se algum consumer depende exatamente de 11px, pode override via className.

#### Arquivos tocados
- `src/components/button.tsx` — base CVA + sizes xs / 2xs.

## 2.1.0 — 2026-05-07

### Adicionado — Button `size="md"` como alias canônico de `size="default"`

Alinhamento com a nomenclatura de sizes do componente Tabs (`xs/sm/md`). Ambos os valores agora são aceitos e produzem o mesmo tamanho (h-10).

```tsx
<Button size="md">…</Button>      {/* novo, preferido */}
<Button size="default">…</Button> {/* alias mantido pra back-compat */}
```

`defaultVariants` continua sendo `default` — `<Button>` sem prop ainda resolve pra "default" (que tem styling idêntico a "md"). Em v3 o alias `default` pode ser dropado.

Catálogo atualizado: o seletor de size na Preview do Button agora mostra `xs / sm / md / lg`.

#### Arquivos tocados
- `src/components/button.tsx` — `buttonVariants` size adiciona key `md`.
- `catalog/pages/ComponentPage.tsx` — PREVIEW_SIZES.button.
- `catalog/previews.tsx` — assertion type pra incluir `md`.

## 2.0.3 — 2026-05-07

### Fixed — Tabs active = `font-medium` + sizes usam tokens do DS

- Active font-weight era `font-semibold` (600) — pesado demais. Trocado por
  `font-medium` (500) — mantém distinção visual sem ficar bold.
- Sizes usavam `text-sm`/`text-xs` (Tailwind padrão) que têm
  `line-height` 1.25/1 — diferente da escala DS (`text-small`/`text-caption`
  com line-height 1.4 conforme typography rule do preset). Trocado para
  `text-small` e `text-caption` — alinha o ritmo vertical com o resto do DS.

#### Arquivos tocados
- `src/components/tabs.tsx` — `tabsTriggerVariants` size + active state.

## 2.0.2 — 2026-05-07

### Fixed — Tabs idle/active text color invisível em dark mode

`tray`, `ghost`, `outline`, `underline` usavam `text-secondary-foreground` (idle) → `text-accent-foreground` ou `text-foreground` (active). Em **dark mode**, esses 3 tokens colapsam para `oklch(98.5%)` (todos branco-ish) — não havia variação visível por cor entre idle e active.

A variant `text` já estava certa: `text-secondary-foreground/70` (idle dimmed) + `text-accent-foreground` + `font-semibold` (active). Esse padrão foi aplicado nas outras 4 variants.

| Estado | Antes (4 variants) | Depois (todas as 5) |
|---|---|---|
| idle | `text-secondary-foreground` | `text-secondary-foreground/70` |
| active | `text-{accent,foreground}` | `text-accent-foreground` + `font-semibold` |
| disabled | (Radix default opacity) | `text-muted-foreground/40` + `!opacity-100` |

`outline` ganhou também `disabled:border-foreground/10` pra a borda atenuar junto com o texto.

#### Arquivos tocados
- `src/components/tabs.tsx` — `tabsTriggerVariants` CVA.

## 2.0.1 — 2026-05-07

### Fixed — Tabs `tray` corner concêntrico em todos os sizes

TabsList variante `tray` (segmented) tinha radius do container desalinhado do trigger interno em sizes `sm` e `xs`. O outer container agora usa `calc(--radius-button-{size} + 4px)` (compensa o `p-1` interno) e os triggers usam `--radius-button-{size}` direto — mesma família de raios que o componente `Button`.

| size | Trigger radius | Container radius |
|---|---|---|
| md | --radius-button-md (8px) | calc + 4 = 12px |
| sm | --radius-button-sm (6px) | calc + 4 = 10px |
| xs | --radius-button-xs (4px) | calc + 4 = 8px |

Visual: cantos do container ficam concêntricos com os cantos dos triggers em todos os sizes.

#### Arquivos tocados
- `src/components/tabs.tsx` — compoundVariants do tray (List + Trigger).

## 2.0.0 — 2026-05-07

### BREAKING — `Tabs` renomeia variantes, dropa `lg`, troca default

Renomeação completa das `variant` keys do `TabsList`/`TabsTrigger`, adição da nova variante `outline`, e remoção do size `lg`.

| Antes | Depois |
|---|---|
| `variant="default"` | `variant="tray"` |
| `variant="button"` | `variant="ghost"` |
| `variant="line"` | `variant="underline"` |
| `variant="ghost"` | `variant="text"` |
| _(novo)_ | `variant="outline"` |
| `size="lg"` | _(removido — usar `md`)_ |
| Default value: `default` | Default value: `ghost` |

`TabsList` sem prop `variant=` agora renderiza a variante **`ghost`** (antes era a `default`/tray).

#### Migração

Veja [`MIGRATION.md`](./MIGRATION.md#tabs-200) — comandos `rg`/`sed` prontos pra rodar nos consumers.

#### Por quê

- Os nomes antigos misturavam intent (`button`) com fallback (`default`), e a variante `ghost` no Button já tinha um significado divergente da `ghost` do Tabs. Padronizamos pra que o nome reflita o desenho visual (`tray` = segmented, `underline` = sublinhada, `text` = só texto).
- Default `lg` era unused na base de consumers (zero hits em sandbox-v1) e os 3 sizes restantes cobrem todos os casos.
- Adicionada `outline`: variante ghost com border nos triggers, pra cenários onde precisa contraste visual sem o tray cheio.

#### Arquivos tocados

- `src/components/tabs.tsx` — cva refatorada

'use client';

import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '../lib/utils';
import { cva, type VariantProps } from 'class-variance-authority';

// ─────────────────────────────────────────────────────────────────────
// Variants
//
// 6 variantes (todas com sizes xs/sm/md):
//
//   tray       — TabsList tem fundo bg-accent/10 (segmented control).
//                Tab ativo recebe bg-accent/10 dentro do tray.
//   ghost      — sem tray. Tab é botão isolado; ativo ganha bg-accent/10
//                + text-accent-foreground. Default da componente.
//   outline    — variante ghost com border-foreground/20 nos triggers.
//   underline  — TabsList com border-b. Tab ativo desenha border-primary
//                (sublinhada inline). Sem bg.
//   text       — só texto. Ativo é text-accent-foreground + font-semibold,
//                sem bg, sem borda. Apropriado pra mini-nav linkar.
//   reveal     — visual da text, mas em resting o trigger mostra só o
//                ícone; hover/focus/active revelam o label numa
//                microinteração (largura via grid-template-columns 0fr→1fr
//                + fade). O TabsTrigger embrulha os filhos string num span
//                animado — passe `<TabsTrigger><Icon />Label</TabsTrigger>`.
//
// BREAKING (v2.0.0) — antes:
//   default → tray, button → ghost, line → underline, ghost → text.
//   Default value: 'default' → 'ghost'. Size 'lg' removido.
//   Ver MIGRATION.md.
// ─────────────────────────────────────────────────────────────────────

// Variants for TabsList
const tabsListVariants = cva('flex items-center shrink-0', {
  variants: {
    variant: {
      tray: 'w-fit bg-accent/10 p-1',
      ghost: '',
      outline: '',
      underline: 'border-b border-border',
      text: '',
      reveal: '',
    },
    shape: {
      default: '',
      pill: '',
    },
    size: {
      md: 'gap-2',
      sm: 'gap-1.5',
      xs: 'gap-1',
    },
  },
  compoundVariants: [
    { variant: 'tray', size: 'md', className: 'p-1 gap-0' },
    { variant: 'tray', size: 'sm', className: 'p-1 gap-0' },
    { variant: 'tray', size: 'xs', className: 'p-1 gap-0' },

    { variant: 'text', size: 'md', className: 'gap-3' },
    { variant: 'text', size: 'sm', className: 'gap-2' },
    { variant: 'text', size: 'xs', className: 'gap-2' },

    { variant: 'reveal', size: 'md', className: 'gap-2' },
    { variant: 'reveal', size: 'sm', className: 'gap-1.5' },
    { variant: 'reveal', size: 'xs', className: 'gap-1.5' },

    { variant: 'underline', size: 'md', className: 'gap-0' },
    { variant: 'underline', size: 'sm', className: 'gap-0' },
    { variant: 'underline', size: 'xs', className: 'gap-0' },

    /* Tray outer radius = mesmo token do button interno (flat radius).
       Decisão de design: usuário pediu corner externo igual ao interno
       em vez do concêntrico clássico (interno + p-1). */
    { variant: 'tray', shape: 'default', size: 'md', className: 'rounded-[var(--radius-button-md)]' },
    { variant: 'tray', shape: 'default', size: 'sm', className: 'rounded-[var(--radius-button-sm)]' },
    { variant: 'tray', shape: 'default', size: 'xs', className: 'rounded-[var(--radius-button-xs)]' },

    { variant: 'tray', shape: 'pill', className: 'rounded-full [&_[role=tab]]:rounded-full' },
    { variant: 'ghost', shape: 'pill', className: 'rounded-full [&_[role=tab]]:rounded-full' },
    { variant: 'outline', shape: 'pill', className: 'rounded-full [&_[role=tab]]:rounded-full' },
  ],
  defaultVariants: {
    variant: 'ghost',
    size: 'md',
  },
});

// Variants for TabsTrigger
const tabsTriggerVariants = cva(
  'shrink-0 cursor-pointer whitespace-nowrap inline-flex justify-center items-center font-medium transition-[color,box-shadow,background-color] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-100 disabled:text-muted-foreground/50 dark:disabled:text-muted-foreground/60 data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:opacity-100 data-disabled:text-muted-foreground/50 dark:data-disabled:text-muted-foreground/60 [&_svg]:shrink-0 [&_svg]:!text-inherit',
  {
    variants: {
      variant: {
        /* Padrão de estados em TODAS as variants:
           - idle:    text-secondary-foreground/70 (dimmed). Em light, --secondary-foreground
                      já é cinza médio; o /70 acentua. Em dark, /70 cria contraste com active.
           - active:  text-accent-foreground (tint indigo) + font-semibold.
           - disabled: alinhado ao padrão do Button —
                      • Filled (tray/ghost/outline): bg-muted + text-muted-foreground/50.
                        Dark: bg-muted/40 (50% do bg-muted/80 original).
                      • Transparent (underline/text): bg-transparent (mantém invisível).
                      • opacity-100 sempre — a atenuação vem da cor, não do alpha. */
        tray:
          'text-secondary-foreground/70 hover:text-foreground hover:bg-accent/12 dark:hover:bg-accent/10 data-[state=active]:text-accent-foreground data-[state=active]:font-medium data-[state=active]:bg-[oklch(100%_0_0/0.7)] dark:data-[state=active]:bg-[oklch(21%_0.006_285.885/0.7)] data-[state=active]:hover:bg-[oklch(100%_0_0/0.7)] dark:data-[state=active]:hover:bg-[oklch(21%_0.006_285.885/0.7)] data-[state=active]:shadow-xs disabled:bg-muted disabled:hover:bg-muted dark:disabled:bg-muted/40 dark:disabled:hover:bg-muted/40 data-disabled:bg-muted data-disabled:hover:bg-muted dark:data-disabled:bg-muted/40 dark:data-disabled:hover:bg-muted/40',
        ghost:
          'rounded-lg text-secondary-foreground/70 hover:bg-accent/12 hover:text-foreground data-[state=active]:bg-accent/10 data-[state=active]:text-accent-foreground data-[state=active]:font-medium data-[state=active]:hover:bg-accent/15 disabled:bg-muted disabled:hover:bg-muted dark:disabled:bg-muted/40 dark:disabled:hover:bg-muted/40 data-disabled:bg-muted data-disabled:hover:bg-muted dark:data-disabled:bg-muted/40 dark:data-disabled:hover:bg-muted/40',
        outline:
          'rounded-lg border border-foreground/20 text-secondary-foreground/70 hover:bg-accent/12 hover:text-foreground data-[state=active]:bg-accent/10 data-[state=active]:text-accent-foreground data-[state=active]:font-medium data-[state=active]:hover:bg-accent/15 disabled:bg-muted disabled:border-transparent disabled:hover:bg-muted dark:disabled:bg-muted/40 dark:disabled:hover:bg-muted/40 data-disabled:bg-muted data-disabled:border-transparent data-disabled:hover:bg-muted dark:data-disabled:bg-muted/40 dark:data-disabled:hover:bg-muted/40',
        underline:
          'rounded-t-xs border-b-2 text-secondary-foreground/70 border-transparent bg-transparent hover:bg-accent/10 hover:text-accent-foreground data-[state=active]:bg-transparent data-[state=active]:border-primary data-[state=active]:text-accent-foreground data-[state=active]:font-medium disabled:bg-transparent disabled:hover:bg-transparent data-disabled:bg-transparent data-disabled:hover:bg-transparent',
        text:
          'text-secondary-foreground/70 hover:bg-accent/10 hover:text-secondary-foreground focus-visible:ring-0 focus-visible:border-transparent data-[state=active]:text-accent-foreground data-[state=active]:font-medium data-[state=active]:hover:bg-transparent disabled:bg-transparent disabled:hover:bg-transparent data-disabled:bg-transparent data-disabled:hover:bg-transparent',
        reveal:
          'group/tab text-secondary-foreground/70 hover:bg-accent/10 hover:text-secondary-foreground focus-visible:ring-0 focus-visible:border-transparent data-[state=active]:text-accent-foreground data-[state=active]:font-medium data-[state=active]:hover:bg-transparent disabled:bg-transparent disabled:hover:bg-transparent data-disabled:bg-transparent data-disabled:hover:bg-transparent',
      },
      size: {
        /* text-small/-caption herdam line-height do DS (1.4) — diferente do
           Tailwind text-sm/-xs (1.25/1) que não bate com o ritmo vertical do
           preset. Letter-spacing default = 0 (DS body convention). */
        md: 'gap-2 [&_svg]:size-4 text-small',
        sm: 'gap-1.5 [&_svg]:size-3.5 text-caption',
        xs: 'gap-1 [&_svg]:size-3.5 text-caption',
      },
    },
    compoundVariants: [
      /* Tray triggers usam --radius-button-* — mesmo token que Button md/sm/xs.
         Combinado com a fórmula calc(+4px) no TabsList, os corners ficam
         concêntricos (outer = inner + p-1). */
      { variant: 'tray', size: 'md', className: 'p-1.5 rounded-[var(--radius-button-md)]' },
      { variant: 'tray', size: 'sm', className: 'p-1.5 rounded-[var(--radius-button-sm)]' },
      { variant: 'tray', size: 'xs', className: 'p-1 rounded-[var(--radius-button-xs)]' },

      { variant: 'ghost', size: 'md', className: 'py-2.5 px-3 rounded-[var(--radius-button-md)]' },
      { variant: 'ghost', size: 'sm', className: 'py-2 px-2.5 rounded-[var(--radius-button-sm)]' },
      { variant: 'ghost', size: 'xs', className: 'py-1.5 px-2 rounded-[var(--radius-button-xs)]' },

      { variant: 'outline', size: 'md', className: 'py-2.5 px-3 rounded-[var(--radius-button-md)]' },
      { variant: 'outline', size: 'sm', className: 'py-2 px-2.5 rounded-[var(--radius-button-sm)]' },
      { variant: 'outline', size: 'xs', className: 'py-1.5 px-2 rounded-[var(--radius-button-xs)]' },

      { variant: 'underline', size: 'md', className: 'py-2.5 px-4' },
      { variant: 'underline', size: 'sm', className: 'py-2 px-4' },
      { variant: 'underline', size: 'xs', className: 'py-1.5 px-3' },

      { variant: 'text', size: 'md', className: 'py-1.5 px-3 rounded-md' },
      { variant: 'text', size: 'sm', className: 'py-1.5 px-2.5 rounded-sm' },
      { variant: 'text', size: 'xs', className: 'py-1 px-2 rounded-sm' },

      /* Reveal: gap-0 — o respiro entre ícone e label vem do pl do span
         animado, que colapsa junto com a largura no resting (icon-only). */
      { variant: 'reveal', size: 'md', className: 'gap-0 py-1.5 px-3 rounded-md' },
      { variant: 'reveal', size: 'sm', className: 'gap-0 py-1.5 px-2.5 rounded-sm' },
      { variant: 'reveal', size: 'xs', className: 'gap-0 py-1 px-2 rounded-sm' },
    ],
    defaultVariants: {
      variant: 'ghost',
      size: 'md',
    },
  },
);

// Variants for TabsContent
const tabsContentVariants = cva(
  'mt-2.5 outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]',
  {
    variants: {
      variant: {
        default: '',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

// Context
type TabsVariant = 'tray' | 'ghost' | 'outline' | 'underline' | 'text' | 'reveal';
type TabsSize = 'md' | 'sm' | 'xs';

type TabsContextType = {
  variant?: TabsVariant;
  size?: TabsSize;
  /** True quando algum TabsTrigger tem texto — tray usa pra abrir px
      extra no trigger (em vez de no list). */
  trayWithText?: boolean;
};
const TabsContext = React.createContext<TabsContextType>({
  variant: 'ghost',
  size: 'md',
  trayWithText: false,
});

// Components
function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn('', className)} {...props} />;
}

type TabsListOverflow = 'visible' | 'scroll';

/**
 * Detecta se qualquer TabsTrigger filho tem conteúdo de texto (string ou
 * número). Trigger só com elemento (typicamente um `<svg>`) é tratado
 * como icon-only. Usado pelo variant=tray pra decidir spacing: icon-only
 * fica apertado (sem gap, sem padding lateral extra); texto ganha gap +
 * px pra respirar.
 *
 * Limitação: não desce em wrappers (ex: `<span>label</span>` dentro do
 * trigger é lido como elemento, não texto). Padrão de uso recomendado é
 * passar a string direto: `<TabsTrigger>Label</TabsTrigger>`.
 */
function tabsHaveTextContent(children: React.ReactNode): boolean {
  let found = false;
  React.Children.forEach(children, (child) => {
    if (found || !React.isValidElement(child)) return;
    React.Children.forEach((child.props as { children?: React.ReactNode }).children, (gc) => {
      if (found) return;
      if (typeof gc === 'string' && gc.trim().length > 0) found = true;
      else if (typeof gc === 'number') found = true;
    });
  });
  return found;
}

function TabsList({
  className,
  children,
  variant = 'ghost',
  shape = 'default',
  size = 'md',
  overflow = 'visible',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants> & {
    /**
     * `scroll`: lista vira scroll horizontal silencioso quando os items
     * excedem a largura disponível (mobile-friendly). Override do
     * `shrink-0` base via `shrink min-w-0 max-w-full`.
     */
    overflow?: TabsListOverflow;
  }) {
  const trayWithText = variant === 'tray' && tabsHaveTextContent(children);

  return (
    <TabsContext.Provider value={{ variant: variant || 'ghost', size: size || 'md', trayWithText }}>
      <TabsPrimitive.List
        data-slot="tabs-list"
        data-variant={variant || 'ghost'}
        data-overflow={overflow}
        data-icon-only={variant === 'tray' && !trayWithText ? '' : undefined}
        className={cn(
          tabsListVariants({ variant, shape, size }),
          overflow === 'scroll' &&
            'shrink min-w-0 max-w-full overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden',
          className,
        )}
        {...props}
      >
        {children}
      </TabsPrimitive.List>
    </TabsContext.Provider>
  );
}

/**
 * Reveal: embrulha os filhos de texto do trigger num par de spans que anima
 * a largura real do label (grid-template-columns 0fr → 1fr) + fade. Em
 * resting fica só o ícone; hover, focus-visible e o estado ativo revelam.
 * O respiro ícone↔label é o pl do span interno (colapsa junto no 0fr).
 */
function wrapRevealLabel(children: React.ReactNode, size?: TabsSize): React.ReactNode {
  return React.Children.map(children, (child) => {
    if (typeof child !== 'string' && typeof child !== 'number') return child;
    return (
      <span
        className={cn(
          'grid grid-cols-[0fr] transition-[grid-template-columns] duration-300 ease-out',
          'group-hover/tab:grid-cols-[1fr] group-focus-visible/tab:grid-cols-[1fr]',
          'group-data-[state=active]/tab:grid-cols-[1fr]',
        )}
      >
        <span
          className={cn(
            'min-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-opacity duration-200 ease-out',
            'group-hover/tab:opacity-100 group-focus-visible/tab:opacity-100',
            'group-data-[state=active]/tab:opacity-100',
            size === 'md' ? 'pl-2' : 'pl-1.5',
          )}
        >
          {child}
        </span>
      </span>
    );
  });
}

function TabsTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  const { variant, size, trayWithText } = React.useContext(TabsContext);

  // Tray com texto: bump no padding lateral do próprio trigger pra dar
  // respiro entre conteúdo e borda (visualmente também separa triggers
  // adjacentes). Icon-only mantém o p-1.5 / p-1 default — apertado.
  const trayTextPadding =
    variant === 'tray' && trayWithText
      ? size === 'xs'
        ? 'px-2'
        : size === 'sm'
          ? 'px-2.5'
          : 'px-3'
      : undefined;

  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      data-variant={variant || 'ghost'}
      className={cn(tabsTriggerVariants({ variant, size }), trayTextPadding, className)}
      {...props}
    >
      {variant === 'reveal' ? wrapRevealLabel(children, size) : children}
    </TabsPrimitive.Trigger>
  );
}

function TabsContent({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content> & VariantProps<typeof tabsContentVariants>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn(tabsContentVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger };

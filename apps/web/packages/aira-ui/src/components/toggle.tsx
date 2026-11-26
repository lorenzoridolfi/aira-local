"use client";

import * as React from "react";
import * as TogglePrimitive from "@radix-ui/react-toggle";
import {
  cva,
  type VariantProps,
} from "class-variance-authority";

import { cn } from "../lib/utils";

// Paleta alinhada ao AIRA DS: accent/success/warning SEMPRE com transparência,
// hierarquia idêntica à do Button (hover /10 light, /20 dark; pressed sobe pra
// /20 light, /30 dark — mais saturado pra distinguir do hover). Sizes 2xs/xs
// herdados do DS para listas densas.
//
// Variants:
//  - default: estado neutro sobre fundo transparente. Hover/pressed usam accent.
//  - outline: igual a default + border-input, SEM sombra (nenhuma variante do
//    Button tem `shadow-*`). Indicado quando o contorno é necessário mesmo sem
//    hover (toolbars sobre bg claro).
//  - status: variante semântica que renderiza um BULLET (dot leading) + label.
//    A cor é controlada pela prop `tone` (success/warning/muted) — espelha
//    a paleta de TenantStatusActions e PlansServicesPanel/ToggleStatus.

const TONES = ["success", "warning", "muted"] as const;
export type ToggleTone = (typeof TONES)[number];

const toggleVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-[color,box-shadow,background-color] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-transparent text-secondary-foreground hover:bg-accent/10 dark:hover:bg-accent/20 hover:text-accent-foreground data-[state=on]:bg-accent/20 dark:data-[state=on]:bg-accent/30 data-[state=on]:text-accent-foreground",
        outline:
          "border border-input bg-transparent text-secondary-foreground hover:bg-accent/10 dark:hover:bg-accent/20 hover:text-accent-foreground data-[state=on]:bg-accent/20 dark:data-[state=on]:bg-accent/30 data-[state=on]:text-accent-foreground",
        // Status é um shell — toda cor vem do compoundVariants abaixo (tone).
        status: "border bg-transparent",
        // Icon: Toggle quadrado sem padding lateral. Caso canônico: ThemeToggle
        // (sun ↔ moon) e outros toggles só-ícone (mute, pin). Width/height
        // batem por size via compoundVariants — width acompanha a height da size.
        icon:
          "bg-transparent text-secondary-foreground hover:bg-accent/10 dark:hover:bg-accent/20 hover:text-accent-foreground data-[state=on]:bg-accent/20 dark:data-[state=on]:bg-accent/30 data-[state=on]:text-accent-foreground",
      },
      size: {
        // `md` é o nome canônico (alinha com Button/Tabs/Chip). `default` é
        // alias mantido por back-compat — mesma altura/padding.
        //
        // A escala de texto acompanha a do Button de mesma altura (`button.tsx`:
        // h-7 = text-caption, h-6 = text-tiny) e a do `tabs-xs`. Até 10/09 o
        // `text-sm` da base valia para toda size, e um item de 28px com texto de
        // 14px se lia como um tamanho acima — o usuário perguntou se o par
        // "Sessão sem você · com você" do Roteiro por fase era `sm`. O `cn`
        // deduplica `text-sm` × `text-caption` (o `extendTailwindMerge` de
        // `lib/utils.ts` conhece os nomes do DS), então quem vence é a size.
        md: "h-9 px-2 min-w-9",
        default: "h-9 px-2 min-w-9",
        sm: "h-8 px-1.5 min-w-8",
        xs: "h-7 min-w-7 px-1.5 text-caption [&_svg]:size-3.5",
        "2xs": "h-6 min-w-6 px-1 text-tiny [&_svg:not([class*='size-'])]:size-3",
        lg: "h-10 px-2.5 min-w-10",
      },
      tone: {
        success: "",
        warning: "",
        muted: "",
      },
    },
    compoundVariants: [
      // variant=status: cor SEMPRE aplicada (border + text + dot). Pressed
      // (data-[state=on]) NÃO altera o visual — "selected" não existe para
      // status, porque a ação canônica é alternar o `tone` (não pressed).
      // Hover apenas reforça levemente o bg.
      {
        variant: "status",
        tone: "success",
        className:
          "border-success/30 text-success hover:bg-success/10 dark:hover:bg-success/20 hover:text-success hover:border-success/40",
      },
      {
        variant: "status",
        tone: "warning",
        className:
          "border-warning/30 text-warning hover:bg-warning/10 dark:hover:bg-warning/20 hover:text-warning hover:border-warning/40",
      },
      {
        variant: "status",
        tone: "muted",
        className:
          "border-border text-muted-foreground hover:bg-muted-foreground/10 dark:hover:bg-muted-foreground/15 hover:text-foreground hover:border-muted-foreground/30",
      },
      // variant=icon: width acompanha a height de cada size (quadrado).
      // px-0 sobrescreve o padding lateral da size (px-2/px-1.5/etc).
      { variant: "icon", size: "md", className: "w-9 px-0 min-w-9" },
      { variant: "icon", size: "default", className: "w-9 px-0 min-w-9" },
      { variant: "icon", size: "sm", className: "w-8 px-0 min-w-8" },
      { variant: "icon", size: "xs", className: "w-7 px-0 min-w-7" },
      { variant: "icon", size: "2xs", className: "w-6 px-0 min-w-6" },
      { variant: "icon", size: "lg", className: "w-10 px-0 min-w-10" },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
      tone: "success",
    },
  },
);

const bulletClass: Record<ToggleTone, string> = {
  success: "bg-success",
  warning: "bg-warning",
  muted: "bg-muted-foreground/50",
};

type ToggleVariants = VariantProps<typeof toggleVariants>;

export interface ToggleProps
  extends React.ComponentProps<typeof TogglePrimitive.Root>,
    ToggleVariants {
  /** Tom semântico — só aplica quando variant="status". Default "success". */
  tone?: ToggleTone;
}

function Toggle({
  className,
  variant,
  size,
  tone = "success",
  children,
  ...props
}: ToggleProps) {
  const isStatus = variant === "status";
  return (
    <TogglePrimitive.Root
      data-slot="toggle"
      data-tone={isStatus ? tone : undefined}
      className={cn(toggleVariants({ variant, size, tone }), className)}
      {...props}
    >
      {isStatus && (
        <span
          aria-hidden="true"
          data-slot="toggle-bullet"
          className={cn(
            "size-1.5 rounded-full transition-colors",
            bulletClass[tone],
          )}
        />
      )}
      {children}
    </TogglePrimitive.Root>
  );
}

export { Toggle, toggleVariants };

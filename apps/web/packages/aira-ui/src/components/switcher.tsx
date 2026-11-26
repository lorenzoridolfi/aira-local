"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { cn } from "../lib/utils";

/**
 * Switcher — pill interativo que abre menu pra trocar de contexto.
 *
 * Composto: Switcher (root) → SwitcherTrigger (chip-styled button) →
 * SwitcherContent → SwitcherItem / SwitcherSeparator.
 *
 * Use quando o usuário precisa alternar entre opções de mesmo nível:
 * tenant, workspace, idioma, branch, role. Diferente de Select (formulário)
 * — Switcher é navegacional/contextual. Diferente de DropdownMenu cru —
 * Switcher impõe o visual "pill com leading icon e chevron" canônico.
 *
 * Internamente compõe DropdownMenu do DS, então herda toda a acessibilidade
 * Radix (foco, navegação por teclado, escape, click-outside).
 */

const switcherTriggerVariants = cva(
  /* Só o CHEVRON gira ao abrir (`data-slot="switcher-chevron"`): a regra
     antiga era `[&>svg]`, e um ícone que fosse svg (o Astroid do seletor de
     squad do Squad Studio, 11/09) girava junto. Com Avatar no slot nunca
     apareceu, porque Avatar não é svg. */
  "inline-flex items-center w-fit whitespace-nowrap shrink-0 border font-medium transition-[color,background-color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 rounded-[var(--radius-full)] [&>[data-slot=switcher-chevron]]:transition-transform [&[data-state=open]>[data-slot=switcher-chevron]]:rotate-180",
  {
    variants: {
      variant: {
        default:
          "border-border bg-background text-foreground hover:bg-accent/10 dark:hover:bg-accent/20",
        ghost:
          "border-transparent bg-transparent text-foreground hover:bg-accent/10 dark:hover:bg-accent/20",
      },
      size: {
        xs: "h-5 px-1 text-tiny gap-1 [&>svg]:size-3",
        sm: "h-6 px-2.5 text-caption gap-1.5 [&>svg]:size-3.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "xs",
    },
  },
);

function Switcher(props: React.ComponentProps<typeof DropdownMenu>) {
  return <DropdownMenu {...props} />;
}

type SwitcherTriggerProps = React.ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof switcherTriggerVariants> & {
    /** Slot leading — tipicamente Avatar do contexto atual. */
    icon?: React.ReactNode;
    /** Texto principal do contexto atual. */
    label: React.ReactNode;
    /** Esconde o chevron (use quando o trigger não abre menu — raro). */
    hideChevron?: boolean;
  };

const SwitcherTrigger = React.forwardRef<HTMLButtonElement, SwitcherTriggerProps>(
  ({ className, variant, size, icon, label, hideChevron = false, ...props }, ref) => (
    <DropdownMenuTrigger asChild>
      <button
        ref={ref}
        type="button"
        data-slot="switcher-trigger"
        className={cn(switcherTriggerVariants({ variant, size }), className)}
        {...props}
      >
        {icon}
        <span className="font-medium">{label}</span>
        {!hideChevron && <ChevronDown aria-hidden="true" data-slot="switcher-chevron" />}
      </button>
    </DropdownMenuTrigger>
  ),
);
SwitcherTrigger.displayName = "SwitcherTrigger";

type SwitcherContentProps = React.ComponentProps<typeof DropdownMenuContent>;

const SwitcherContent = React.forwardRef<
  React.ElementRef<typeof DropdownMenuContent>,
  SwitcherContentProps
>(({ size = "xs", align = "center", sideOffset = 4, className, ...props }, ref) => (
  <DropdownMenuContent
    ref={ref}
    data-slot="switcher-content"
    size={size}
    align={align}
    sideOffset={sideOffset}
    className={cn("min-w-[200px]", className)}
    {...props}
  />
));
SwitcherContent.displayName = "SwitcherContent";

type SwitcherItemProps = React.ComponentProps<typeof DropdownMenuItem> & {
  /** Slot leading — tipicamente Avatar ou ícone do item. */
  icon?: React.ReactNode;
};

const SwitcherItem = React.forwardRef<
  React.ElementRef<typeof DropdownMenuItem>,
  SwitcherItemProps
>(({ icon, children, className, ...props }, ref) => (
  <DropdownMenuItem
    ref={ref}
    data-slot="switcher-item"
    className={cn("gap-2", className)}
    {...props}
  >
    {icon}
    {typeof children === "string" ? (
      <span className="truncate">{children}</span>
    ) : (
      children
    )}
  </DropdownMenuItem>
));
SwitcherItem.displayName = "SwitcherItem";

const SwitcherSeparator = DropdownMenuSeparator;

export {
  Switcher,
  SwitcherTrigger,
  SwitcherContent,
  SwitcherItem,
  SwitcherSeparator,
  switcherTriggerVariants,
};
export type { SwitcherTriggerProps, SwitcherContentProps, SwitcherItemProps };

"use client";

import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { cva, type VariantProps } from "class-variance-authority";
import { CheckIcon, MinusIcon } from "lucide-react";

import { cn } from "../lib/utils";

/**
 * Checkbox — três estados visuais (Radix data-state):
 *   • checked        → bg-primary + CheckIcon
 *   • indeterminate  → bg-primary + MinusIcon (seleção parcial em listas)
 *   • unchecked      → border-only
 *
 * Variants:
 *   • size="sm"  (default) → size-4 + icon size-3.5
 *   • size="xs"            → size-3 + icon size-2.5 (densidade alta em listas)
 *
 * Traço de 1,5px (desde 09/10/2026; era 1px): com o `foreground/30` de
 * 04/09 o desmarcado ainda sumia sobre fundo tingido, como o card do gate no
 * chat. Vale para os dois tamanhos.
 *
 * O `group` no Root expõe data-state pros ícones internos selecionarem qual
 * exibir via `group-data-[state=…]`.
 */

const checkboxVariants = cva(
  "group peer shrink-0 rounded-[4px] border-[1.5px] border-foreground/30 shadow-xs transition-shadow outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground dark:border-foreground/40 dark:bg-foreground/10 dark:aria-invalid:ring-destructive/40 dark:data-[state=checked]:bg-primary dark:data-[state=checked]:border-primary dark:data-[state=indeterminate]:bg-primary dark:data-[state=indeterminate]:border-primary",
  {
    variants: {
      size: {
        sm: "size-4",
        xs: "size-3",
      },
    },
    defaultVariants: {
      size: "sm",
    },
  },
);

const iconSizeBySize: Record<NonNullable<VariantProps<typeof checkboxVariants>["size"]>, string> = {
  sm: "size-3.5",
  xs: "size-2.5",
};

type CheckboxProps = React.ComponentProps<typeof CheckboxPrimitive.Root> &
  VariantProps<typeof checkboxVariants>;

function Checkbox({ className, size, ...props }: CheckboxProps) {
  const iconCls = iconSizeBySize[size ?? "sm"];
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(checkboxVariants({ size }), className)}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="flex items-center justify-center text-primary-foreground transition-none"
      >
        <CheckIcon className={cn(iconCls, "text-primary-foreground group-data-[state=indeterminate]:hidden")} />
        <MinusIcon className={cn(iconCls, "text-primary-foreground hidden group-data-[state=indeterminate]:block")} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };

"use client";

import * as React from "react";
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

/**
 * OptionCard + OptionCardGroup — radio-card pra seleção em forms.
 *
 * Usa Radix RadioGroup por baixo — herda navegação por teclado (arrow keys),
 * ARIA (`role=radiogroup`, `role=radio`, `aria-checked`) e gestão de foco.
 *
 * Pattern: cada `<OptionCard value="...">` é uma opção; o grupo controla
 * `value` + `onValueChange` (single-select). Para múltipla escolha, use
 * Checkbox + Card direto — não force RadioGroup.
 */

const optionCardGroupVariants = cva("grid", {
  variants: {
    cols: {
      1: "grid-cols-1",
      2: "grid-cols-1 sm:grid-cols-2",
      3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
      4: "grid-cols-2 sm:grid-cols-4",
    },
    gap: {
      sm: "gap-2",
      md: "gap-3",
    },
  },
  defaultVariants: { cols: 2, gap: "sm" },
});

interface OptionCardGroupProps
  extends React.ComponentProps<typeof RadioGroupPrimitive.Root>,
    VariantProps<typeof optionCardGroupVariants> {}

function OptionCardGroup({
  className,
  cols,
  gap,
  ...props
}: OptionCardGroupProps) {
  return (
    <RadioGroupPrimitive.Root
      data-slot="option-card-group"
      className={cn(optionCardGroupVariants({ cols, gap }), className)}
      {...props}
    />
  );
}

const optionCardVariants = cva(
  "group/option-card relative flex w-full flex-col gap-1.5 rounded-lg border bg-card px-3 py-3 text-left transition-colors outline-none cursor-pointer hover:bg-accent/10 focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=checked]:border-primary data-[state=checked]:bg-primary/5 data-[disabled]:opacity-50 data-[disabled]:cursor-not-allowed",
);

interface OptionCardProps
  extends Omit<React.ComponentProps<typeof RadioGroupPrimitive.Item>, "children" | "title"> {
  /** Linha primária — geralmente curta. */
  title: React.ReactNode;
  /** Descrição compacta abaixo do título. */
  subtitle?: React.ReactNode;
  /** Linha extra opcional (ex: preço, duração). Tabular-nums recomendado. */
  meta?: React.ReactNode;
  /** Ícone à direita do título (não interativo). */
  icon?: React.ReactNode;
}

function OptionCard({
  title,
  subtitle,
  meta,
  icon,
  className,
  ...props
}: OptionCardProps) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="option-card"
      className={cn(optionCardVariants(), className)}
      {...props}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <span className="text-sm font-medium text-foreground truncate">
          {title}
        </span>
        {icon && (
          <span className="text-muted-foreground shrink-0" aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      {subtitle && (
        <span className="text-[10px] text-muted-foreground leading-tight">
          {subtitle}
        </span>
      )}
      {meta && (
        <span className="text-[11px] font-medium text-foreground tabular-nums">
          {meta}
        </span>
      )}
    </RadioGroupPrimitive.Item>
  );
}

export {
  OptionCard,
  OptionCardGroup,
  optionCardVariants,
  optionCardGroupVariants,
};

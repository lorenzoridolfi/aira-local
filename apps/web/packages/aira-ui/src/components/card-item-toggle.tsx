"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";
import { Switch } from "./switch";

/**
 * CardItemToggle — row em formato card com título, descrição opcional,
 * ícone opcional e toggle (Switch) à direita.
 *
 * Uso comum: linhas de configuração ("Receber notificações", "Ativar X").
 *
 * Variantes:
 * - xs: linhas densas em listas longas
 * - sm: default global do produto (combina com Button/Switch sm)
 * - md: hero/destaque em formulários
 *
 * Quando `disabled` é true, o Switch é **ocultado completamente** — o card
 * vira informativo (icon + título + description opcional). Comunica "feature
 * não disponível" sem oferecer ação que vai falhar.
 */

const cardItemToggleVariants = cva(
  "flex w-full items-center justify-between rounded-lg border border-border bg-card transition-colors hover:bg-accent/10 cursor-pointer data-[disabled=true]:pointer-events-none data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-50",
  {
    variants: {
      size: {
        xs: "gap-2.5 px-2.5 py-2",
        sm: "gap-3 px-3 py-2.5",
        md: "gap-3 px-4 py-3",
      },
    },
    defaultVariants: {
      size: "sm",
    },
  },
);

const titleVariants = cva("font-medium text-foreground leading-tight", {
  variants: {
    size: {
      xs: "text-[11px]",
      sm: "text-xs",
      md: "text-sm",
    },
  },
  defaultVariants: { size: "sm" },
});

const descVariants = cva("text-muted-foreground leading-tight mt-0.5", {
  variants: {
    size: {
      xs: "text-[10px]",
      sm: "text-[10px]",
      md: "text-xs",
    },
  },
  defaultVariants: { size: "sm" },
});

const iconWrapVariants = cva(
  "shrink-0 text-muted-foreground [&_svg]:shrink-0 [&_svg]:stroke-1",
  {
    variants: {
      size: {
        xs: "[&_svg]:size-4",
        sm: "[&_svg]:size-4",
        md: "[&_svg]:size-4",
      },
    },
    defaultVariants: { size: "sm" },
  },
);

export interface CardItemToggleProps
  extends Omit<React.ComponentProps<"label">, "onChange" | "title">,
    VariantProps<typeof cardItemToggleVariants> {
  /** Título principal — sempre visível. */
  title: React.ReactNode;
  /** Texto descritivo opcional abaixo do título. */
  description?: React.ReactNode;
  /** Ícone opcional à esquerda do título (qualquer ReactNode, ex.: <Bell />). */
  icon?: React.ReactNode;
  /** Estado controlado do toggle. */
  checked: boolean;
  /** Handler de mudança do toggle. */
  onCheckedChange: (checked: boolean) => void;
  /** Quando true, desabilita o toggle e o card inteiro. */
  disabled?: boolean;
  /** Uma ação à esquerda do Switch, na mesma linha: o "Definir tarefa" do
      assento, o "Editar diretrizes" da personalização. Quem monta decide quando
      ela aparece (em geral, só com o toggle ligado). O clique nela não alterna
      o toggle: é conteúdo interativo dentro do `<label>`. */
  action?: React.ReactNode;
}

function CardItemToggle({
  title,
  description,
  icon,
  size,
  checked,
  onCheckedChange,
  disabled,
  action,
  className,
  id,
  ...props
}: CardItemToggleProps) {
  const generatedId = React.useId();
  const switchId = id ?? generatedId;

  return (
    <label
      htmlFor={switchId}
      data-slot="card-item-toggle"
      data-disabled={disabled || undefined}
      className={cn(cardItemToggleVariants({ size }), className)}
      {...props}
    >
      <span
        className={cn(
          "flex min-w-0 flex-1 gap-2.5",
          // Com description (2 linhas), icon top-aligned com a 1ª linha.
          // Sem description (1 linha), icon e título center-aligned pra
          // manter alinhamento horizontal.
          description ? "items-start" : "items-center",
        )}
      >
        {icon ? (
          <span className={iconWrapVariants({ size })} aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <span className="flex min-w-0 flex-col">
          <span className={titleVariants({ size })}>{title}</span>
          {description ? (
            <span className={descVariants({ size })}>{description}</span>
          ) : null}
        </span>
      </span>
      {action}
      {!disabled && (
        <Switch
          id={switchId}
          size={size ?? "sm"}
          checked={checked}
          onCheckedChange={onCheckedChange}
        />
      )}
    </label>
  );
}

export { CardItemToggle, cardItemToggleVariants };

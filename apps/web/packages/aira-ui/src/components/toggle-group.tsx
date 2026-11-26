"use client";

import * as React from "react";
import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import { type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";
import { toggleVariants } from "./toggle";

const ToggleGroupContext = React.createContext<
  VariantProps<typeof toggleVariants> & {
    spacing?: number;
  }
>({
  size: "default",
  variant: "default",
  spacing: 0,
});

function ToggleGroup({
  className,
  variant,
  size,
  spacing = 0,
  children,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root> &
  VariantProps<typeof toggleVariants> & {
    spacing?: number;
  }) {
  /* Sem o memo, o value é um objeto novo a cada render do dono do grupo e TODO
     item re-renderiza — inclusive quando só o `value` selecionado mudou. */
  const context = React.useMemo(
    () => ({ variant, size, spacing }),
    [variant, size, spacing],
  );

  return (
    <ToggleGroupPrimitive.Root
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      data-spacing={spacing}
      style={{ "--gap": spacing } as React.CSSProperties}
      /* Sem sombra: nenhuma variante do Button do DS tem `shadow-*`, e o
         `toggle.meta.ts` já declara `outline = border-input + bg transparente
         (sem shadow)`. O `shadow-xs` que morava aqui vinha do shadcn e era a
         única superfície de botão do DS com elevação — deixava o toggle
         flutuando ao lado de um Button outline do mesmo tamanho. */
      className={cn(
        "group/toggle-group flex w-fit items-center gap-[--spacing(var(--gap))] rounded-md",
        className,
      )}
      {...props}
    >
      <ToggleGroupContext.Provider value={context}>{children}</ToggleGroupContext.Provider>
    </ToggleGroupPrimitive.Root>
  );
}

/**
 * Item COM RÓTULO: a folga lateral é a do Button de mesma altura (`button.tsx`
 * — h-10 → px-4, h-9 → px-3, h-7 → px-2.5, h-6 → px-2), porque um segmento com
 * texto se lê como botão, não como toggle de ícone (as sizes do `toggle.tsx`
 * apertam o padding para o quadrado do ícone caber).
 *
 * O `px-3` fixo que morava no item vinha do shadcn e valia para TODA size — o
 * mesmo defeito que o ICON_ONLY abaixo já corrigia do lado só-ícone: um grupo
 * `xs` saía com a folga de um `md` e se lia um tamanho acima (usuário, 10/09).
 */
const LABEL_PAD: Record<string, string> = {
  md: "px-3",
  default: "px-3",
  sm: "px-3",
  xs: "px-2.5",
  "2xs": "px-2",
  lg: "px-4",
};

/**
 * Item só-ícone: quadrado, largura acompanhando a altura da size — as MESMAS
 * medidas da variante `icon` do Toggle avulso.
 *
 * O `px-3` fixo do item vinha do shadcn e passava por cima do padding da size:
 * um item de 28px de altura saía com 38 de largura e o par virava dois
 * retângulos. Zerar só o padding também não serve — o `min-w-0` logo acima mata
 * o `min-w-*` da size, e o item encolhia até a largura do ícone. Fixar a
 * largura na altura resolve os dois: a folga fica igual nos quatro lados.
 */
const ICON_ONLY: Record<string, string> = {
  md: "[&:has(>svg:only-child)]:w-9 [&:has(>svg:only-child)]:min-w-9",
  default: "[&:has(>svg:only-child)]:w-9 [&:has(>svg:only-child)]:min-w-9",
  sm: "[&:has(>svg:only-child)]:w-8 [&:has(>svg:only-child)]:min-w-8",
  xs: "[&:has(>svg:only-child)]:w-7 [&:has(>svg:only-child)]:min-w-7",
  "2xs": "[&:has(>svg:only-child)]:w-6 [&:has(>svg:only-child)]:min-w-6",
  lg: "[&:has(>svg:only-child)]:w-10 [&:has(>svg:only-child)]:min-w-10",
};

function ToggleGroupItem({
  className,
  children,
  variant,
  size,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item> &
  VariantProps<typeof toggleVariants>) {
  const context = React.useContext(ToggleGroupContext);
  const resolvedSize = context.size || size || "default";

  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      data-variant={context.variant || variant}
      data-size={context.size || size}
      data-spacing={context.spacing}
      className={cn(
        toggleVariants({
          variant: context.variant || variant,
          size: context.size || size,
        }),
        "w-auto min-w-0 shrink-0 focus:z-10 focus-visible:z-10",
        LABEL_PAD[resolvedSize],
        /* O `:has` só casa quando o ícone é o ÚNICO filho — item com rótulo
           fica com o LABEL_PAD da size. Ver ICON_ONLY acima. */
        "[&:has(>svg:only-child)]:px-0",
        ICON_ONLY[resolvedSize],
        "data-[spacing=0]:rounded-none data-[spacing=0]:shadow-none data-[spacing=0]:first:rounded-l-md data-[spacing=0]:last:rounded-r-md data-[spacing=0]:data-[variant=outline]:border-l-0 data-[spacing=0]:data-[variant=outline]:first:border-l",
        className,
      )}
      {...props}
    >
      {children}
    </ToggleGroupPrimitive.Item>
  );
}

export { ToggleGroup, ToggleGroupItem };


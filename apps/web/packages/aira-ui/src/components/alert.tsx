import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

/**
 * Alert Component
 *
 * Grid layout: 2 colunas (ícone | conteúdo), 2 linhas (título | descrição).
 * row-start / col-start explícitos evitam que o ícone se alinhe ao bloco inteiro.
 *
 * [&_div],[&_span],[&_p],[&_strong],[&_a] com text-current garantem que o reset
 * do globals.css (color: var(--foreground)) não sobrescreva a cor semântica do variant.
 */
const alertVariants = cva(
  [
    // Layout & forma — base sem padding/text/gap (controlados pelo size)
    "relative w-full rounded-lg border",
    "grid grid-cols-[0_1fr] has-[>svg]:gap-x-3 gap-y-0.5",
    // Ícone: sempre ancorado na linha 1 (título), alinhado ao topo
    "[&>svg]:row-start-1 [&>svg]:self-start [&>svg]:translate-y-0.5",
    // Forçar herança de cor em todos os descendentes (sobrepõe reset do globals.css)
    "[&>svg]:text-current",
    "[&_div]:text-current [&_p]:text-current [&_span]:text-current",
    "[&_strong]:text-current [&_a]:text-current [&_li]:text-current",
  ],
  {
    variants: {
      variant: {
        /** Neutral — usa cores do card/background */
        default:
          "bg-card text-card-foreground border-border",

        /** Error / Destructive — tokens semanticos com opacity mixing */
        destructive:
          "border-destructive/20 bg-destructive/5 text-destructive " +
          "dark:bg-destructive/10 dark:border-destructive/30",

        /** Alias semantico para destructive */
        error:
          "border-destructive/20 bg-destructive/5 text-destructive " +
          "dark:bg-destructive/10 dark:border-destructive/30",

        /** Success — tokens semanticos */
        success:
          "border-success/20 bg-success/5 text-success " +
          "dark:bg-success/10 dark:border-success/30",

        /** Warning — foreground em light (amber-500 e claro demais para texto) */
        warning:
          "border-warning/20 bg-warning/5 text-warning-foreground " +
          "dark:bg-warning/10 dark:text-warning dark:border-warning/30",

        /** Info — tokens semanticos */
        info:
          "border-info/20 bg-info/5 text-info " +
          "dark:bg-info/10 dark:border-info/30",
      },
      size: {
        /** xs — denso, ideal para inline em forms ou status row.
         *  Description em 2xs (10px) — sempre 1 passo abaixo do título. */
        xs:
          "px-2.5 py-1.5 text-xs has-[>svg]:grid-cols-[calc(var(--spacing)*3.5)_1fr] " +
          "[&>svg]:size-3.5 [&_[data-slot=alert-description]]:text-[10px]",
        /** default — padrão para alerts em página */
        default:
          "px-4 py-3 text-sm has-[>svg]:grid-cols-[calc(var(--spacing)*4)_1fr] " +
          "[&>svg]:size-4 [&_[data-slot=alert-description]]:text-xs",
        /** md — destaque, banner de página ou CTA */
        md:
          "px-5 py-4 text-base has-[>svg]:grid-cols-[calc(var(--spacing)*5)_1fr] " +
          "[&>svg]:size-5 [&_[data-slot=alert-description]]:text-sm",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Alert({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(alertVariants({ variant, size }), className)}
      {...props}
    />
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn(
        // col 2, linha 1 — alinhado com o ícone
        "col-start-2 row-start-1 min-h-4 font-medium tracking-tight text-current line-clamp-1",
        className,
      )}
      {...props}
    />
  );
}

function AlertDescription({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn(
        // col 2, linha 2 — abaixo do título; ícone não estica até aqui
        // Tamanho da fonte vem do variant `size` do Alert root (descendant selector).
        "col-start-2 row-start-2 grid justify-items-start gap-1",
        "[&_p]:leading-relaxed text-current opacity-80",
        className,
      )}
      {...props}
    />
  );
}

export { Alert, AlertTitle, AlertDescription };

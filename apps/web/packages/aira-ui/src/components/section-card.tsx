import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import type { LucideIcon } from "lucide-react";

import { cn } from "../lib/utils";

/**
 * SectionCard — a moldura de uma seção com título + ícone.
 *
 * ## As duas formas
 *
 *   - `default` — o wrapper de dashboard: padding uniforme, o título respirando
 *     acima do conteúdo. É o que agrupa charts e blocos de dados.
 *   - `stack` — o card cujo miolo é uma PILHA de blocos. O cabeçalho ganha um
 *     divisor e o miolo perde o padding, para que o que estiver dentro
 *     (CodeBlock, linhas, tabela) encoste na borda em vez de virar caixa dentro
 *     de caixa. É a forma de um card que LISTA — o card de pasta do GitHub, com
 *     os arquivos empilhados por dentro.
 *
 * A escolha é de conteúdo, não de gosto: conteúdo com moldura própria pede
 * `stack`; conteúdo solto (um chart, uma lista de texto) pede `default`.
 *
 * ## Cabeçalho
 *
 * `meta` é o dado discreto ao lado do título (contagem, data); `actions` é o
 * canto direito. Os dois valem nas duas formas — um card que lista quase sempre
 * precisa dizer quantos, e quase sempre tem uma ação sobre o conjunto.
 */

const sectionCardVariants = cva("rounded-[var(--radius-xl)] border border-border bg-card", {
  variants: {
    variant: {
      default: "p-5",
      /* `overflow-hidden` é o que faz o miolo rente respeitar o canto do card —
         sem ele, o primeiro bloco da pilha vaza por cima do raio. */
      stack: "overflow-hidden",
    },
  },
  defaultVariants: { variant: "default" },
});

const sectionCardHeaderVariants = cva(
  "flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-foreground",
  {
    variants: {
      variant: {
        default: "mb-4",
        /* O mesmo tom de cabeçalho do CodeBlock (`bg-muted/40`), porque é a
           mesma função: a barra que nomeia o que está empilhado embaixo. */
        stack: "border-b border-border bg-muted/40 px-4 py-2.5",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

interface SectionCardProps
  extends React.ComponentProps<"div">,
    VariantProps<typeof sectionCardVariants> {
  title: string;
  icon: LucideIcon;
  /** Dado discreto ao lado do título — contagem, data, procedência. */
  meta?: React.ReactNode;
  /** Canto direito do cabeçalho: ações sobre o conjunto. */
  actions?: React.ReactNode;
  /** Classes do miolo. Em `stack` ele nasce sem padding, de propósito. */
  bodyClassName?: string;
}

function SectionCard({
  title,
  icon: Icon,
  meta,
  actions,
  variant,
  className,
  bodyClassName,
  children,
  ...props
}: SectionCardProps) {
  const empilhado = variant === "stack";
  return (
    <div
      data-slot="section-card"
      data-variant={variant ?? "default"}
      className={cn(sectionCardVariants({ variant }), className)}
      {...props}
    >
      <h3 className={cn(sectionCardHeaderVariants({ variant }))}>
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">{title}</span>
        {meta && (
          <span className="shrink-0 text-xs font-normal text-muted-foreground">{meta}</span>
        )}
        {actions && <span className="ml-auto flex shrink-0 items-center gap-1">{actions}</span>}
      </h3>
      {/* O miolo só existe como elemento na forma empilhada, onde ele tem
          padding próprio a zerar. No `default` o children continua filho direto
          do card — é o que preserva o espaçamento de todas as telas que já o
          usam. */}
      {empilhado ? (
        <div className={cn("flex flex-col", bodyClassName)}>{children}</div>
      ) : (
        children
      )}
    </div>
  );
}

export { SectionCard, sectionCardVariants };

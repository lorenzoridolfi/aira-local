import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

const cardVariants = cva(
  "text-card-foreground flex flex-col gap-6 rounded-[var(--radius-xl)]",
  {
    variants: {
      variant: {
        /** Card padrão: border + bg-card. */
        default: "bg-card border",
        /** Card "ghost": sem border, sem fundo — usado quando o Card serve só de
         *  container estrutural sobre uma surface já tematizada (ex: tela de
         *  login centralizada, onde o background da página é o suficiente). */
        ghost: "bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

interface CardProps
  extends React.ComponentProps<"div">,
    VariantProps<typeof cardVariants> {
  /** Quando true, usa Radix Slot pra preservar tag/semântica do filho.
   *  Permite manter `<section>`, `<li>`, `<article>` sob o styling do Card —
   *  evita perder landmarks ARIA e structure de lista. */
  asChild?: boolean;
}

function Card({ className, variant, asChild = false, ...props }: CardProps) {
  const Comp = asChild ? Slot : "div";
  return (
    <Comp
      data-slot="card"
      className={cn(cardVariants({ variant }), className)}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 px-6 pt-6 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6",
        className,
      )}
      {...props}
    />
  );
}

interface CardTitleProps extends React.ComponentProps<"div"> {
  /**
   * "default" (16px) — padrão shadcn.
   * "sm" (14px) — uso em grid de cards uniformes.
   */
  size?: "default" | "sm";
  /**
   * Quando definido, aplica `line-clamp-N` + altura fixa (N × 1.25em) para
   * que cards num grid alinhem mesmo com títulos de tamanhos diferentes.
   */
  lines?: number;
}

function CardTitle({
  className,
  size = "default",
  lines,
  style,
  ...props
}: CardTitleProps) {
  return (
    <h3
      data-slot="card-title"
      className={cn(
        "font-semibold",
        size === "default" && "text-base leading-none",
        size === "sm" && "text-sm",
        lines && "leading-[1.25em] text-left",
        lines === 1 && "line-clamp-1",
        lines === 2 && "line-clamp-2",
        lines === 3 && "line-clamp-3",
        className,
      )}
      style={lines ? { height: `${lines * 1.25}em`, ...style } : style}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <p
      data-slot="card-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className,
      )}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("px-6 [&:last-child]:pb-6", className)}
      {...props}
    />
  );
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex items-center px-6 pb-6 [.border-t]:pt-6", className)}
      {...props}
    />
  );
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
  cardVariants,
};
export type { CardProps };


"use client";

import type { ComponentProps, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Plus } from "lucide-react";

import { cn } from "../lib/utils";
import { Button } from "./button";

/**
 * CatalogCard — o card das grades de catálogo (templates, componentes,
 * dossiês, modos de método): ícone da seção, nome, descrição de até duas
 * linhas e rodapé de contagens, num `<button>`. Vem com a grade
 * (`CatalogGrid`), o fantasma de criar (`CatalogCreateCard`) e as contagens
 * (`CatalogCount`).
 *
 * Difere do `ItemCard` (densidade de lista, `role="button"` num div, seleção)
 * e do `Card` (moldura livre, raio xl). Aqui o raio é `lg` e a medida é a da
 * grade.
 */

/** `auto-fill` com mínimo de 240px: o card nunca chega a 2 × 240px + o vão,
    porque antes disso cabe outra coluna. Linhas iguais: some `auto-rows-fr`. */
export function CatalogGrid({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="catalog-grid"
      className={cn("grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4", className)}
      {...props}
    />
  );
}

const SURFACE = "rounded-lg border border-border bg-card";
const SURFACE_CLICAVEL =
  "outline-none transition-colors hover:border-primary/50 hover:bg-accent/10 focus-visible:ring-2 focus-visible:ring-ring/50";

export interface CatalogCardProps {
  /** O ícone da seção, à esquerda do nome. */
  icon: ReactNode;
  name: string;
  /** O nome acessível, quando diz mais que o nome ("Mapa de impactos, em uso"). */
  label?: string;
  /** À direita do nome (um chip "em uso"). */
  aside?: ReactNode;
  description: ReactNode;
  /** Contagens: `CatalogCount` separadas por `CatalogCountSeparator`. Ausente = o
      card não tem rodapé (a ficha do squad, que lista o entregável sem contar). */
  footer?: ReactNode;
  /** Abre o item: o card inteiro é o botão. Ausente = o card é só leitura, um
      bloco sem hover nem foco, porque não promete clique que não existe. */
  onClick?: () => void;
  className?: string;
}

export function CatalogCard({
  icon,
  name,
  label = name,
  aside,
  description,
  footer,
  onClick,
  className,
}: CatalogCardProps) {
  const conteudo = (
    <>
      <span className="flex items-center gap-2">
        <span className="flex shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>
        <span className="min-w-0 flex-1 truncate text-small font-medium text-foreground">{name}</span>
        {aside}
      </span>
      {/* `pl-6`: o ícone de 16px mais o vão de 8px, para alinhar ao nome. */}
      <span className="line-clamp-2 pl-6 text-caption text-muted-foreground">{description}</span>
      {footer != null && (
        <span className="mt-auto flex items-center gap-1.5 pl-6 text-tiny text-muted-foreground">{footer}</span>
      )}
    </>
  );
  /* Sem rodapé o card mede o conteúdo: a altura mínima existia para as contagens
     assentarem no pé. */
  const caixa = cn(SURFACE, "flex flex-col gap-2 p-4 text-left", footer != null && "min-h-32");
  if (!onClick) {
    return (
      <div data-slot="catalog-card" className={cn(caixa, className)}>
        {conteudo}
      </div>
    );
  }
  return (
    <button
      type="button"
      data-slot="catalog-card"
      onClick={onClick}
      aria-label={label}
      /* `group/catalog-card`: o `aside` pode aparecer só no hover ou no foco
         (o olho da ficha do squad, que abre o entregável desenhado). */
      className={cn(caixa, SURFACE_CLICAVEL, "group/catalog-card", className)}
    >
      {conteudo}
    </button>
  );
}

/** O card fantasma de criar, primeiro da grade, na altura mínima do `CatalogCard`. */
export function CatalogCreateCard({ className, children, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      variant="dashed"
      data-slot="catalog-create-card"
      className={cn("min-h-32 flex-col gap-1.5 rounded-lg [&_svg]:size-5", className)}
      {...props}
    >
      <Plus />
      {children}
    </Button>
  );
}

/** Ícone de quem é contado e o número; a palavra fica só para leitor de tela. */
export function CatalogCount({
  icon: Icon,
  n,
  singular,
  plural,
}: {
  icon: LucideIcon;
  n: number;
  singular: string;
  plural: string;
}) {
  return (
    <span className="inline-flex items-center gap-1">
      <Icon className="size-3 shrink-0" />
      {n}
      <span className="sr-only"> {n === 1 ? singular : plural}</span>
    </span>
  );
}

export function CatalogCountSeparator() {
  return <span aria-hidden="true">·</span>;
}

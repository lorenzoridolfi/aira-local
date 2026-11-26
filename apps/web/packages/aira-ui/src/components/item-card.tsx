"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";
import { Checkbox } from "./checkbox";

/**
 * ItemCard — card representando um item de coleção (persona, user, plan,
 * template, etc). Pareia com `ItemList`/`ItemRow`: mesmo conceito de
 * "elemento de coleção" mas em layout de card (grid/flex) em vez de linha
 * densa.
 *
 * Slots:
 *   - `media`    — leading (Avatar, ícone, miniatura) — consumer controla tamanho
 *   - `title`    — linha primária
 *   - `subtitle` — linha secundária (role, categoria, descrição curta)
 *   - `meta`     — linha extra menor (data, atributos secundários)
 *
 * Variantes:
 *   - `default` (bordered + sem bg): layout vertical, suporta Checkbox top-right
 *   - `compact` (button-like, sem border): layout horizontal denso, ideal pra
 *     sidebars/listas verticais. Estado selected usa bg-primary/10
 *   - `solid`   (bordered + bg-card opaco): grids read-only com hover suave,
 *     sem Checkbox
 */

const itemCardVariants = cva(
  "relative flex w-full min-w-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "flex-col gap-1.5 rounded-md border p-2.5 cursor-pointer hover:border-primary/30 hover:bg-accent/5 data-[selected=true]:border-primary/50 data-[selected=true]:bg-primary/5",
        compact:
          "flex-row items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer hover:bg-accent/10 data-[selected=true]:bg-primary/10 data-[selected=true]:text-primary",
        solid:
          "flex-col gap-1.5 rounded-md border bg-card p-2.5 cursor-pointer hover:border-primary/30",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface ItemCardProps extends VariantProps<typeof itemCardVariants> {
  /** Slot leading — Avatar, Icon ou qualquer ReactNode. Consumer controla o
   *  tamanho (recomendado: size-6 em compact, size-8 em default/solid). */
  media?: React.ReactNode;
  /** Linha primária. */
  title: React.ReactNode;
  /** Linha secundária — geralmente role, profissão ou categoria. */
  subtitle?: React.ReactNode;
  /** Linha extra menor abaixo do subtitle (meta secundária, ex: "42 · Classe B"). */
  meta?: React.ReactNode;
  /** Estado visual de seleção. Em default/solid aplica border-primary +
   *  bg-primary/5; em compact aplica bg-primary/10. */
  selected?: boolean;
  /** Quando provido, renderiza Checkbox top-right (somente variant=default). */
  onCheckedChange?: (checked: boolean) => void;
  /** Click no card todo. */
  onClick?: () => void;
  /** Drag-aware: ativa cursor-grab + repassa onDragStart. */
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}

function ItemCard({
  variant,
  media,
  title,
  subtitle,
  meta,
  selected,
  onCheckedChange,
  onClick,
  draggable,
  onDragStart,
  disabled,
  className,
  "aria-label": ariaLabel,
}: ItemCardProps) {
  const isCompact = variant === "compact";
  const showCheckbox = !isCompact && onCheckedChange !== undefined;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onClick?.();
    }
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-pressed={selected}
      aria-disabled={disabled || undefined}
      aria-label={ariaLabel}
      onClick={disabled ? undefined : onClick}
      onKeyDown={handleKeyDown}
      draggable={draggable}
      onDragStart={onDragStart}
      data-slot="item-card"
      data-selected={selected || undefined}
      className={cn(
        itemCardVariants({ variant }),
        draggable && "cursor-grab active:cursor-grabbing",
        className,
      )}
    >
      {showCheckbox && (
        <span
          className="absolute top-2 right-2 z-10"
          onClick={(e) => e.stopPropagation()}
        >
          <Checkbox
            checked={selected ?? false}
            onCheckedChange={(next) => {
              if (typeof next === "boolean") onCheckedChange(next);
            }}
            className="size-3.5 bg-background dark:bg-foreground/10 shadow-sm"
            aria-label="Selecionar item"
          />
        </span>
      )}
      {media}
      <div
        className={cn(
          "flex flex-col min-w-0 text-left",
          isCompact && "flex-1",
        )}
      >
        <span
          className={cn(
            "font-medium text-foreground truncate",
            isCompact ? "text-[11px]" : "text-xs",
          )}
        >
          {title}
        </span>
        {subtitle && (
          <span className="text-[10px] text-muted-foreground truncate">
            {subtitle}
          </span>
        )}
        {meta && (
          <span className="text-[9px] text-muted-foreground truncate">
            {meta}
          </span>
        )}
      </div>
    </div>
  );
}

export { ItemCard, itemCardVariants };

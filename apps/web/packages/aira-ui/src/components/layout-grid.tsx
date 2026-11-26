"use client";

import * as React from "react";

import { cn } from "../lib/utils";

/**
 * LayoutGrid — primitivo de layout CSS Grid. Responsivo por default:
 * 1 coluna em mobile, `cols` colunas em `sm+`, opcionalmente `lgCols`
 * em `lg+` (telas grandes).
 *
 * Use sempre que precisar de uma grade homogênea de cards/items. Pode
 * receber qualquer ReactNode como filho — não opina sobre o conteúdo.
 *
 * Exemplos:
 *   <LayoutGrid cols={4} gap="sm">
 *     {items.map(i => <CardItemToggle .../>)}
 *   </LayoutGrid>
 *
 *   // 1 col mobile → 2 cols tablet (sm+) → 4 cols desktop (lg+)
 *   <LayoutGrid cols={2} lgCols={4} gap="md">
 *     {kpis.map(k => <MetricCard .../>)}
 *   </LayoutGrid>
 */

type ColCount = 1 | 2 | 3 | 4 | 5 | 6;

// Classes estáticas pra Tailwind capturar no build (sem dynamic class purge).
const COLS_MAP: Record<ColCount, string> = {
  1: "sm:grid-cols-1",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-4",
  5: "sm:grid-cols-5",
  6: "sm:grid-cols-6",
};

const LG_COLS_MAP: Record<ColCount, string> = {
  1: "lg:grid-cols-1",
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
  5: "lg:grid-cols-5",
  6: "lg:grid-cols-6",
};

const GAP_MAP: Record<"xs" | "sm" | "md" | "lg", string> = {
  xs: "gap-1",
  sm: "gap-2",
  md: "gap-3",
  lg: "gap-4",
};

export interface LayoutGridProps extends React.HTMLAttributes<HTMLElement> {
  /** Número de colunas em `sm+` (≥640px). Mobile sempre 1 (responsive). Default: 4. */
  cols?: ColCount;
  /**
   * Override em `lg+` (≥1024px). Opcional. Use quando o número de colunas
   * em telas grandes for diferente do `sm`. Ex: `cols=2 lgCols=4` →
   * 1 mobile → 2 tablet → 4 desktop.
   */
  lgCols?: ColCount;
  /** Spacing entre células. Default: "sm" (gap-2). */
  gap?: "xs" | "sm" | "md" | "lg";
  /** Tag HTML do container. Default: `div`. Use `ul` quando o conteúdo for lista semântica. */
  as?: "div" | "ul" | "ol" | "section";
  children?: React.ReactNode;
}

function LayoutGrid({
  cols = 4,
  lgCols,
  gap = "sm",
  as: Tag = "div",
  className,
  children,
  ...props
}: LayoutGridProps) {
  return (
    <Tag
      data-slot="layout-grid"
      className={cn(
        "grid grid-cols-1",
        COLS_MAP[cols],
        lgCols && LG_COLS_MAP[lgCols],
        GAP_MAP[gap],
        className,
      )}
      {...props}
    >
      {children}
    </Tag>
  );
}

export { LayoutGrid };

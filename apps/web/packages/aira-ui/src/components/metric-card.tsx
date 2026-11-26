"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Info } from "lucide-react";

import { cn } from "../lib/utils";
import { Card } from "./card";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

/**
 * MetricCard — card de KPI para dashboards admin. Renderiza:
 *   - label (texto pequeno muted)
 *   - value (número grande, tabular-nums)
 *   - subtitle opcional (linha auxiliar com tone por trend)
 *   - info icon opcional com tooltip
 *
 * Layout vertical, padding 16px, sem gap entre linhas (linhas usam mt-1
 * explícito). Wrap externo é `<Card>` do DS — herda border + bg-card.
 *
 * Trend mapeia pra cor do subtitle:
 *   - "up" → text-success
 *   - "down" → text-destructive
 *   - "neutral" → text-muted-foreground (default)
 */

const trendVariants = cva("text-xs mt-1", {
  variants: {
    trend: {
      up: "text-success",
      down: "text-destructive",
      neutral: "text-muted-foreground",
    },
  },
  defaultVariants: { trend: "neutral" },
});

export interface MetricCardProps
  extends VariantProps<typeof trendVariants> {
  /** Label da métrica (ex: "MRR", "Custo IA"). */
  label: React.ReactNode;
  /** Valor formatado pelo consumer (BRL, %, contagem). */
  value: React.ReactNode;
  /** Linha auxiliar opcional — geralmente comparativo (ex: "+12% vs mês anterior"). */
  subtitle?: React.ReactNode;
  /** Texto explicativo no tooltip do ícone (i) ao lado do label.
   *  Se omitido, o ícone não renderiza. */
  info?: string;
  className?: string;
}

function MetricCard({
  label,
  value,
  subtitle,
  trend,
  info,
  className,
}: MetricCardProps) {
  return (
    <Card
      data-slot="metric-card"
      className={cn("p-4 gap-0", className)}
    >
      <div className="flex items-center gap-1">
        <p className="text-xs text-muted-foreground">{label}</p>
        {info && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={typeof label === "string" ? `Sobre ${label}` : "Mais informações"}
                className="text-muted-foreground/60 hover:text-muted-foreground transition-colors outline-none"
              >
                <Info className="size-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-[260px] text-xs">
              {info}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      <p className="text-2xl font-semibold tabular-nums mt-1 text-foreground">
        {value}
      </p>
      {subtitle && (
        <p className={trendVariants({ trend })}>{subtitle}</p>
      )}
    </Card>
  );
}

export { MetricCard, trendVariants as metricCardTrendVariants };

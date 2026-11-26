import * as React from "react";
import { ArrowRight, Info } from "lucide-react";

import { cn } from "../lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

type FeedCardVariant = "stacked" | "inline";

interface FeedCardProps {
  title: string;
  /**
   * Free-form node — caller decides tone/typography. Wrap in a styled
   * span when status color is needed (e.g. `<span className={toneText.destructive}>`).
   */
  subtitle?: React.ReactNode;
  /**
   * stacked (default): items separados por divider, padding maior — entradas de
   * duas linhas (nome + detalhes em texto secundário).
   * inline: sem divider, padding menor — listas tipo "nome ........ valor" em uma linha.
   */
  variant?: FeedCardVariant;
  /** Tooltip text shown on the (i) icon next to the title. */
  info?: string;
  items: React.ReactNode[];
  emptyLabel?: string;
  onSeeAll: () => void;
}

function FeedCard({
  title,
  subtitle,
  variant = "stacked",
  info,
  items,
  emptyLabel = "Sem itens",
  onSeeAll,
}: FeedCardProps) {
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSeeAll();
    }
  };

  return (
    <div
      data-slot="feed-card"
      role="button"
      tabIndex={0}
      onClick={onSeeAll}
      onKeyDown={handleKeyDown}
      className="group rounded-[var(--radius-xl)] border border-border bg-card p-4 flex flex-col cursor-pointer transition-colors hover:bg-accent/10 hover:border-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-baseline justify-between gap-2 mb-4">
        <div className="flex items-center gap-1">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {info && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={`Sobre ${title}`}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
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
        {subtitle && <div className="text-[10px]">{subtitle}</div>}
      </div>
      <ul
        className={cn(
          "flex flex-col flex-1",
          variant === "stacked" && "divide-y divide-border",
        )}
      >
        {items.length === 0 ? (
          <li className="text-xs text-muted-foreground py-4 text-center">
            {emptyLabel}
          </li>
        ) : (
          items.map((node, i) => (
            <li
              key={i}
              className={
                variant === "stacked"
                  ? "py-2 first:pt-0 last:pb-0"
                  : "py-1 first:pt-0 last:pb-0"
              }
            >
              {node}
            </li>
          ))
        )}
      </ul>
      <span className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground self-end opacity-0 group-hover:opacity-100 transition-opacity">
        Ver tudo <ArrowRight className="size-3" />
      </span>
    </div>
  );
}

export { FeedCard };

import type { ReactNode } from "react";

import { cn } from "../lib/utils";

interface PageHeaderProps {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** Slot opcional antes do título (avatar, ícone, breadcrumb). */
  leading?: ReactNode;
  className?: string;
}

/**
 * PageHeader — landmark typical de qualquer página, com title + subtitle
 * opcional + área de actions alinhada à direita. Usa tipografia h3 (24px)
 * com font-dm-sans semi-bold do preset de tokens.
 *
 * Subtitle fica em text-xs + muted-foreground/70. Actions são renderizadas
 * em um flex row com gap-2 — receber um `<Button>` ou grupo de buttons.
 *
 * Empilha em mobile (flex-col) e vira row a partir de sm.
 */
export function PageHeader({ title, subtitle, actions, leading, className }: PageHeaderProps) {
  return (
    <div
      data-slot="page-header"
      className={cn(
        "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-8",
        className,
      )}
    >
      <div className="flex items-center gap-3 min-w-0">
        {leading && <div className="shrink-0">{leading}</div>}
        <div className="min-w-0">
          <h1 className="font-dm-sans font-semibold text-[24px] leading-tight tracking-[-0.02em]">
            {title}
          </h1>
          {subtitle && (
            <p className="text-xs text-muted-foreground/70 mt-0.5">{subtitle}</p>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </div>
  );
}

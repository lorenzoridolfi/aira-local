import type { ReactNode } from "react";

import { cn } from "../lib/utils";

interface AvatarItemProps {
  /** Slot leading — Avatar, MjvLogo, ícone. Consumer controla o tamanho. */
  leading: ReactNode;
  /** Linha primária (nome, label). */
  title: ReactNode;
  /** Linha secundária opcional (email, role, tenant). */
  subtitle?: ReactNode;
  /**
   * Densidade.
   * - `sm` — contexto compacto (trigger de menu, sidebar): subtitle em 10px.
   * - `md` — contexto padrão (header de dropdown, identidade aberta): subtitle em 12px.
   */
  size?: "sm" | "md";
  /** Aplica truncate + tooltip nativo (`title=...`) nos spans. Default true. */
  truncate?: boolean;
  className?: string;
}

/**
 * AvatarItem — chip de identidade composto: avatar (slot leading) + título +
 * subtítulo opcional. Padrão display-only (não interativo) — use ItemCard se
 * precisar de role=button, hover/selected, ou checkbox.
 *
 * Trunca por default e expõe o valor completo via atributo `title=` nativo
 * (tooltip do browser) quando o string for primitivo.
 */
function AvatarItem({
  leading,
  title,
  subtitle,
  size = "md",
  truncate = true,
  className,
}: AvatarItemProps) {
  const titleTooltip = truncate && typeof title === "string" ? title : undefined;
  const subtitleTooltip =
    truncate && typeof subtitle === "string" ? subtitle : undefined;

  return (
    <div
      data-slot="avatar-item"
      className={cn("flex items-center gap-3 min-w-0", className)}
    >
      <div className="shrink-0">{leading}</div>
      <div className="flex flex-col min-w-0 flex-1 text-left">
        <span
          className={cn(
            "text-sm font-medium text-foreground",
            truncate && "truncate block",
          )}
          title={titleTooltip}
        >
          {title}
        </span>
        {subtitle && (
          <span
            className={cn(
              "text-muted-foreground",
              size === "md" ? "text-xs" : "text-[10px]",
              truncate && "truncate block",
            )}
            title={subtitleTooltip}
          >
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
}

export { AvatarItem };
export type { AvatarItemProps };

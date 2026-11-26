/**
 * PillToggleGroup — grupo de "tab-like pill buttons" compartilhado.
 *
 * Portado do aira-demo-febraban (perfil demo-febraban). Lá o componente
 * consolida três call-sites; aqui o único consumidor é o ChallengeSuggestions
 * (shape="pill", chips de tema). GroupHeader (review), RespostasView e
 * MobileBlockSelector (research) existem neste repo mas seguem com markup
 * próprio — consolidá-los é trabalho separado, não parte do porte.
 *
 * O shape "rounded" veio junto por ser o mesmo arquivo da origem e por ser a
 * forma que esses três call-sites usariam numa consolidação futura.
 *
 * Vive em apps/web (não em packages/aira-ui) de propósito: o catálogo do
 * design system exige *.preview.tsx para todo componente publicado, e este é
 * um helper app-level, não um primitivo do DS.
 *
 * Variantes de forma:
 *   • "rounded" — rounded-md + borda; ativo = border-primary/50 bg-primary/10.
 *     Count via <Badge size="2xs">; ativo recebe override bg-primary/20.
 *   • "pill" — rounded-full; ativo = bg-primary/10 text-primary border-primary/20,
 *     inativo = border-border (a pill fica delineada mesmo sem seleção).
 *     Count via <span> simples (text-[10px] opacity-70). Suporta role=tablist/tab,
 *     aria-selected, disabled e title.
 *
 * O container NÃO impõe classes de layout próprias — o caller passa o `className`
 * exato (flex-wrap, sticky, overflow-x-auto, etc.), preservando o DOM atual de
 * cada site char-for-char.
 */
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@aira/ui/components/badge";

export interface PillToggleItem {
  value: string;
  label: ReactNode;
  icon?: ReactNode;
  count?: number;
  disabled?: boolean;
  /** Tooltip nativo (usado pelo shape "pill" para itens desabilitados). */
  title?: string;
}

export interface PillToggleGroupProps {
  items: PillToggleItem[];
  value: string;
  onValueChange: (value: string) => void;
  /** "rounded" = look GroupHeader/RespostasView; "pill" = look MobileBlockSelector. */
  shape?: "rounded" | "pill";
  /** className do container (layout fica 100% a cargo do caller). */
  className?: string;
  /** aria-label do container quando shape="pill" (role=tablist). */
  ariaLabel?: string;
  /** Variant do Badge de count (shape "rounded"). Default "default". */
  countBadgeVariant?: ComponentProps<typeof Badge>["variant"];
}

export function PillToggleGroup({
  items,
  value,
  onValueChange,
  shape = "rounded",
  className,
  ariaLabel,
  countBadgeVariant = "default",
}: PillToggleGroupProps) {
  if (shape === "pill") {
    return (
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={className}
      >
        {items.map((item) => {
          const active = value === item.value;
          const disabled = item.disabled ?? false;
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={disabled}
              onClick={() => onValueChange(item.value)}
              title={item.title}
              className={cn(
                "shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5",
                "text-xs font-medium transition-colors",
                "border border-transparent",
                active
                  ? "bg-primary/10 text-primary border-primary/20"
                  : "border-border bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground",
                disabled && "opacity-40 cursor-not-allowed hover:bg-muted/40",
              )}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.count !== undefined && (
                <span className="tabular-nums text-[10px] opacity-70">{item.count}</span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  // shape === "rounded"
  return (
    <div className={className}>
      {items.map((item) => {
        const isActive = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            onClick={() => onValueChange(item.value)}
            aria-pressed={isActive}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-all outline-none",
              "focus-visible:ring-2 focus-visible:ring-ring/50",
              isActive
                ? "border-primary/50 bg-primary/10 text-foreground"
                : "border-border bg-card text-muted-foreground hover:border-accent/40 hover:bg-accent/10 hover:text-foreground",
            )}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <Badge
                variant={countBadgeVariant}
                size="2xs"
                className={cn("tabular-nums", isActive && "bg-primary/20 text-foreground")}
              >
                {item.count}
              </Badge>
            )}
          </button>
        );
      })}
    </div>
  );
}

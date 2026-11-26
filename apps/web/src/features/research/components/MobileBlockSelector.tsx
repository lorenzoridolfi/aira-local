/**
 * MobileBlockSelector — pills horizontais pra escolher bloco em <md.
 * Substitui o Sheet drawer da ResearchSidebar em modo dashboard.
 *
 * Em desktop a sidebar segue como única navegação. Aqui é mobile-only
 * (componente render `null` se não for mobile, mas o parent geralmente
 * envolve em md:hidden).
 */
import { Users, MapPin, Brain } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { BLOCK_LABELS, type BlockId } from "./blocks/types";

const BLOCK_ICONS: Record<BlockId, LucideIcon> = {
  demographic: Users,
  contextual: MapPin,
  behavioral: Brain,
};

interface BlockItem {
  id: BlockId;
  count: number;
}

interface MobileBlockSelectorProps {
  blocks: BlockItem[];
  activeBlock?: BlockId;
  onSelectBlock: (id: BlockId) => void;
  className?: string;
}

export function MobileBlockSelector({
  blocks,
  activeBlock,
  onSelectBlock,
  className,
}: MobileBlockSelectorProps) {
  return (
    <div
      role="tablist"
      aria-label="Blocos de atributos"
      className={cn(
        "flex items-center gap-1.5 overflow-x-auto",
        "[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {blocks.map(({ id, count }) => {
        const Icon = BLOCK_ICONS[id];
        const disabled = count === 0;
        const active = activeBlock === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={disabled}
            onClick={() => onSelectBlock(id)}
            title={disabled ? "Sem atributos nesta categoria" : undefined}
            className={cn(
              "shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5",
              "text-xs font-medium transition-colors",
              "border border-transparent",
              active
                ? "bg-primary/10 text-primary border-primary/20"
                : "bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground",
              disabled && "opacity-40 cursor-not-allowed hover:bg-muted/40",
            )}
          >
            <Icon className="size-3.5 shrink-0" />
            <span>{BLOCK_LABELS[id]}</span>
            <span className="tabular-nums text-[10px] opacity-70">{count}</span>
          </button>
        );
      })}
    </div>
  );
}

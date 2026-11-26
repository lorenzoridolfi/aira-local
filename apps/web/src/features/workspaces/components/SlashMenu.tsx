/**
 * SlashMenu — apresentação do menu de barra "/" (lista de destinos do composer).
 *
 * Só renderiza a lista; toda a lógica (abrir, filtrar, teclado) vem do
 * useSlashCommands. Fica acima do input (bottom-full), fundo opaco (bg-popover,
 * pois --card é translúcido no tema) e largura pelo conteúdo.
 */

import type { ComponentType } from "react";
import { Check } from "lucide-react";
import { CirclePile } from "@/components/icons/circle-pile";
import { cn } from "@/lib/utils";
import type { SlashCommandOption } from "./use-slash-commands";

interface SlashMenuProps {
  matches: SlashCommandOption[];
  activeIndex: number;
  selectedId?: string | null;
  onSelect: (id: string) => void;
  /** Move o item ativo no hover. */
  onHover: (index: number) => void;
  /** Ícone leading de cada item (default: circle-pile, o ícone de squad). */
  icon?: ComponentType<{ className?: string }>;
}

export function SlashMenu({
  matches,
  activeIndex,
  selectedId,
  onSelect,
  onHover,
  icon: Icon = CirclePile,
}: SlashMenuProps) {
  return (
    <div // NOSONAR
      // Combobox customizado (padrão WAI-ARIA listbox/option): ícone leading,
      // checkmark do selecionado e highlight de hover que <select>/<option>
      // nativos não suportam. A sugestão do S6819 não se aplica sem perder a UI.
      role="listbox"
      className="absolute bottom-full left-0 z-50 mb-2 w-max min-w-56 max-w-xs overflow-hidden rounded-xl border border-border bg-popover shadow-md animate-in fade-in slide-in-from-bottom-1 duration-150"
    >
      <ul className="max-h-64 overflow-y-auto p-1">
        {matches.map((o, i) => (
          <li key={o.id}>
            <button // NOSONAR
              type="button"
              role="option"
              aria-selected={i === activeIndex}
              // onMouseDown (não onClick) + preventDefault: seleciona antes do
              // blur do textarea, senão o menu some antes do clique registrar.
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(o.id);
              }}
              onMouseEnter={() => onHover(i)}
              className={cn(
                "flex w-full items-center gap-1.5 rounded-md px-2.5 py-2 text-left text-sm text-foreground transition-colors",
                i === activeIndex ? "bg-accent/10" : "hover:bg-accent/5",
              )}
            >
              <Icon className="size-3.5 shrink-0 text-foreground" />
              <span className="truncate">{o.label}</span>
              {o.id === selectedId && <Check className="ml-auto size-3 shrink-0 text-primary" />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

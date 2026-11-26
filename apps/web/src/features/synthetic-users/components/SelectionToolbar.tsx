/**
 * SelectionToolbar.tsx — barra de ações compartilhada quando o usuário tem
 * itens selecionados em grids de personas/criações. Renderiza label de
 * contagem e um slot livre para botões específicos da página.
 */

import type { ReactNode } from "react";

interface SelectionToolbarProps {
  /** Label de contagem renderizada à esquerda. Ex.: "3 selecionados" ou "12 amostras selecionadas". */
  countLabel: ReactNode;
  /** Total numérico usado para exibir a barra. */
  count: number;
  /** Ações específicas da página. */
  children?: ReactNode;
}

export function SelectionToolbar({
  countLabel,
  children,
}: SelectionToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Ações da seleção"
      className="flex items-center gap-2"
    >
      <span
        className="text-xs text-muted-foreground tabular-nums"
        aria-live="polite"
        aria-atomic="true"
      >
        {countLabel}
      </span>
      {children}
    </div>
  );
}

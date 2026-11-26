/**
 * EntityCard.tsx — Primitivas headless (sem dados) que capturam o "chrome"
 * compartilhado por PersonaCard/QualiCard (grid) e PersonaListItem/QualiListItem
 * (lista). Centraliza o esqueleto repetido verbatim entre esses cards:
 *
 *  - card relativo com hover-reveal do cluster de ações
 *  - cluster de ações absoluto no canto superior direito
 *  - estilo de seleção (`isSelected`)
 *  - rodapé (badge + count)
 *  - slot de mídia (AvatarGroup ou ícone Quali)
 *
 * São puramente de apresentação: navegação, hidratação de contexto, dropdowns,
 * diálogos de confirmação etc. ficam no wrapper de cada feature. O objetivo é
 * reproduzir o DOM/classes/comportamento EXATOS dos cards originais — qualquer
 * conteúdo variável é passado por slot e renderizado como veio.
 */

import * as React from "react";

import { Card } from "@aira/ui/components/card";
import { cn } from "@/lib/utils";

/* ── Grid card ─────────────────────────────────────────── */

interface EntityCardProps {
  /** Marca o card como selecionado (borda/realce + cluster de ações sempre visível). */
  isSelected?: boolean;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
  /**
   * Suporte a teclado quando o card inteiro é acionável (ex.: abrir a sessão do
   * histórico). Opcionais e sem default: usos que não os passam mantêm o DOM
   * exato de antes — o card só vira "button" acessível quando quem o rende opta.
   */
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  role?: React.AriaRole;
  tabIndex?: number;
  ariaLabel?: string;
  /**
   * Cluster de ações (dropdown, checkbox, etc.) no canto superior direito.
   * Renderizado dentro do wrapper absoluto com hover-reveal.
   */
  actions?: React.ReactNode;
  /**
   * Bloco de mídia (AvatarGroup, ícone Quali + label, …). Renderizado como veio,
   * incluindo seu próprio wrapper/espacamento (ex: `mb-3`).
   */
  media?: React.ReactNode;
  /** Título do card. Tipicamente um `<CardTitle size="sm" lines={2}>…`. */
  title?: React.ReactNode;
  /**
   * Rodapé do card. Renderizado dentro do wrapper
   * `flex items-center justify-between w-full mt-auto pt-2 gap-2`.
   */
  footer?: React.ReactNode;
  /** Sobrescreve o `pt-*` do wrapper do rodapé quando necessário. */
  footerClassName?: string;
  className?: string;
}

/**
 * Esqueleto do card de grid. Reproduz, byte a byte, o chrome de
 * PersonaCard/QualiCard. Sem lógica de dados.
 */
export function EntityCard({
  isSelected = false,
  onClick,
  onKeyDown,
  role,
  tabIndex,
  ariaLabel,
  actions,
  media,
  title,
  footer,
  footerClassName,
  className,
}: EntityCardProps) {
  return (
    <Card
      className={cn(
        "relative flex flex-col items-start h-full overflow-hidden group cursor-pointer border-border bg-card transition-all duration-300 hover:bg-accent/10 hover:border-primary/50 gap-0 p-4 rounded-lg",
        isSelected && "border-primary bg-primary/5",
        className
      )}
      onClick={onClick}
      onKeyDown={onKeyDown}
      role={role}
      tabIndex={tabIndex}
      aria-label={ariaLabel}
    >
      {actions != null && (
        <div
          className={cn(
            "absolute top-2 right-3 z-10 flex items-center gap-0.5 transition-opacity duration-200",
            isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          )}
        >
          {actions}
        </div>
      )}

      {media}
      {title}

      {footer != null && (
        <div className={cn("flex items-center justify-between w-full mt-auto pt-2 gap-2", footerClassName)}>
          {footer}
        </div>
      )}
    </Card>
  );
}

/* ── List row ──────────────────────────────────────────── */

interface EntityListItemProps {
  isSelected?: boolean;
  isFirst?: boolean;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLButtonElement>;
  className?: string;
  children?: React.ReactNode;
}

/**
 * Esqueleto da linha de lista. Reproduz o wrapper `role="button"` com o chrome
 * de hover/seleção/borda de PersonaListItem/QualiListItem. O conteúdo interno
 * (rows mobile/desktop, badge, ações, count, diálogos) é passado como children,
 * pois a composição varia por feature e contém lógica própria.
 */
export function EntityListItem({
  isSelected = false,
  isFirst = false,
  onClick,
  onKeyDown,
  className,
  children,
}: EntityListItemProps) {
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={cn(
        "group flex w-full flex-col md:flex-row md:items-center gap-1.5 md:gap-3 px-4 py-3 bg-card hover:bg-accent/10 cursor-pointer transition-colors duration-200 text-left",
        !isFirst && "border-t border-border",
        isSelected && "bg-primary/5",
        className
      )}
    >
      {children}
    </button>
  );
}

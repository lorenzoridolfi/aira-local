"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { Chip } from "../components/chip";
import { Button } from "../components/button";

/**
 * TagList — lista de Chips removíveis + botão "+" para adicionar.
 *
 * Composição canônica para multi-seleção dinâmica (atributos de persona,
 * fontes de informação, frequências, etc.). NÃO é um componente novo — é
 * apenas Chip (action="remove") repetido + Button (size="icon-2xs"
 * variant="ghost") com ícone Plus.
 *
 * O `+` é Button por design — é um disparador externo (abre input/menu de
 * adição), não cabe semanticamente dentro do Chip.
 *
 * Casos canônicos:
 *   • Atributos demográficos editáveis (Carro 42%, Trabalho 28% × Casa 12% +)
 *   • Lista de emails de convite (email@x.com × email@y.com × +)
 *   • Fontes/canais selecionáveis (Rádio 20 | Streaming 18 | + )
 */

export type TagListItem = {
  id: string;
  label: React.ReactNode;
};

export type TagListProps = {
  items: readonly TagListItem[];
  /**
   * Disparado ao clicar no X de um chip. Se omitido, os chips ficam read-only
   * (action="none" — sem botão remover).
   */
  onRemove?: (id: string) => void;
  /**
   * Disparado ao clicar no botão "+". Se omitido, o botão "+" não aparece.
   */
  onAdd?: () => void;
  size?: "xs" | "sm" | "md";
  /** aria-label do botão "+". Default: "Adicionar". */
  addLabel?: string;
  /** Variant visual dos chips. Default: "default". */
  variant?: "default" | "outline" | "muted";
  className?: string;
};

export function TagList({
  items,
  onRemove,
  onAdd,
  size = "sm",
  addLabel = "Adicionar",
  variant = "default",
  className,
}: TagListProps) {
  return (
    <div className={["flex flex-wrap items-center gap-2", className].filter(Boolean).join(" ")}>
      {items.map((item) => (
        <Chip
          key={item.id}
          variant={variant}
          size={size}
          action={onRemove ? "remove" : "none"}
          onAction={onRemove ? () => onRemove(item.id) : undefined}
        >
          {item.label}
        </Chip>
      ))}
      {onAdd && (
        <Button
          type="button"
          variant="ghost"
          size="icon-2xs"
          aria-label={addLabel}
          onClick={onAdd}
        >
          <Plus />
        </Button>
      )}
    </div>
  );
}

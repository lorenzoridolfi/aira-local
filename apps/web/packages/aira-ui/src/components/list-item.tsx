"use client";

import * as React from "react";

import { cn } from "../lib/utils";

/**
 * ListItem — primitivo de composição "linha de lista" reusável.
 *
 * Estrutura: leading (avatar/ícone) + bloco central (title + subtitle?) +
 * trailing (badge/ação/chevron). Pure layout — não decide o elemento
 * externo (button, link, li, DropdownMenuItem, SidebarMenuButton, td).
 * Consumidor escolhe o container e o estado (selected, hover, focus).
 *
 * Use em qualquer lugar onde aparece avatar+nome (+subtítulo/trailing):
 *   - ClientesCard dropdown items
 *   - SettingsAside tenant buttons
 *   - UserMenu trigger
 *   - MembersList rows (futuro, quando §3.4 do design doc for implementada)
 *
 * Para items com accordion expansível, use `ItemList`/`ItemRow` em vez.
 */
export interface ListItemProps {
  /** Conteúdo à esquerda — tipicamente Avatar, ícone ou wordmark. */
  leading?: React.ReactNode;
  /** Linha 1 — texto principal (nome, label). Tipografia herdada do contexto. */
  title: React.ReactNode;
  /** Linha 2 — texto secundário opcional (email, status). */
  subtitle?: React.ReactNode;
  /** Conteúdo à direita — badge, ação inline, chevron, etc. */
  trailing?: React.ReactNode;
  className?: string;
}

function ListItem({ leading, title, subtitle, trailing, className }: ListItemProps) {
  return (
    <span
      data-slot="list-item"
      className={cn("flex items-center gap-2 min-w-0 text-left", className)}
    >
      {leading && (
        <span data-slot="list-item-leading" className="shrink-0">
          {leading}
        </span>
      )}
      <span data-slot="list-item-content" className="flex flex-col min-w-0 flex-1">
        <span data-slot="list-item-title" className="truncate">
          {title}
        </span>
        {subtitle && (
          <span
            data-slot="list-item-subtitle"
            className="truncate text-xs text-muted-foreground"
          >
            {subtitle}
          </span>
        )}
      </span>
      {trailing && (
        <span data-slot="list-item-trailing" className="shrink-0">
          {trailing}
        </span>
      )}
    </span>
  );
}

export { ListItem };

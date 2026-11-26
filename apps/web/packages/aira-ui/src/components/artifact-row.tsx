"use client";

import type { ReactNode } from "react";
import { ChevronRight, CircleX, MoreVertical } from "lucide-react";
import { cn } from "../lib/utils";
import { Checkbox } from "./checkbox";
import { RadioGroup, RadioGroupItem } from "./radio-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";

/**
 * ArtifactRow — apresentação em LINHA do item de artefato canônico. Slots:
 *   [seleção leading?] [leading icon/avatar] [label · meta] [trailing: seleção/ações]
 *
 * Genérica e agnóstica de domínio — irmã de `ListItem`/`AvatarItem` na família
 * "Item", mas com seleção em árvore (estado `indeterminate`), expand de pasta e
 * ações no hover. É a unidade de linha consumida pelo pattern `ArtifactTree`.
 *
 * Seleção pode ficar à esquerda (persistente, listas/picker) ou à direita
 * (hover + persiste quando marcada, painel de base de conhecimento). As ações à
 * direita (⋮ more, remover, textAction) aparecem no hover (desktop) e convivem
 * com a seleção. Uma linha pode ser pasta (`expandable`): o corpo expande/recolhe.
 */

export type ArtifactItemSize = "xs" | "sm" | "md";

/** Controle de seleção do item (esquerda persistente OU direita hover). */
export interface ArtifactRowSelection {
  kind?: "checkbox" | "radio";
  checked: boolean | "indeterminate";
  onChange: (checked: boolean) => void;
  /**
   * leading = sempre visível (listas de gestão, picker);
   * trailing = aparece no hover e permanece quando marcado (painel KB).
   */
  position?: "leading" | "trailing";
}

/** Ação do menu ⋮ (IconButtonMore) — hover no desktop. */
export interface ArtifactRowAction {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  tone?: "default" | "destructive";
}

const INDENT_STEP = 16; // px por nível
const ROW_INSET = 8; // respiro à esquerda — conteúdo não encosta na borda do realce/modal

/* `xs` tem piso de 28px (`min-h-7`), a altura do ⋮ e do `Button size="xs"`:
   sem ele a linha com ⋮ media 28px e a sem ⋮ 24px, e a mesma árvore parecia
   ter dois tamanhos. O chevron é `size-3.5` para casar com os ícones de linha
   do app (`tree-icons.tsx`). */
const SIZE: Record<ArtifactItemSize, { py: string; text: string; gap: string; cb: "xs" | "sm"; icon: string }> = {
  xs: { py: "min-h-7 py-1", text: "text-xs", gap: "gap-1.5", cb: "xs", icon: "size-3.5" },
  sm: { py: "py-2", text: "text-sm", gap: "gap-2", cb: "sm", icon: "size-3.5" },
  md: { py: "py-2.5", text: "text-[15px]", gap: "gap-2.5", cb: "sm", icon: "size-4" },
};

export interface ArtifactRowProps {
  label: string;
  size?: ArtifactItemSize;
  leading?: ReactNode;
  meta?: ReactNode;
  selection?: ArtifactRowSelection;
  actions?: ArtifactRowAction[];
  /** Conteúdo exibido NO slot do ⋮ quando a linha está em repouso (ex.: badge
      de contagem de uma pasta); hover/menu aberto troca pelo ⋮. Só faz sentido
      junto de `actions`. */
  actionsIdle?: ReactNode;
  onRemove?: () => void;
  textAction?: { label: string; onClick: () => void };
  selected?: boolean;
  onActivate?: () => void;
  level?: number;
  expandable?: boolean;
  open?: boolean;
  onToggleOpen?: () => void;
}

export function ArtifactRow({
  label,
  size = "sm",
  leading,
  meta,
  selection,
  actions,
  actionsIdle,
  onRemove,
  textAction,
  selected = false,
  onActivate,
  level = 0,
  expandable = false,
  open = false,
  onToggleOpen,
}: ArtifactRowProps) {
  const s = SIZE[size];

  // Precedência do clique no corpo: expandir > preview > selecionar.
  const handleBody = () => {
    if (expandable) onToggleOpen?.();
    else if (onActivate) onActivate();
    else if (selection) selection.onChange(selection.checked !== true);
  };

  const selectionControl = selection ? <SelectionControl label={label} size={s.cb} selection={selection} /> : null;
  const hoverCls = "opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100";

  // Sem nada à direita (⋮, remover, ação de texto, seleção trailing), a linha
  // recua também do lado direito: o `meta` e o texto não encostam na borda do
  // realce. Com um botão ali, a caixa dele já é o respiro.
  const comTrailing =
    selection?.position === "trailing" || !!textAction || !!onRemove || (!!actions && actions.length > 0);

  return (
    <div
      className={cn(
        "group flex items-center rounded-md transition-colors",
        s.gap,
        selected ? "bg-accent/10" : "hover:bg-accent/10",
      )}
      style={{ paddingLeft: ROW_INSET + level * INDENT_STEP, paddingRight: comTrailing ? 0 : ROW_INSET }}
    >
      {selection?.position !== "trailing" && selectionControl}

      <button
        type="button"
        onClick={handleBody}
        aria-expanded={expandable ? open : undefined}
        /* A linha acesa é "onde se está" (a pasta aberta, o item em detalhe),
           e `aria-current` é o que diz isso a quem não vê o realce. */
        aria-current={selected ? "true" : undefined}
        className={cn(
          "flex min-w-0 flex-1 items-center rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          s.gap,
          s.py,
          s.text,
        )}
      >
        {expandable && (
          <ChevronRight
            className={cn("shrink-0 text-muted-foreground transition-transform", s.icon, open && "rotate-90")}
          />
        )}
        {leading}
        <span className="min-w-0 flex-1 truncate">{label}</span>
      </button>

      {meta && <span className="shrink-0 text-xs text-muted-foreground">{meta}</span>}

      {selection?.position === "trailing" && (
        <span className={cn("shrink-0", selection.checked === false && hoverCls)}>{selectionControl}</span>
      )}

      {textAction && (
        <button
          type="button"
          onClick={textAction.onClick}
          className={cn("shrink-0 rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground", hoverCls)}
        >
          {textAction.label}
        </button>
      )}

      {onRemove && (
        <button
          type="button"
          aria-label="Remover"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive",
            hoverCls,
          )}
        >
          <CircleX className="size-4" />
        </button>
      )}

      {actions && actions.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Mais opções"
              onClick={(e) => e.stopPropagation()}
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent/20 hover:text-foreground",
                // Com actionsIdle, o slot fica sempre visível: mostra o idle em
                // repouso e vira o ⋮ no hover, foco ou menu aberto.
                actionsIdle
                  ? "[&:focus-visible>svg]:block [&:focus-visible>span]:hidden [&[data-state=open]>span]:hidden [&[data-state=open]>svg]:block"
                  : hoverCls,
              )}
            >
              {actionsIdle && (
                <span className="text-xs group-hover:hidden">{actionsIdle}</span>
              )}
              <MoreVertical
                className={cn("size-3.5", actionsIdle && "hidden group-hover:block")}
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent size="xs" align="end" className="w-44">
            {actions.map((action) => (
              <DropdownMenuItem
                key={action.id}
                onSelect={action.onSelect}
                className={cn(
                  action.tone === "destructive" &&
                    "text-destructive focus:bg-destructive/10 focus:text-destructive",
                )}
              >
                {action.icon}
                {action.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

function SelectionControl({
  label,
  size,
  selection,
}: {
  label: string;
  size: "xs" | "sm";
  selection: ArtifactRowSelection;
}) {
  const ariaLabel = `Selecionar ${label}`;
  if (selection.kind === "radio") {
    return (
      <RadioGroup
        value={selection.checked === true ? "on" : ""}
        className="shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <RadioGroupItem value="on" aria-label={ariaLabel} onClick={() => selection.onChange(true)} />
      </RadioGroup>
    );
  }
  return (
    <Checkbox
      size={size}
      checked={selection.checked}
      aria-label={ariaLabel}
      onClick={(e) => e.stopPropagation()}
      onCheckedChange={(value) => selection.onChange(value === true)}
      className="shrink-0"
    />
  );
}

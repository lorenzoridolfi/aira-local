"use client";

import * as React from "react";

import { cn } from "../lib/utils";
import { Checkbox } from "./checkbox";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  type AccordionSize,
} from "./accordion";

/**
 * CheckboxAccordion — accordion estilizado para listas de seleção:
 * cada item tem um Checkbox no header + título clicável que abre o conteúdo.
 *
 * v3.1.0 — herda `size` do Accordion base. Padding-x do wrapper, tamanho do
 * checkbox e padding-left do content escalam juntos pra manter o label
 * sempre alinhado com a coluna do checkbox.
 *
 * Composto sobre Accordion: ganha automaticamente variant ("default" |
 * "card" | "card-muted"), spacing ("stacked" | "loose") e size.
 */

export interface CheckboxAccordionItem {
  id: string;
  label: string;
  fields: string[];
}

export interface CheckboxAccordionProps {
  items: CheckboxAccordionItem[];
  /** IDs dos itens com checkbox marcado (controlado). */
  checkedIds?: string[];
  /** Chamado quando um checkbox muda de estado. */
  onCheckedChange?: (id: string, checked: boolean) => void;
  /** IDs dos accordion items abertos por padrão. */
  defaultValue?: string[];
  /** Variant do AccordionItem. */
  variant?: "default" | "card" | "card-muted";
  /** Spacing do Accordion raiz. */
  spacing?: "stacked" | "loose";
  /** Size cascateado para Accordion + Checkbox + paddings internos. */
  size?: AccordionSize;
  className?: string;
  /** Sobrescreve classes do trigger interno. */
  triggerClassName?: string;
}

// ── Size-aware internal layout ────────────────────────────────────────────
const WRAPPER_LAYOUT: Record<AccordionSize, string> = {
  xs: "gap-1.5 px-2",
  sm: "gap-2 px-2.5",
  md: "gap-2 px-3",
  lg: "gap-2.5 px-4",
};

const CHECKBOX_SIZE: Record<AccordionSize, string> = {
  xs: "size-3",
  sm: "size-3.5",
  md: "size-3.5",
  lg: "size-4",
};

const TRIGGER_INNER_PY: Record<AccordionSize, string> = {
  xs: "py-1.5",
  sm: "py-2",
  md: "py-2",
  lg: "py-2.5",
};

const CONTENT_INDENT: Record<AccordionSize, string> = {
  // pl = checkbox-width + wrapper.gap + wrapper.px (alinha label)
  xs: "pl-[26px] pr-2",
  sm: "pl-[30px] pr-2.5",
  md: "pl-8 pr-3",
  lg: "pl-[42px] pr-4",
};

const CONTENT_PB: Record<AccordionSize, string> = {
  xs: "pb-2",
  sm: "pb-2.5",
  md: "pb-2.5",
  lg: "pb-3",
};

function CheckboxAccordion({
  items,
  checkedIds = [],
  onCheckedChange,
  defaultValue,
  variant = "default",
  spacing = "stacked",
  size = "md",
  className,
  triggerClassName,
}: CheckboxAccordionProps) {
  const checkedSet = new Set(checkedIds);

  return (
    <Accordion
      type="multiple"
      spacing={spacing}
      size={size}
      defaultValue={defaultValue}
      className={cn("w-full", className)}
    >
      {items.map((item) => (
        <AccordionItem key={item.id} value={item.id} variant={variant}>
          <div className={cn("flex items-center", WRAPPER_LAYOUT[size])}>
            {/* stopPropagation evita que o clique no checkbox abra/feche o accordion */}
            <Checkbox
              checked={checkedSet.has(item.id)}
              onClick={(e) => e.stopPropagation()}
              onCheckedChange={(checked) =>
                onCheckedChange?.(item.id, checked === true)
              }
              className={cn("shrink-0", CHECKBOX_SIZE[size])}
              aria-label={`Selecionar ${item.label}`}
            />
            <AccordionTrigger
              variant="ghost"
              className={cn(
                "font-normal px-0 hover:bg-transparent hover:text-foreground data-[state=open]:text-foreground",
                TRIGGER_INNER_PY[size],
                triggerClassName,
              )}
            >
              <span className="truncate">{item.label}</span>
            </AccordionTrigger>
          </div>
          <AccordionContent
            className={cn(
              "text-muted-foreground leading-relaxed break-words",
              CONTENT_INDENT[size],
              variant === "default" && cn("pt-0", CONTENT_PB[size]),
            )}
          >
            {item.fields.join(", ")}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

export { CheckboxAccordion };

"use client";

import * as React from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "../lib/utils";
import {
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "../components/accordion";

/**
 * SidebarAccordion — disclosure compacto otimizado para sidebars.
 *
 * Composição sobre AccordionItem + AccordionTrigger + AccordionContent
 * (variant="ghost") com:
 *   • Tipografia text-tiny (10px) — densidade para sidebars
 *   • Padding compacto py-2 px-2 -mx-2 (alinha com items irmãos)
 *   • Slots: icon (lucide), count (numérico/string antes do label), label, children
 *
 * Sempre deve ser usado dentro de um <Accordion type="multiple"> raiz —
 * mantém a semântica Radix de grupo.
 *
 * Cuidado: este pattern NÃO suporta variant="card" do AccordionItem —
 * para sidebars com cards isolados use Accordion+AccordionItem direto.
 */

export interface SidebarAccordionItemProps {
  value: string;
  icon?: LucideIcon;
  label: React.ReactNode;
  /** Número exibido antes do label (ex: contagem de items, badge numérico). */
  count?: number | string;
  onTriggerClick?: () => void;
  children: React.ReactNode;
  /** Quando true, remove o pt-3/pb-3 default do conteúdo. */
  tightContent?: boolean;
  contentClassName?: string;
  className?: string;
}

export function SidebarAccordionItem({
  value,
  icon: Icon,
  label,
  count,
  onTriggerClick,
  children,
  tightContent,
  contentClassName,
  className,
}: SidebarAccordionItemProps) {
  return (
    <AccordionItem value={value} className={cn("border-none", className)}>
      <AccordionTrigger
        onClick={onTriggerClick}
        className="w-full min-w-0 py-2 px-2 -mx-2 gap-2 items-center overflow-hidden rounded-md text-tiny font-medium text-secondary-foreground hover:no-underline hover:bg-accent/10 hover:text-accent-foreground transition-colors data-[state=open]:text-foreground"
      >
        <span className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
          {Icon && <Icon className="size-3 shrink-0" />}
          {count !== undefined && (
            <span className="tabular-nums text-muted-foreground shrink-0">
              {count}
            </span>
          )}
          <span className="truncate min-w-0 flex-1">{label}</span>
        </span>
      </AccordionTrigger>
      <AccordionContent
        className={cn(!tightContent && "pt-3 pb-3", contentClassName)}
      >
        {children}
      </AccordionContent>
    </AccordionItem>
  );
}

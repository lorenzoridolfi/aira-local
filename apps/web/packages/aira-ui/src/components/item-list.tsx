"use client";

import * as React from "react";
import * as AccordionPrimitive from "@radix-ui/react-accordion";
import { ChevronRight } from "lucide-react";

import { cn } from "../lib/utils";

/**
 * ItemList — accordion genérico de items com slots compostos (icon / title /
 * meta / subtitle / children expansível). Antes era `LogList` — renomeado
 * pra refletir o uso genérico (members, tenants, eventos, audit, jobs etc),
 * já que o pattern não é exclusivo de logs.
 *
 * Pattern: chevron-left + ícone opcional + 2 linhas (título + subtítulo mono)
 * + bloco expansível com detalhes formatados (`<ItemRowDetail>`).
 *
 * type="multiple" por padrão — múltiplos itens podem ficar abertos
 * simultaneamente, padrão útil em listas comparativas.
 */
function ItemList({
  className,
  type = "multiple",
  ...props
}: React.ComponentProps<typeof AccordionPrimitive.Root>) {
  // Radix tipa Root como união discriminada (single | multiple) que exige `type`;
  // montamos o objeto e fazemos o cast no boundary (o default garante `type`).
  const rootProps = {
    type,
    ...props,
  } as React.ComponentProps<typeof AccordionPrimitive.Root>;
  return (
    <AccordionPrimitive.Root
      data-slot="item-list"
      className={cn("flex flex-col w-full", className)}
      {...rootProps}
    />
  );
}

export interface ItemRowProps
  extends Omit<React.ComponentProps<typeof AccordionPrimitive.Item>, "title"> {
  /** Identificador único da entrada (Radix accordion value). */
  value: string;
  /** Ícone à esquerda do conteúdo, depois do chevron. Mantenha em cor neutra (text-muted-foreground) — cor entra em badges, não em ícones. */
  icon?: React.ReactNode;
  /** Linha 1, lado esquerdo — texto principal (ex: nome, actor, tenant). */
  title: React.ReactNode;
  /** Linha 1, lado direito — metadado pequeno (ex: timestamp, badge). Opcional. */
  meta?: React.ReactNode;
  /** Linha 2, fonte monoespaçada — detalhe técnico curto (ex: email, action · tenant). */
  subtitle?: React.ReactNode;
  /** Conteúdo do bloco expandido. Use `<ItemRowDetail>` para o pre-block padrão. */
  children?: React.ReactNode;
  triggerClassName?: string;
}

function ItemRow({
  value,
  icon,
  title,
  meta,
  subtitle,
  children,
  className,
  triggerClassName,
  ...props
}: ItemRowProps) {
  return (
    <AccordionPrimitive.Item
      data-slot="item-row"
      value={value}
      className={cn(
        "group/item-row border-b border-border last:border-b-0 min-w-0",
        className,
      )}
      {...props}
    >
      <AccordionPrimitive.Header className="flex">
        <AccordionPrimitive.Trigger
          data-slot="item-row-trigger"
          className={cn(
            "flex flex-1 min-w-0 items-start gap-2 px-2 py-3 text-left outline-none rounded-sm transition-colors hover:bg-accent/10 focus-visible:ring-2 focus-visible:ring-ring",
            triggerClassName,
          )}
        >
          <ChevronRight
            className="size-3 shrink-0 mt-1 text-muted-foreground transition-transform duration-200 group-data-[state=open]/item-row:rotate-90"
            aria-hidden
          />
          {icon && (
            <span className="shrink-0 mt-0.5 text-muted-foreground [&>svg]:size-4 [&>svg]:shrink-0">
              {icon}
            </span>
          )}
          <div className="flex flex-col gap-0.5 min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-foreground truncate">{title}</span>
              {meta && (
                <span className="text-[10px] text-muted-foreground shrink-0">
                  {meta}
                </span>
              )}
            </div>
            {subtitle && (
              <span className="text-[10px] font-mono text-muted-foreground truncate">
                {subtitle}
              </span>
            )}
          </div>
        </AccordionPrimitive.Trigger>
      </AccordionPrimitive.Header>
      {children && (
        <AccordionPrimitive.Content
          data-slot="item-row-content"
          className="overflow-hidden data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down"
        >
          {children}
        </AccordionPrimitive.Content>
      )}
    </AccordionPrimitive.Item>
  );
}

/**
 * ItemRowDetail — bloco `<pre>` padronizado para o conteúdo expandido.
 * Renderiza texto multi-linha em fonte mono, fundo `bg-muted/40` e indentação
 * que alinha com o início do título (depois do chevron+ícone).
 */
function ItemRowDetail({
  className,
  ...props
}: React.ComponentProps<"pre">) {
  return (
    <pre
      data-slot="item-row-detail"
      className={cn(
        "ml-10 mr-3 mb-3 text-[10px] font-mono text-muted-foreground whitespace-pre-wrap break-all bg-muted/40 rounded px-2 py-1.5 leading-snug",
        className,
      )}
      {...props}
    />
  );
}

export { ItemList, ItemRow, ItemRowDetail };

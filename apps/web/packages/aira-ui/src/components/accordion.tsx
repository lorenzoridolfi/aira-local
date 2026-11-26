"use client";

import * as React from "react";
import * as AccordionPrimitive from "@radix-ui/react-accordion";
import { ChevronDownIcon } from "lucide-react";

import { cn } from "../lib/utils";

/**
 * Accordion — vertically stacked collapsible panels.
 *
 * v3.1.0 — size + cascade automática:
 *
 *   Root (<Accordion>):
 *     • size: "xs" | "sm" | "md" | "lg"  (default "md")
 *       Cascateia via React context para Trigger e Content. Define:
 *         - trigger text/chevron/padding
 *         - content text (SEMPRE 1 escala abaixo do trigger) e padding-x
 *           espelhando o trigger
 *     • spacing: "stacked" | "loose"  (default "stacked")
 *
 *   Item (<AccordionItem>):
 *     • variant: "default" | "card" | "card-muted"  (default "default")
 *
 *   Trigger (<AccordionTrigger>):
 *     • variant: "ghost" | "text"  (default "ghost")
 *     • chevronPosition: "left" | "right"  (default "right")
 *     • subtitle?: ReactNode  — segunda linha sob o título
 *     • actions?: ReactNode    — slot fora do <button> (HTML válido)
 *     • size?: override local (raro — prefira definir no Root)
 *
 *   Content (<AccordionContent>):
 *     • Padding-x espelha o trigger; text-size é 1 escala abaixo (regra de
 *       hierarquia: conteúdo nunca pode ser maior que o accordion fechado).
 *
 * Size matrix:
 *   size  trigger      chevron   pad default     pad card       content text  content pb
 *   xs    text-xs      size-3    py-2  px-2     py-2  px-3     text-tiny     pb-2
 *   sm    text-sm      size-3    py-2.5 px-2.5  py-2.5 px-3.5  text-xs       pb-2.5
 *   md*   text-sm      size-3.5  py-4  px-3     py-3  px-4     text-xs       pb-4
 *   lg    text-base    size-4    py-4  px-4     py-4  px-5     text-sm       pb-4
 */

// ── Types ─────────────────────────────────────────────────────────────────
type ItemVariant = "default" | "card" | "card-muted";
type Spacing = "stacked" | "loose";
type AccordionSize = "xs" | "sm" | "md" | "lg";

// ── Internal context ──────────────────────────────────────────────────────
const AccordionRootContext = React.createContext<{
  spacing: Spacing;
  size: AccordionSize;
}>({
  spacing: "stacked",
  size: "md",
});
const AccordionItemContext = React.createContext<{ variant: ItemVariant }>({
  variant: "default",
});

// ── Size tokens ───────────────────────────────────────────────────────────
const TRIGGER_TEXT: Record<AccordionSize, string> = {
  xs: "text-xs",
  sm: "text-sm",
  md: "text-sm",
  lg: "text-base",
};

const TRIGGER_PAD_DEFAULT: Record<AccordionSize, string> = {
  xs: "py-2 px-2",
  sm: "py-2.5 px-2.5",
  md: "py-4 px-3",
  lg: "py-4 px-4",
};

const TRIGGER_PAD_CARD: Record<AccordionSize, string> = {
  xs: "py-2 px-3",
  sm: "py-2.5 px-3.5",
  md: "py-3 px-4",
  lg: "py-4 px-5",
};

const CHEVRON_SIZE: Record<AccordionSize, string> = {
  xs: "size-3",
  sm: "size-3",
  md: "size-3.5",
  lg: "size-4",
};

const CONTENT_TEXT: Record<AccordionSize, string> = {
  xs: "text-tiny",
  sm: "text-xs",
  md: "text-xs",
  lg: "text-sm",
};

const CONTENT_PAD_X_DEFAULT: Record<AccordionSize, string> = {
  xs: "px-2",
  sm: "px-2.5",
  md: "px-3",
  lg: "px-4",
};

const CONTENT_PAD_X_CARD: Record<AccordionSize, string> = {
  xs: "px-3",
  sm: "px-3.5",
  md: "px-4",
  lg: "px-5",
};

const CONTENT_PAD_BOTTOM: Record<AccordionSize, string> = {
  xs: "pb-2",
  sm: "pb-2.5",
  md: "pb-4",
  lg: "pb-4",
};

const CONTENT_PAD_TOP_CARD: Record<AccordionSize, string> = {
  xs: "pt-2",
  sm: "pt-2.5",
  md: "pt-4",
  lg: "pt-4",
};

const SUBTITLE_TEXT: Record<AccordionSize, string> = {
  xs: "text-tiny",
  sm: "text-tiny",
  md: "text-xs",
  lg: "text-xs",
};

// ── Root ──────────────────────────────────────────────────────────────────
type AccordionProps = React.ComponentProps<typeof AccordionPrimitive.Root> & {
  spacing?: Spacing;
  size?: AccordionSize;
};

function Accordion({
  className,
  spacing = "stacked",
  size = "md",
  ...props
}: AccordionProps) {
  return (
    <AccordionRootContext.Provider value={{ spacing, size }}>
      <AccordionPrimitive.Root
        data-slot="accordion"
        data-spacing={spacing}
        data-size={size}
        className={cn(spacing === "loose" && "flex flex-col gap-3", className)}
        {...props}
      />
    </AccordionRootContext.Provider>
  );
}

// ── Item ──────────────────────────────────────────────────────────────────
type AccordionItemProps = React.ComponentProps<typeof AccordionPrimitive.Item> & {
  variant?: ItemVariant;
};

function AccordionItem({
  className,
  variant = "default",
  ...props
}: AccordionItemProps) {
  const { spacing } = React.useContext(AccordionRootContext);

  return (
    <AccordionItemContext.Provider value={{ variant }}>
      <AccordionPrimitive.Item
        data-slot="accordion-item"
        data-variant={variant}
        className={cn(
          variant === "default" && spacing === "stacked" && "border-b last:border-b-0",
          variant === "card" && "rounded-lg border border-border bg-card overflow-hidden",
          variant === "card-muted" &&
            "rounded-lg border border-border bg-muted/30 overflow-hidden",
          className,
        )}
        {...props}
      />
    </AccordionItemContext.Provider>
  );
}

// ── Trigger ───────────────────────────────────────────────────────────────
type AccordionTriggerProps = React.ComponentProps<typeof AccordionPrimitive.Trigger> & {
  chevronPosition?: "left" | "right";
  variant?: "ghost" | "text";
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  /** Override local de size (raro — prefira <Accordion size>). */
  size?: AccordionSize;
};

function AccordionTrigger({
  className,
  children,
  chevronPosition = "right",
  variant = "ghost",
  subtitle,
  actions,
  size: sizeProp,
  ...props
}: AccordionTriggerProps) {
  const { size: rootSize } = React.useContext(AccordionRootContext);
  const { variant: itemVariant } = React.useContext(AccordionItemContext);
  const size = sizeProp ?? rootSize;
  const isCard = itemVariant === "card" || itemVariant === "card-muted";

  const padCls = isCard ? TRIGGER_PAD_CARD[size] : TRIGGER_PAD_DEFAULT[size];

  const triggerCls = cn(
    "focus-visible:border-ring focus-visible:ring-ring/50 flex flex-1 text-left font-medium text-secondary-foreground transition-all outline-none focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-50",
    TRIGGER_TEXT[size],
    padCls,
    isCard
      ? "data-[state=open]:border-b data-[state=open]:border-border"
      : "rounded-md",
    variant === "text" && "hover:underline",
    variant === "ghost" && "hover:bg-accent/10",
    chevronPosition === "right" &&
      "items-center justify-between gap-4 [&[data-state=open]>svg:last-child]:rotate-180",
    chevronPosition === "left" &&
      "items-center gap-2 [&[data-state=open]>svg:first-child]:rotate-0",
    className,
  );

  const titleBlock = subtitle ? (
    <div className="flex flex-col items-start gap-1 flex-1 min-w-0">
      <span>{children}</span>
      <span className={cn("font-normal text-muted-foreground", SUBTITLE_TEXT[size])}>
        {subtitle}
      </span>
    </div>
  ) : (
    children
  );

  return (
    <AccordionPrimitive.Header className="flex items-stretch">
      <AccordionPrimitive.Trigger
        data-slot="accordion-trigger"
        data-chevron={chevronPosition}
        data-variant={variant}
        data-size={size}
        className={triggerCls}
        {...props}
      >
        {chevronPosition === "left" && (
          <ChevronDownIcon
            className={cn(
              "text-muted-foreground pointer-events-none shrink-0 -rotate-90 transition-transform duration-200",
              CHEVRON_SIZE[size],
            )}
          />
        )}
        {titleBlock}
        {chevronPosition === "right" && (
          <ChevronDownIcon
            className={cn(
              "text-muted-foreground pointer-events-none shrink-0 transition-transform duration-200",
              CHEVRON_SIZE[size],
            )}
          />
        )}
      </AccordionPrimitive.Trigger>
      {actions && (
        <div
          data-slot="accordion-actions"
          className={cn(
            "flex items-center gap-1",
            isCard ? "pr-4" : "pr-0",
          )}
        >
          {actions}
        </div>
      )}
    </AccordionPrimitive.Header>
  );
}

// ── Content ───────────────────────────────────────────────────────────────
function AccordionContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AccordionPrimitive.Content>) {
  const { size } = React.useContext(AccordionRootContext);
  const { variant } = React.useContext(AccordionItemContext);
  const isCard = variant === "card" || variant === "card-muted";

  const padX = isCard ? CONTENT_PAD_X_CARD[size] : CONTENT_PAD_X_DEFAULT[size];
  const padTop = isCard ? CONTENT_PAD_TOP_CARD[size] : "pt-0";
  const padBottom = CONTENT_PAD_BOTTOM[size];

  return (
    <AccordionPrimitive.Content
      data-slot="accordion-content"
      data-size={size}
      className={cn(
        "data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down overflow-hidden font-normal",
        CONTENT_TEXT[size],
      )}
      {...props}
    >
      <div className={cn(padX, padTop, padBottom, className)}>{children}</div>
    </AccordionPrimitive.Content>
  );
}

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent };
export type {
  AccordionProps,
  AccordionItemProps,
  AccordionTriggerProps,
  AccordionSize,
};

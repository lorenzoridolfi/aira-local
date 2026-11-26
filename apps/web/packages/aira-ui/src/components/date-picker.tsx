"use client";

import * as React from "react";
import { format, type Locale } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Calendar as CalendarIcon } from "lucide-react";

import { cn } from "../lib/utils";
import { Calendar } from "./calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

/**
 * DatePicker — input com popover Calendar pra seleção de uma data.
 *
 * Decisões:
 *   - Trafega ISO 'YYYY-MM-DD' externamente (timezone-safe; nada de Date no
 *     state do consumer). Visualização interna usa `formatStr` (default
 *     'dd/MM/yyyy') com `locale` (default ptBR).
 *   - Ao selecionar uma data, fecha o popover automaticamente.
 *   - Trigger é estilizado igual ao <Input> do DS (mesmas tokens) com
 *     CalendarIcon alinhado à direita do container interno.
 *   - `data-no-row-toggle` no PopoverContent — evita que clicks dentro do
 *     calendário propaguem pro TableListRow do app (pattern do app web,
 *     inerte em outros consumers).
 */
function isoToDate(iso: string): Date | undefined {
  if (!iso) return undefined;
  // Constrói local sem timezone shift (evita pular um dia em UTC-3).
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function dateToIso(d: Date | undefined): string {
  return d ? format(d, "yyyy-MM-dd") : "";
}

interface DatePickerProps {
  /** ISO 'YYYY-MM-DD'. Empty string = sem valor. */
  value: string;
  onChange: (iso: string) => void;
  id?: string;
  disabled?: boolean;
  /** ISO 'YYYY-MM-DD' — bloqueia datas anteriores. */
  minIso?: string;
  /** ISO 'YYYY-MM-DD' — bloqueia datas posteriores. */
  maxIso?: string;
  placeholder?: string;
  /** Default `ptBR` (date-fns/locale). Substitua para outras línguas. */
  locale?: Locale;
  /** Default 'dd/MM/yyyy'. Substitua se precisar de outro formato. */
  formatStr?: string;
  /** Aplica ao trigger button (mantém estilo de Input). */
  className?: string;
  /** Acessibilidade: rotular pra leitores de tela quando não houver Label. */
  "aria-label"?: string;
}

function DatePicker({
  value,
  onChange,
  id,
  disabled,
  minIso,
  maxIso,
  placeholder = "—",
  locale = ptBR,
  formatStr = "dd/MM/yyyy",
  className,
  "aria-label": ariaLabel,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const date = isoToDate(value);
  const min = isoToDate(minIso ?? "");
  const max = isoToDate(maxIso ?? "");

  // Matcher de datas desabilitadas — combina before/after quando ambos existem.
  const disabledMatcher =
    min && max
      ? [{ before: min }, { after: max }]
      : min
        ? { before: min }
        : max
          ? { after: max }
          : undefined;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          data-slot="date-picker-trigger"
          className={cn(
            "border-input hover:border-accent hover:bg-accent/10 dark:hover:bg-accent/20 dark:bg-input/30 bg-input-background flex h-9 w-full min-w-0 items-center justify-between rounded-md border px-3 py-1 text-sm transition-[color,box-shadow,background-color] outline-none disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
            className,
          )}
        >
          <span className={value ? "text-foreground" : "text-muted-foreground/70"}>
            {date ? format(date, formatStr, { locale }) : placeholder}
          </span>
          <CalendarIcon className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-auto p-0"
        align="start"
        data-no-row-toggle
      >
        <Calendar
          mode="single"
          selected={date}
          onSelect={(d) => {
            onChange(dateToIso(d));
            if (d) setOpen(false);
          }}
          locale={locale}
          disabled={disabledMatcher}
          autoFocus
        />
      </PopoverContent>
    </Popover>
  );
}

export { DatePicker, isoToDate, dateToIso };

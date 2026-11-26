"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "../lib/utils";

/**
 * TagInput — input que acumula valores como chips removíveis.
 *
 * Comportamento (inspirado no padrão do Miro/Slack):
 * - Enter commita o draft como chip
 * - Backspace com input vazio remove o último chip
 * - Paste com separadores (espaço, vírgula, ;, newline, tab) cria múltiplos chips
 * - Blur opcionalmente commita o draft (default: true)
 *
 * Validação por chip via `validate` — tags inválidas recebem styling distinto
 * (border + bg destructive) mas continuam removíveis. Quem decide se permite
 * submit é o consumer.
 */

export interface TagInputProps {
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  /** Validador opcional por tag. Tags que retornam false ganham visual de erro. */
  validate?: (tag: string) => boolean;
  /** Limite máximo. Quando atingido, o input some. */
  maxTags?: number;
  /** Permitir duplicatas. Default: false (case-sensitive match). */
  allowDuplicates?: boolean;
  /** Commitar draft no blur. Default: true. */
  commitOnBlur?: boolean;
  /** Regex de separadores aplicada APENAS em colagem. Default: /[\\s,;]+/ */
  pasteSplit?: RegExp;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  "aria-label"?: string;
  id?: string;
}

const DEFAULT_PASTE_SPLIT = /[\s,;]+/;

export function TagInput({
  value,
  onChange,
  placeholder = "Digite e pressione Enter",
  validate,
  maxTags,
  allowDuplicates = false,
  commitOnBlur = true,
  pasteSplit = DEFAULT_PASTE_SPLIT,
  disabled = false,
  className,
  inputClassName,
  "aria-label": ariaLabel,
  id,
}: TagInputProps) {
  const [draft, setDraft] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);

  const isAtMax = maxTags !== undefined && value.length >= maxTags;

  const addTags = (raw: string | string[]) => {
    const incoming = Array.isArray(raw) ? raw : [raw];
    const cleaned = incoming.map((t) => t.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      setDraft("");
      return;
    }

    const merged = [...value];
    for (const tag of cleaned) {
      if (!allowDuplicates && merged.includes(tag)) continue;
      if (maxTags !== undefined && merged.length >= maxTags) break;
      merged.push(tag);
    }
    if (merged.length !== value.length) onChange(merged);
    setDraft("");
  };

  const removeTag = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (draft.trim()) addTags(draft);
    } else if (e.key === "Backspace" && !draft && value.length > 0) {
      removeTag(value.length - 1);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (!text) return;
    // Sem separadores no texto colado: deixa o browser inserir normalmente,
    // pra não atrapalhar quem cola um único valor no meio do draft.
    if (!pasteSplit.test(text)) return;
    e.preventDefault();
    const parts = text.split(pasteSplit);
    addTags(draft ? [draft, ...parts] : parts);
  };

  const handleBlur = () => {
    if (commitOnBlur && draft.trim()) addTags(draft);
  };

  return (
    <div
      data-slot="tag-input"
      role="group"
      aria-label={ariaLabel ?? "Tag input"}
      onClick={() => inputRef.current?.focus()}
      className={cn(
        "flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-md border border-input",
        "bg-card px-2.5 py-1.5 text-sm",
        "transition-[color,box-shadow,background-color]",
        "",
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      {value.map((tag, index) => {
        const invalid = validate ? !validate(tag) : false;
        return (
          <span
            key={`${tag}-${index}`}
            data-invalid={invalid || undefined}
            className={cn(
              "inline-flex items-center gap-1 rounded-xs border px-2 py-0.5 text-xs font-normal transition-colors",
              invalid
                ? "bg-destructive/10 text-destructive border-destructive/30"
                : "bg-secondary/10 text-secondary-foreground border-border/50 hover:bg-secondary/20",
            )}
          >
            <span>{tag}</span>
            {!disabled && (
              <button
                type="button"
                aria-label={`Remover ${tag}`}
                onClick={(e) => {
                  e.stopPropagation();
                  removeTag(index);
                }}
                className={cn(
                  "flex items-center justify-center rounded-sm -mr-0.5",
                  "text-muted-foreground hover:text-foreground",
                  "transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                )}
              >
                <X className="size-3" />
              </button>
            )}
          </span>
        );
      })}

      {!isAtMax && (
        <input
          ref={inputRef}
          id={id}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder={value.length === 0 ? placeholder : ""}
          aria-label={ariaLabel ?? placeholder}
          className={cn(
            "min-w-[120px] flex-1 bg-transparent outline-none placeholder:text-muted-foreground/70",
            "disabled:cursor-not-allowed",
            inputClassName,
          )}
        />
      )}
    </div>
  );
}

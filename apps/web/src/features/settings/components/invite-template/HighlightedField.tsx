import { type ReactNode, type ChangeEvent } from 'react';
import { Input } from '@aira/ui/components/input';
import { Textarea } from '@aira/ui/components/textarea';

const VAR_RE = /\{\{(\w+)\}\}/g;

function highlight(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  VAR_RE.lastIndex = 0;
  while ((m = VAR_RE.exec(text)) !== null) {
    if (m.index > lastIdx) {
      parts.push(text.slice(lastIdx, m.index));
    }
    parts.push(
      <span
        key={`v-${m.index}`}
        className="text-accent-foreground bg-accent/15 rounded-sm px-0.5 -mx-0.5"
      >
        {m[0]}
      </span>,
    );
    lastIdx = m.index + m[0].length;
  }
  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  // zero-width space pra preservar altura/baseline quando vazio
  if (parts.length === 0) parts.push('​');
  return parts;
}

interface HighlightedInputProps {
  id?: string;
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
}

/**
 * Input single-line com syntax highlight de variáveis {{var}}.
 * Técnica: <Input> com text-transparent + overlay sincronizado mostrando
 * o texto colorido. Caret/seleção continuam interativos.
 */
export function HighlightedInput({ id, value, onChange, placeholder }: HighlightedInputProps) {
  return (
    <div className="relative">
      <Input
        id={id}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="text-transparent caret-foreground selection:bg-primary/30 selection:text-transparent relative z-10 font-mono"
        spellCheck={false}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none px-3 py-1 text-sm font-mono whitespace-pre overflow-hidden flex items-center text-foreground"
      >
        {highlight(value)}
      </div>
    </div>
  );
}

interface HighlightedTextareaProps {
  id?: string;
  value: string;
  onChange: (e: ChangeEvent<HTMLTextAreaElement>) => void;
  rows?: number;
  placeholder?: string;
}

/**
 * Textarea multi-line com syntax highlight de variáveis {{var}}.
 * Mesma técnica do HighlightedInput; respeita line-height pra alinhar
 * caret e overlay quando o texto quebra linha.
 */
export function HighlightedTextarea({
  id,
  value,
  onChange,
  rows = 8,
  placeholder,
}: HighlightedTextareaProps) {
  return (
    <div className="relative">
      <Textarea
        id={id}
        value={value}
        onChange={onChange}
        rows={rows}
        placeholder={placeholder}
        className="text-transparent caret-foreground selection:bg-primary/30 selection:text-transparent relative z-10 font-mono leading-relaxed resize-none"
        spellCheck={false}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none px-3 py-2 text-sm font-mono leading-relaxed whitespace-pre-wrap overflow-hidden text-foreground break-words"
      >
        {highlight(value)}
      </div>
    </div>
  );
}

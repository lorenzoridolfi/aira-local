import * as React from "react";

import { cn } from "../lib/utils";

/**
 * A caixa CRESCE com o texto (`field-sizing-content`) e para de crescer em
 * **10 linhas**, ganhando scroll interno daí em diante (2026-09-10).
 *
 * Sem o teto ela crescia sem fim: um texto de 14 linhas no popup da tarefa do
 * assento empurrava os botões Cancelar e Salvar para fora da dobra, e num
 * formulário longo a caixa passava a ser a página. O teto está em `lh` (a
 * altura de linha do próprio elemento) e não em pixel, para acompanhar a
 * tipografia de quem sobrescrever o tamanho via `className`; o `+ 1rem + 2px`
 * é o `py-2` e a borda, porque `max-height` mede a caixa de borda.
 *
 * `min-h-16` continua sendo o piso, então a caixa vazia não encolhe.
 */
const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        data-slot="textarea"
        className={cn(
          "resize-none border-input hover:border-accent hover:bg-accent/10 dark:hover:bg-accent/20 placeholder:text-muted-foreground/70 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 flex field-sizing-content min-h-16 max-h-[calc(10lh+1rem+2px)] w-full rounded-md border bg-input-background px-3 py-2 text-sm transition-[color,box-shadow,background-color] outline-none disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      />
    );
  }
);

Textarea.displayName = "Textarea";

export { Textarea };


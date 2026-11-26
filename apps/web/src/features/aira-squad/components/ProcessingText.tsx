/**
 * O texto de algo em andamento: uma luz atravessa as letras (o `shimmer-text` do
 * design system) e o Dot Wave pula no fim da frase. Usado no andamento da sessão
 * antes do primeiro arquivo (`SquadFilesView`).
 *
 * A luz é o gradiente recortado no texto, então o texto fica transparente; os
 * pontos ficam FORA do recorte, na cor do texto. Com "reduzir movimento", a luz e
 * os pontos param e o texto continua legível.
 */

import { cn } from "@/lib/utils";
import "./ProcessingText.css";

export function ProcessingText({ children, className }: { children: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-baseline", className)}>
      <span
        className={cn(
          "bg-clip-text text-transparent bg-[length:200%_100%] animate-shimmer-text",
          "bg-[linear-gradient(90deg,var(--foreground)_0%,var(--foreground)_40%,var(--muted-foreground)_50%,var(--foreground)_60%,var(--foreground)_100%)]",
          "motion-reduce:animate-none",
        )}
      >
        {children}
      </span>
      <span className="dot-wave" aria-hidden>
        <span />
        <span />
        <span />
      </span>
    </span>
  );
}

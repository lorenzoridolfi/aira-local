import { cn } from "@/lib/utils";
import type { ModuleFace } from "./phase-module";

/**
 * Os rostos de quem senta — a mesma ilustração do card da vitrine, no tamanho
 * de um chip, empilhados. É o que substitui os fios agente↔fase do canvas
 * (wireframe de 02/09, pin 5): o agente é chip dentro do módulo, nunca nó.
 */
export function Faces({
  faces,
  size = "sm",
  className,
}: {
  faces: ModuleFace[];
  size?: "sm" | "md";
  className?: string;
}) {
  const dim = size === "md" ? "size-6" : "size-4";
  const overlap = size === "md" ? "-ml-1.5" : "-ml-1";
  return (
    <span className={cn("inline-flex items-center", className)}>
      {faces.map((f, i) =>
        f.avatarSrc ? (
          <img
            key={`${f.name}-${i}`}
            src={f.avatarSrc}
            alt=""
            title={f.name}
            className={cn(dim, "rounded-full bg-muted ring-1 ring-background", i > 0 && overlap)}
          />
        ) : (
          <span
            key={`${f.name}-${i}`}
            aria-hidden
            title={f.name}
            className={cn(dim, "rounded-full bg-muted ring-1 ring-background", i > 0 && overlap)}
          />
        ),
      )}
    </span>
  );
}

/** O orquestrador não é elenco, é condução: o anel duplo o distingue de quem
    ocupa assento. Aparece na mesa e nos módulos das fases que são dele. */
export function OrchestratorMark({
  size = "sm",
  className,
}: {
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <span
      aria-hidden
      title="orquestrador"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border-2 border-double border-muted-foreground/60 bg-background font-medium text-muted-foreground",
        size === "md" ? "size-6 text-[10px]" : "size-4 text-[8px]",
        className,
      )}
    >
      F
    </span>
  );
}

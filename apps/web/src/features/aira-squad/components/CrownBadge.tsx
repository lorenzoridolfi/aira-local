import type { ComponentProps } from "react";
import { Crown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A coroinha de quem lidera: o círculo âmbar com a coroa. É a MESMA peça na
 * prateleira (`SquadCard`, o lead do squad), na mesa (`CastSection`, no canto
 * do rosto do orquestrador) e em "Quem participa" da fase (`PhaseSeats`, no
 * lugar do chip `conduz`, desde 2026-09-14). Era uma string de classes copiada
 * em dois arquivos; a terceira cópia virou este componente.
 *
 * `sm` é a do canto do avatar: a borda `border-card` recorta a coroa do rosto
 * que ela sobrepõe, e quem chama posiciona (`absolute -right-0.5 -top-0.5`).
 * `md` fica sozinha na linha, sem rosto embaixo, e por isso sem borda. `ponto` é a
 * do rosto pequeno demais para a coroa (o de 24px da grade do cliente, 23/10): só o
 * círculo âmbar, sem o ícone, no mesmo canto e com a mesma borda da `sm`.
 *
 * Aceita as props de um `span` para servir de `TooltipTrigger asChild`.
 */
export function CrownBadge({
  size = "sm",
  className,
  ...props
}: ComponentProps<"span"> & { size?: "sm" | "md" | "ponto" }) {
  return (
    <span
      {...props}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-warning text-background",
        size === "sm" ? "size-3.5 border border-card" : size === "ponto" ? "size-2.5 border border-card" : "size-5",
        className,
      )}
    >
      {size !== "ponto" && <Crown className={size === "sm" ? "size-2" : "size-3"} />}
    </span>
  );
}

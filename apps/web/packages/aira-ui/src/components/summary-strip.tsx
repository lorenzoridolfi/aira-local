"use client";

import type { ReactNode } from "react";

import { Card } from "./card";
import { cn } from "../lib/utils";

interface SummaryStripProps {
  /** Slot leading opcional — ícone, logo, avatar. */
  leading?: ReactNode;
  /** Texto/conteúdo principal (font-medium foreground). */
  title: ReactNode;
  /**
   * Texto secundário opcional. Renderiza precedido de um separador "·"
   * em muted-foreground. Aceita ReactNode pra casos com formatação rica.
   */
  description?: ReactNode;
  /** Slot trailing opcional — Badge, Button, ícone de status. */
  trailing?: ReactNode;
  className?: string;
}

/**
 * SummaryStrip — Card horizontal com slot leading opcional, título
 * (font-medium), descrição opcional (muted, precedida de ·) e slot
 * trailing alinhado à direita.
 *
 * Use pra cabeçalhos de "status do plano", banners de urgência, resumos
 * de entidade em settings. Display-only — não tem hover/clique inerente.
 * Envolva em link/button no consumer se precisar de interação.
 */
function SummaryStrip({
  leading,
  title,
  description,
  trailing,
  className,
}: SummaryStripProps) {
  return (
    <Card
      data-slot="summary-strip"
      className={cn("flex-row items-center gap-3 rounded-lg p-3", className)}
    >
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-sm min-w-0">
        <span className="font-medium text-foreground">{title}</span>
        {description && (
          <>
            <span className="text-muted-foreground" aria-hidden>·</span>
            <span className="text-muted-foreground">{description}</span>
          </>
        )}
      </div>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </Card>
  );
}

export { SummaryStrip };

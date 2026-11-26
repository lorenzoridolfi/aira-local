import { Check, CircleAlert, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AgentStatus } from "../types";

interface AgentStatusIndicatorProps {
  agentName: string;
  status: AgentStatus;
  /** Texto dinâmico ao lado do nome (ex.: "Analisando o desafio…"). */
  statusMessage?: string;
  /** Agente em foco no flow — dá peso visual ao nome. */
  isActive?: boolean;
  className?: string;
}

/**
 * Indicador inline de status de um agente — spinner/ícone + nome + texto
 * dinâmico. Usado no chat da triagem e em qualquer turno de agente
 * (ver .tasks/aira-squad/12 §4).
 */
export function AgentStatusIndicator({
  agentName,
  status,
  statusMessage,
  isActive = false,
  className,
}: AgentStatusIndicatorProps) {
  return (
    <div className={cn("flex items-center gap-2 text-sm", className)}>
      <StatusIcon status={status} />
      <span
        className={cn(
          "font-medium",
          isActive ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {agentName}
      </span>
      {statusMessage && (
        <>
          <span className="text-border" aria-hidden>
            |
          </span>
          {/* aria-live: leitores de tela acompanham a transição de estado */}
          <span
            aria-live="polite"
            className={cn(
              "text-xs",
              status === "error" ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {statusMessage}
          </span>
        </>
      )}
    </div>
  );
}

function StatusIcon({ status }: { status: AgentStatus }) {
  switch (status) {
    case "loading":
    case "processing":
      return <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-label="Processando" />;
    case "done":
      return <Check className="size-4 shrink-0 text-success" aria-label="Concluído" />;
    case "error":
      return <CircleAlert className="size-4 shrink-0 text-destructive" aria-label="Erro" />;
    default:
      return (
        <span className="flex size-4 shrink-0 items-center justify-center" aria-label="Aguardando">
          <span className="size-1.5 rounded-full bg-muted-foreground/50" />
        </span>
      );
  }
}

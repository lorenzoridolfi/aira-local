import type { ReactNode } from "react";
import { Button } from "@aira/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { AgentPickList } from "./AgentPickList";
import type { StudioAgent } from "../../lib/studio-types";

/**
 * Escolher UM agente da biblioteca — a lista, e nada além dela. Quem decide o
 * que fazer com a escolha é quem abriu: a mesa escala num assento (ou cria um),
 * o card da fase cria o assento já dentro da fase.
 *
 * Era um `<select>` nativo com "Nome · expert" em texto corrido: o popup do
 * sistema não é componente do DS, e o slug do arquétipo não é vocabulário do
 * produto (o `AgentBadge` mostra o rótulo, nunca o slug). Desde 2026-09-04 é um
 * componente só para as duas superfícies que o abrem.
 *
 * A linha era a MESMA da mesa e deixou de ser: o crachá fica AQUI e saiu de lá.
 * Escolher é a pergunta "que tipo de voz falta"; a mesa já sabe quem sentou.
 * Desde 23/09 a linha também diz o que o agente traz para o entregável deste
 * squad (`meta`), e a ordem é de quem abriu: afinidade com o assento, não a
 * ordem do acervo.
 */
export function PickAgentDialog({
  aberto,
  titulo,
  descricao,
  agents,
  meta,
  onPick,
  onClose,
}: {
  aberto: boolean;
  titulo: string;
  descricao: string;
  /** Já filtrados e ordenados por quem abriu — quem não pode entrar não aparece. */
  agents: StudioAgent[];
  /** A segunda linha de cada agente (o que ele traz para esta mesa). */
  meta?: (agente: StudioAgent) => ReactNode;
  onPick: (agente: StudioAgent) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={aberto} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{descricao}</DialogDescription>
        </DialogHeader>
        <AgentPickList
          agents={agents}
          meta={meta}
          vazio="Todos os agentes da biblioteca já estão na mesa."
          onPick={onPick}
        />
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancelar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * ProposalChatCard — a proposta de refazer como item da timeline do chat (chat-da-sessao-v4,
 * CHT-04). Depois da entrega, um ajuste pedido no chat custa refazer trabalho, então o motor
 * responde com uma proposta: refazer só a síntese do entregável, ou a partir de uma fase. O
 * card diz o que seria refeito e o que fica, e só o `Confirmar` cria a versão nova
 * (`POST …/chat/confirm`). Confirmada, vira registro compacto ("Versão N começou").
 */

import { CheckCircle2, RotateCcw } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import type { SquadChatProposta } from "../lib/squad-engine";

interface ProposalChatCardProps {
  proposta: SquadChatProposta;
  status: "pending" | "confirmed";
  /** A versão que a confirmação criou (só em `confirmed`). */
  versao?: number;
  /** Confirmação em voo (criando a versão nova no motor). */
  pending: boolean;
  onConfirm: () => void;
}

/** O título da proposta: o que seria refeito. */
export function tituloDaProposta(proposta: SquadChatProposta): string {
  if (proposta.tipo === "sintese") return "Refazer só a síntese do entregável";
  if (proposta.desde_fase <= 1) return "Refazer desde a fase 1";
  return `Refazer a partir da fase ${proposta.desde_fase}`;
}

/** O que fica como está, em uma frase. */
export function oQueFica(proposta: SquadChatProposta): string {
  if (proposta.tipo === "sintese") return "As fases ficam como estão; só o entregável muda.";
  if (proposta.desde_fase <= 1) return "Nada do que foi feito fica: o squad roda tudo de novo.";
  if (proposta.desde_fase === 2) return "A fase 1 fica como está.";
  return `As fases 1 a ${proposta.desde_fase - 1} ficam como estão.`;
}

export function ProposalChatCard({ proposta, status, versao, pending, onConfirm }: ProposalChatCardProps) {
  const pedido = proposta.resumo || proposta.instrucao;

  if (status === "confirmed") {
    return (
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" />
        <span className="min-w-0">
          {versao ? `Versão ${versao} começou` : "Versão nova começou"}
          {pedido ? ` · “${pedido}”` : ""}
        </span>
      </p>
    );
  }

  return (
    <Card className="flex flex-col gap-3 rounded-2xl border-primary/30 bg-primary/[0.03] p-4">
      <div className="flex items-start gap-2">
        <RotateCcw className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm font-medium leading-relaxed text-foreground">{tituloDaProposta(proposta)}</p>
          {pedido && <p className="text-xs text-muted-foreground">“{pedido}”</p>}
          <p className="text-xs text-muted-foreground">
            {oQueFica(proposta)} A versão nova abre nesta sala e a atual continua no histórico.
          </p>
        </div>
      </div>
      <Button size="sm" className="self-start" disabled={pending} onClick={onConfirm}>
        {pending ? "Começando…" : "Confirmar e começar a versão nova"}
      </Button>
    </Card>
  );
}

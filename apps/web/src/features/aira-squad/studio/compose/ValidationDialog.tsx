import { CircleX, MessageSquareWarning } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import type { Achado, Resultado } from "../lib/studio-types";

/**
 * A revisão de composição (tela 6): TODOS os achados de uma vez, em dois
 * níveis visuais — erro bloqueia, recomendação não (F1/F2). Cada achado tem
 * âncora ("Ir para o campo", pin 22); dispensar recomendação não pede
 * justificativa (H1.18).
 *
 * A mensagem chega no formato "o que falhou · o que fazer" — o split no "·"
 * separa título de instrução sem estrutura extra no Achado.
 */
interface ValidationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resultado: Resultado;
  /** Recomendações já dispensadas nesta sessão de edição (fieldPaths). */
  dismissed: ReadonlySet<string>;
  onGoToField: (achado: Achado) => void;
  onDismiss: (achado: Achado) => void;
}

function separa(message: string): { titulo: string; acao: string | null } {
  const idx = message.lastIndexOf("·");
  if (idx === -1) return { titulo: message, acao: null };
  return { titulo: message.slice(0, idx).trim(), acao: message.slice(idx + 1).trim() };
}

export function ValidationDialog({
  open,
  onOpenChange,
  resultado,
  dismissed,
  onGoToField,
  onDismiss,
}: ValidationDialogProps) {
  const erros = resultado.achados.filter((a) => a.severity === "error");
  const recomendacoes = resultado.achados.filter(
    (a) => a.severity === "warning" && !dismissed.has(a.fieldPath),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* `sm:` porque o DS fixa `sm:max-w-lg`: o `max-w-xl` sem prefixo perdia
          para ele em toda tela, e o achado longo quebrava em três linhas ao lado
          de "Ajustar · Dispensar" (21/10). */}
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Revisão da composição</DialogTitle>
          <DialogDescription>
            {erros.length > 0
              ? `${erros.length} ${erros.length === 1 ? "erro impede" : "erros impedem"} a publicação`
              : recomendacoes.length > 0
                ? `${recomendacoes.length} ${recomendacoes.length === 1 ? "recomendação" : "recomendações"} · você pode publicar assim`
                : "Nada a apontar."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid max-h-80 gap-2 overflow-y-auto">
          {erros.map((achado) => {
            const { titulo, acao } = separa(achado.message);
            return (
              <div
                key={`${achado.fieldPath}-${achado.message}`}
                className="flex items-start gap-2.5 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"
              >
                <CircleX className="mt-0.5 size-4 shrink-0 text-destructive" />
                <div className="min-w-0 flex-1">
                  <p>{titulo}</p>
                  {acao && <p className="mt-0.5 text-xs text-muted-foreground">{acao}</p>}
                </div>
                <Button
                  variant="outline"
                  size="xs"
                  className="shrink-0"
                  onClick={() => onGoToField(achado)}
                >
                  Ir para o campo
                </Button>
              </div>
            );
          })}

          {recomendacoes.map((achado) => {
            const { titulo, acao } = separa(achado.message);
            return (
              <div
                key={`${achado.fieldPath}-${achado.message}`}
                className="flex items-start gap-2.5 rounded-md border border-dashed border-border bg-muted/30 p-3 text-sm"
              >
                <MessageSquareWarning className="mt-0.5 size-4 shrink-0 text-warning" />
                <div className="min-w-0 flex-1">
                  <p>{titulo}</p>
                  {acao && <p className="mt-0.5 text-xs text-muted-foreground">{acao}</p>}
                </div>
                <span className="flex shrink-0 gap-1.5">
                  <Button variant="outline" size="xs" onClick={() => onGoToField(achado)}>
                    Ajustar
                  </Button>
                  <Button variant="ghost" size="xs" onClick={() => onDismiss(achado)}>
                    Dispensar
                  </Button>
                </span>
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

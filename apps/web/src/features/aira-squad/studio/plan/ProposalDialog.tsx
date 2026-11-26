import { Button } from "@aira/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";

export interface DiffDaProposta {
  sai: string[];
  entra: string[];
  fasesAntes: number;
  fasesDepois: number;
}

/**
 * "Substituir a mesa e o processo?" — só aparece quando há o que perder
 * (mesa ou processo com conteúdo). Squad em branco não passa por aqui.
 *
 * A lista do que muda vem antes do botão, no padrão do `ReplaceAgentDialog`
 * (§8.1: "a lista do que vai mudar visível antes de confirmar"). O que sai
 * continua no desfazer do rascunho, e a descrição diz isso em uma linha.
 */
export function ProposalDialog({
  open,
  onOpenChange,
  diff,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  diff: DiffDaProposta | null;
  onConfirm: () => void;
}) {
  if (!diff) return null;
  const fases = (n: number) => `${n} ${n === 1 ? "fase" : "fases"}`;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Substituir a mesa e o processo?</DialogTitle>
          <DialogDescription>
            A proposta chega inteira. O que você tinha fica no desfazer.
          </DialogDescription>
        </DialogHeader>
        <dl className="grid gap-1.5 text-sm">
          {diff.sai.length > 0 && (
            <div>
              <dt className="inline text-muted-foreground">Sai da mesa: </dt>
              <dd className="inline">{diff.sai.join(", ")}</dd>
            </div>
          )}
          {diff.entra.length > 0 && (
            <div>
              <dt className="inline text-muted-foreground">Entra: </dt>
              <dd className="inline">{diff.entra.join(", ")}</dd>
            </div>
          )}
          <div>
            <dt className="inline text-muted-foreground">Processo: </dt>
            <dd className="inline">
              de {fases(diff.fasesAntes)} para {diff.fasesDepois}
            </dd>
          </div>
        </dl>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={onConfirm}>Substituir</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

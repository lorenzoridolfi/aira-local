/**
 * A confirmação de encerrar a sessão, ou de sair da fila (spec
 * `api-ai-squad-v4-pausar-sessao`, CAN-01). Pede confirmação porque é FINAL: o motor marca a
 * sessão e para no próximo ponto seguro, as fases já fechadas ficam salvas, não há
 * entregável e ela não pode ser retomada (ver `cancelSquadSession`).
 *
 * O nome é Encerrar, e não Cancelar: "Cancelar" é o botão que fecha o próprio diálogo. Na
 * fila a sessão ainda não começou, e o gesto é Sair da fila.
 *
 * Quem abre é o menu ⋯ da sessão na biblioteca, ao lado de Excluir. A sala não encerra: lá
 * o gesto é pausar, que tem volta.
 */

import { X } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@aira/ui/components/alert-dialog";
import { buttonVariants } from "@aira/ui/components/button";
import { cn } from "@/lib/utils";
import { ENCERRAR } from "../lib/textos-da-fila";

interface EncerrarSessaoDialogProps {
  /** Qual gesto confirmar: encerrar a sessão parada ou sair da fila. `null` = fechado. */
  gesto: "sessao" | "fila" | null;
  onConfirm: () => void;
  onClose: () => void;
}

export function EncerrarSessaoDialog({ gesto, onConfirm, onClose }: EncerrarSessaoDialogProps) {
  // Fechado, os textos não aparecem: o padrão só evita um acesso nulo.
  const t = ENCERRAR[gesto ?? "sessao"];

  return (
    <AlertDialog
      open={gesto !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogCancel
          aria-label="Fechar"
          className={cn(buttonVariants({ variant: "ghost", size: "icon-xs" }), "absolute top-4 right-4")}
        >
          <X />
        </AlertDialogCancel>
        <AlertDialogHeader>
          <AlertDialogTitle className="pr-8">{t.titulo}</AlertDialogTitle>
          <AlertDialogDescription>{t.descricao}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={onConfirm}>
            {t.acao}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@aira/ui/components/alert-dialog';
import { buttonVariants } from '@aira/ui/components/button';
import { cn } from '@aira/ui/lib/utils';

interface DeleteScenarioDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scenarioLabel: string | null;
  isCustom: boolean;
  onConfirm: () => void;
}

/**
 * Confirmação destrutiva para remoção de cenário. Cenários estáticos
 * são soft-deleted via overlay (some da UI, mas reaparece se overlay
 * for resetado). Cenários custom são apagados de fato do overlay.
 */
export function DeleteScenarioDialog({
  open,
  onOpenChange,
  scenarioLabel,
  isCustom,
  onConfirm,
}: DeleteScenarioDialogProps) {
  const description = isCustom
    ? 'Esse cenário criado pelo admin será apagado e não poderá ser recuperado.'
    : 'Esse cenário do catálogo padrão deixará de aparecer aqui. Você pode recriá-lo depois.';

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remover {scenarioLabel ?? 'cenário'}?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className={cn(buttonVariants({ variant: 'destructive' }))}
          >
            Remover
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

import { Button } from "@aira/ui/components/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogTitle,
} from "@/components/shared/responsive-modal";

interface EditDataAlertProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm?: () => void;
}

export function EditDataAlert({ open, onOpenChange, onConfirm }: EditDataAlertProps) {
  const handleGoBack = () => {
    onOpenChange(false);
    onConfirm?.();
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="max-w-[420px]" mobileClassName="px-4">
        <ResponsiveDialogTitle>Voltar ao início da pesquisa?</ResponsiveDialogTitle>
        <ResponsiveDialogDescription className="text-sm leading-relaxed">
          Esses dados vêm da configuração inicial. Para editá-los, você precisa reprocessar a pesquisa do zero. Personas, entrevistas e resultados serão descartados.
        </ResponsiveDialogDescription>
        <ResponsiveDialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button variant="destructive" onClick={handleGoBack}>Descartar e recomeçar</Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

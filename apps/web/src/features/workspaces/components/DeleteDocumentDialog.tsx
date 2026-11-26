import { useState } from "react";
import { Loader2 } from "lucide-react";
import {
  ResponsiveAlertDialog,
  ResponsiveAlertDialogAction,
  ResponsiveAlertDialogCancel,
  ResponsiveAlertDialogContent,
  ResponsiveAlertDialogDescription,
  ResponsiveAlertDialogFooter,
  ResponsiveAlertDialogHeader,
  ResponsiveAlertDialogTitle,
} from "@/components/shared/responsive-modal";
import { buttonVariants } from "@aira/ui/components/button";
import { cn } from "@aira/ui/lib/utils";

interface DeleteDocumentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => Promise<void>;
  documentName: string;
}

export function DeleteDocumentDialog({
  open,
  onOpenChange,
  onConfirm,
  documentName,
}: DeleteDocumentDialogProps) {
  const [isDeleting, setIsDeleting] = useState(false);

  const handleConfirm = async () => {
    setIsDeleting(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch {
      // Error handled by caller (toast); keep dialog open
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <ResponsiveAlertDialog
      open={open}
      onOpenChange={(v) => {
        if (!isDeleting) onOpenChange(v);
      }}
    >
      <ResponsiveAlertDialogContent mobileClassName="px-4">
        <ResponsiveAlertDialogHeader>
          <ResponsiveAlertDialogTitle>Excluir documento</ResponsiveAlertDialogTitle>
          <ResponsiveAlertDialogDescription>
            Tem certeza que deseja excluir <strong>{documentName}</strong>? Esta
            ação não pode ser desfeita.
          </ResponsiveAlertDialogDescription>
        </ResponsiveAlertDialogHeader>
        <ResponsiveAlertDialogFooter>
          <ResponsiveAlertDialogCancel disabled={isDeleting}>
            Cancelar
          </ResponsiveAlertDialogCancel>
          <ResponsiveAlertDialogAction
            className={cn(buttonVariants({ variant: "destructive" }))}
            disabled={isDeleting}
            onClick={(e) => {
              e.preventDefault();
              handleConfirm();
            }}
          >
            {isDeleting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Excluindo...
              </>
            ) : (
              "Excluir"
            )}
          </ResponsiveAlertDialogAction>
        </ResponsiveAlertDialogFooter>
      </ResponsiveAlertDialogContent>
    </ResponsiveAlertDialog>
  );
}

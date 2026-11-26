import { useState, type ReactNode } from "react";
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

interface DestructiveConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => Promise<void>;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  loadingLabel?: string;
  cancelLabel?: string;
}

export function DestructiveConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  confirmLabel = "Sim, excluir",
  loadingLabel = "Excluindo...",
  cancelLabel = "Cancelar",
}: DestructiveConfirmDialogProps) {
  const [isLoading, setIsLoading] = useState(false);

  const handleConfirm = async () => {
    setIsLoading(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch {
      // Error handled by caller (toast); keep dialog open
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <ResponsiveAlertDialog
      open={open}
      onOpenChange={(v) => {
        if (!isLoading) onOpenChange(v);
      }}
    >
      <ResponsiveAlertDialogContent mobileClassName="px-4">
        <ResponsiveAlertDialogHeader>
          <ResponsiveAlertDialogTitle>{title}</ResponsiveAlertDialogTitle>
          <ResponsiveAlertDialogDescription>
            {description}
          </ResponsiveAlertDialogDescription>
        </ResponsiveAlertDialogHeader>
        <ResponsiveAlertDialogFooter>
          <ResponsiveAlertDialogCancel disabled={isLoading}>
            {cancelLabel}
          </ResponsiveAlertDialogCancel>
          <ResponsiveAlertDialogAction
            className={cn(buttonVariants({ variant: "destructive" }))}
            disabled={isLoading}
            onClick={(e) => {
              e.preventDefault();
              handleConfirm();
            }}
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                {loadingLabel}
              </>
            ) : (
              confirmLabel
            )}
          </ResponsiveAlertDialogAction>
        </ResponsiveAlertDialogFooter>
      </ResponsiveAlertDialogContent>
    </ResponsiveAlertDialog>
  );
}

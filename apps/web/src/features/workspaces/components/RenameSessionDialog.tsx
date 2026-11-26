import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@aira/ui/components/input";
import { Button } from "@aira/ui/components/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
} from "@/components/shared/responsive-modal";

interface RenameSessionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentName: string;
  onConfirm: (name: string) => Promise<void>;
}

export function RenameSessionDialog({
  open,
  onOpenChange,
  currentName,
  onConfirm,
}: RenameSessionDialogProps) {
  const [name, setName] = useState(currentName);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (open) setName(currentName);
  }, [open, currentName]);

  const canSubmit = name.trim().length > 0 && name.trim() !== currentName;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setIsLoading(true);
    try {
      await onConfirm(name.trim());
      onOpenChange(false);
    } catch {
      // Error handled by caller
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(v) => {
        if (!isLoading) onOpenChange(v);
      }}
    >
      <ResponsiveDialogContent className="max-w-[400px]">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Renomear conversa</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Escolha um novo nome para essa conversa.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className="px-6 py-4">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome da conversa"
            disabled={isLoading}
            onKeyDown={(e) => {
              if (e.key === "Enter" && canSubmit) handleSubmit();
            }}
            autoFocus
          />
        </div>
        <ResponsiveDialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isLoading}
          >
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit || isLoading}>
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Salvando...
              </>
            ) : (
              "Salvar"
            )}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

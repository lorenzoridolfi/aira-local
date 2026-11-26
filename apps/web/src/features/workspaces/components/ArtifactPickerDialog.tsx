import { Button } from "@aira/ui/components/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogFooter,
} from "@/components/shared/responsive-modal";
import { ArtifactPicker } from "./ArtifactPicker";

interface ArtifactPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pendingIds: string[];
  onToggle: (id: string) => void;
  onSave: () => void;
}

export function ArtifactPickerDialog({
  open,
  onOpenChange,
  pendingIds,
  onToggle,
  onSave,
}: ArtifactPickerDialogProps) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        className="max-w-md max-h-[80vh] flex flex-col"
        mobileClassName="max-h-[85vh] flex flex-col px-4"
      >
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Itens Criados</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <div className="flex-1 overflow-y-auto py-2">
          <ArtifactPicker selectedIds={pendingIds} onToggle={onToggle} />
        </div>
        <ResponsiveDialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={onSave}>Salvar</Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

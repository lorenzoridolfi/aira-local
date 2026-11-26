import { useEffect, useState } from "react";
import { Button } from "@aira/ui/components/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogFooter,
} from "@/components/shared/responsive-modal";
import { ArtifactPicker } from "./AttachmentArtifactPicker";
import { refsFromIds } from "./attachments/picker-model";
import type { AttachmentRef } from "./attachments/types";

interface ArtifactPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (refs: AttachmentRef[]) => void;
}

export function ArtifactPickerDialog({ open, onOpenChange, onConfirm }: ArtifactPickerDialogProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Zera a seleção sempre que o dialog reabre.
  useEffect(() => {
    if (open) setSelectedIds(new Set());
  }, [open]);

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        className="max-w-md max-h-[80vh] flex flex-col"
        mobileClassName="max-h-[85vh] flex flex-col px-4"
      >
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Itens criados</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <div className="flex-1 overflow-y-auto py-2">
          <ArtifactPicker selectedIds={selectedIds} onSelectionChange={setSelectedIds} />
        </div>
        <ResponsiveDialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            disabled={selectedIds.size === 0}
            onClick={() => {
              onConfirm(refsFromIds(selectedIds));
              onOpenChange(false);
            }}
          >
            Salvar
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

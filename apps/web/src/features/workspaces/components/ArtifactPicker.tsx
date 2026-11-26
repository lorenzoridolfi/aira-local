import { ClipboardPen } from "lucide-react";

interface ArtifactPickerProps {
  selectedIds: string[];
  onToggle: (id: string) => void;
}

export function ArtifactPicker({ selectedIds: _selectedIds, onToggle: _onToggle }: ArtifactPickerProps) {
  return (
    <div className="flex flex-col gap-4">
      <section>
        <div className="flex items-center gap-1.5 mb-2">
          <ClipboardPen className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-xs font-medium text-muted-foreground">Pesquisa qualitativa</span>
        </div>
        <div className="flex items-center justify-center py-6">
          <p className="text-xs text-muted-foreground/70">Nenhuma pesquisa disponível</p>
        </div>
      </section>
    </div>
  );
}

import { useState } from "react";
import { LibraryBig } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Chip } from "@aira/ui/components/chip";
import { Label } from "@aira/ui/components/label";
import { MOCK_KNOWLEDGE_DOCS } from "@/mocks/knowledge-mock-data"; // @mock
import { KnowledgePickerDialog } from "./KnowledgePickerDialog";

/**
 * KnowledgeLinkField — seção "Conhecimento" dos form dialogs de squad/expert:
 * chips dos docs vinculados + "Vincular da biblioteca" (abre o picker).
 * Controlado por ids (o dono do form guarda knowledgeIds e manda no onSave).
 */
export function KnowledgeLinkField({
  value,
  onChange,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const linked = MOCK_KNOWLEDGE_DOCS.filter((d) => value.includes(d.id));

  return (
    <div className="flex flex-col gap-1.5">
      <Label>Conhecimento</Label>
      {linked.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {linked.map((doc) => (
            <Chip
              key={doc.id}
              variant="outline"
              size="sm"
              action="remove"
              actionLabel={`Remover ${doc.name}`}
              onAction={() => onChange(value.filter((id) => id !== doc.id))}
            >
              <span className="max-w-40 truncate">{doc.name}</span>
            </Chip>
          ))}
        </div>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => setPickerOpen(true)}
      >
        <LibraryBig className="size-3.5" />
        Vincular da biblioteca
      </Button>
      <KnowledgePickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onConfirm={(docs) =>
          // Merge sem duplicar: re-vincular um doc já presente é no-op.
          onChange([...new Set([...value, ...docs.map((d) => d.id)])])
        }
      />
    </div>
  );
}

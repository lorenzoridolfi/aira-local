import { useRef, useState } from "react";
import { LibraryBig, Plus, Paperclip, Shapes } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { ArtifactPickerDialog } from "../AttachmentArtifactPickerDialog";
import { KnowledgePickerDialog } from "@/features/knowledge/KnowledgePickerDialog";
import type { AttachmentRef } from "./types";

const DEFAULT_ACCEPT = ".pdf,.docx,.pptx,.xlsx,.png,.jpg,.jpeg";

/**
 * "+" auto-contido: dropdown [Anexar arquivo · Itens criados], input file
 * escondido e o ArtifactPickerDialog. Arquivos viram refs {kind:"file"};
 * itens criados vêm do dialog. Sempre chama onAdd.
 */
export function AttachmentMenu({
  onAdd,
  disabled,
  trigger,
  accept = DEFAULT_ACCEPT,
}: {
  onAdd: (refs: AttachmentRef[]) => void;
  disabled?: boolean;
  trigger?: React.ReactNode;
  accept?: string;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);

  const handleFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length) {
      onAdd(
        picked.map((file) => ({
          kind: "file" as const,
          id: crypto.randomUUID(),
          name: file.name,
          size: file.size,
          file,
        })),
      );
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={accept}
        className="hidden"
        aria-label="Anexar arquivo"
        onChange={handleFiles}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {trigger ?? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={disabled}
              className="rounded-full text-muted-foreground hover:text-foreground"
              aria-label="Adicionar anexo"
            >
              <Plus className="size-4" />
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent size="xs" align="start" className="w-[240px]">
          <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
            <Paperclip className="size-4" />
            Anexar arquivo
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setPickerOpen(true)}>
            <Shapes className="size-4" />
            Itens criados
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setKnowledgeOpen(true)}>
            <LibraryBig className="size-4" />
            Da biblioteca
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ArtifactPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onConfirm={(refs) => onAdd(refs)}
      />
      {/* Base de conhecimento: docs escolhidos viram refs {kind:"knowledge"}. */}
      <KnowledgePickerDialog
        open={knowledgeOpen}
        onOpenChange={setKnowledgeOpen}
        onConfirm={(docs) =>
          onAdd(
            docs.map((d) => ({
              kind: "knowledge" as const,
              id: d.id,
              name: d.name,
              size: d.size,
            })),
          )
        }
      />
    </>
  );
}

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Button } from "@aira/ui/components/button";
import { Checkbox } from "@aira/ui/components/checkbox";
import { Input } from "@aira/ui/components/input";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { MOCK_KNOWLEDGE_DOCS } from "@/mocks/knowledge-mock-data"; // @mock
import {
  knowledgeCategoryLabel,
  matchesKnowledgeSearch,
  type KnowledgeDoc,
} from "./knowledge-nav";

/**
 * KnowledgePickerDialog — seleção de docs da biblioteca pra anexar/vincular.
 * Usado pelo "+" do PromptBar (base de conhecimento da task) e pelos form
 * dialogs de squad/expert (vínculo do agente). Fonte mock; multi-select.
 */
export function KnowledgePickerDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (docs: KnowledgeDoc[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Estado limpo a cada abertura — seleção não vaza entre usos.
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIds([]);
  }, [open]);

  const visible = MOCK_KNOWLEDGE_DOCS.filter((d) => matchesKnowledgeSearch(d, query));

  const toggle = (id: string) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  const handleConfirm = () => {
    onConfirm(MOCK_KNOWLEDGE_DOCS.filter((d) => selectedIds.includes(d.id)));
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Anexar da biblioteca</DialogTitle>
          <DialogDescription>
            Escolha os documentos da base de conhecimento.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Buscar na biblioteca"
              placeholder="Buscar por nome, descrição ou tag"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-8 pl-8 text-sm"
            />
          </div>
          <ScrollArea className="h-56 rounded-md border border-border">
            <div className="flex flex-col gap-0.5 p-2">
              {visible.map((doc) => (
                <label
                  key={doc.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent/10"
                >
                  <Checkbox
                    checked={selectedIds.includes(doc.id)}
                    onCheckedChange={() => toggle(doc.id)}
                    aria-label={doc.name}
                  />
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                    {doc.name}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground/70">
                    {knowledgeCategoryLabel(doc.category)}
                  </span>
                </label>
              ))}
              {visible.length === 0 && (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  Nada encontrado com essa busca.
                </p>
              )}
            </div>
          </ScrollArea>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={handleConfirm} disabled={selectedIds.length === 0}>
            Anexar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

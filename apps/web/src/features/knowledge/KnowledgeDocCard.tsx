import { File, FileSpreadsheet, FileText, FileType } from "lucide-react";
import { Card } from "@aira/ui/components/card";
import { knowledgeCategoryLabel, type KnowledgeDoc, type KnowledgeDocType } from "./knowledge-nav";

/** Ícone por tipo de arquivo — mesmo vocabulário visual dos anexos. Exportado
    pra árvore de pastas do explorer usar o mesmo mapeamento. */
export const KNOWLEDGE_TYPE_ICONS: Record<KnowledgeDocType, typeof FileText> = {
  pdf: File,
  docx: FileType,
  xlsx: FileSpreadsheet,
  md: FileText,
  txt: FileText,
};

/** "412000" → "412 KB" (aproximação legível pro card; mock não precisa de precisão). */
export function formatDocSize(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

/** Card do grid da biblioteca — article pra o grid ser navegável por leitor. */
export function KnowledgeDocCard({
  doc,
  onOpen,
  categoryLabel,
}: {
  doc: KnowledgeDoc;
  onOpen?: (doc: KnowledgeDoc) => void;
  /** Label da pasta (as pastas são renomeáveis no mock); fallback no catálogo. */
  categoryLabel?: string;
}) {
  const Icon = KNOWLEDGE_TYPE_ICONS[doc.type];
  return (
    // Card do DS com asChild: preserva a semântica de <article> no grid.
    <Card
      asChild
      className="min-w-0 gap-0 transition-colors hover:border-accent/40 hover:bg-accent/5"
    >
      <article
        aria-label={doc.name}
        // Arrastável pra uma pasta da árvore (payload = id do doc, mesmo
        // contrato do nodeDragData/onNodeDrop da ArtifactTree).
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", doc.id);
          e.dataTransfer.effectAllowed = "move";
        }}
      >
      <button
        type="button"
        onClick={() => onOpen?.(doc)}
        className="flex w-full flex-col gap-2 p-4 text-left"
      >
        <div className="flex items-center gap-2">
          <Icon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {doc.name}
          </span>
        </div>
        <p className="line-clamp-2 text-xs text-muted-foreground">{doc.description}</p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground/70">
          <span>{categoryLabel ?? knowledgeCategoryLabel(doc.category)}</span>
          <span aria-hidden>·</span>
          <span>{formatDocSize(doc.size)}</span>
          <span aria-hidden>·</span>
          <span>{doc.updatedAt}</span>
        </div>
      </button>
      </article>
    </Card>
  );
}

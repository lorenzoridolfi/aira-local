import { Paperclip, ClipboardPen, LibraryBig, Shapes, Box, X } from "lucide-react";
import { Progress } from "@aira/ui/components/progress";
import { cn } from "@/lib/utils";
import { attachmentLabel, type AttachmentRef, type AttachmentStage, type ChipStatus } from "./types";

const ICONS = {
  file: Paperclip,
  quali: ClipboardPen,
  space: Box,
  knowledge: LibraryBig,
  "deliverable-artifact": Shapes,
} as const;

const STAGE_LABELS: Record<AttachmentStage, string> = {
  stored: "lendo",
  extracting: "lendo",
  indexing: "indexando",
  summarizing: "resumindo",
};

const clampPct = (pct: number) => Math.min(100, Math.max(0, Math.round(pct)));

function statusText(status: ChipStatus): string {
  switch (status.kind) {
    case "uploading":
      return `enviando ${clampPct(status.pct)}%`;
    case "processing":
      return STAGE_LABELS[status.stage];
    case "ready":
      return "pronto";
    case "ready_without_summary":
      return "pronto, sem resumo";
    case "failed":
    case "unavailable":
      return status.message;
  }
}

const isError = (status: ChipStatus | undefined) =>
  status?.kind === "failed" || status?.kind === "unavailable";

export function AttachmentChip({
  attachment,
  onRemove,
  status,
}: {
  attachment: AttachmentRef;
  onRemove?: (id: string) => void;
  /** Estado do envio/processamento; sem ele o chip é só o rótulo. */
  status?: ChipStatus;
}) {
  const Icon = ICONS[attachment.kind];
  const label = attachmentLabel(attachment);
  const error = isError(status);
  const busy = status?.kind === "uploading" || status?.kind === "processing";
  return (
    <div
      data-testid="attachment-chip"
      aria-busy={status ? busy : undefined}
      className={cn(
        "relative overflow-hidden inline-flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-md text-xs",
        "bg-muted text-foreground border border-border",
        error && "border-destructive/30",
      )}
    >
      <Icon className="size-3 shrink-0 text-muted-foreground" />
      <span className="truncate max-w-[180px]">{label}</span>
      {status && (
        <span
          role={error ? "alert" : "status"}
          title={error ? statusText(status) : undefined}
          className={cn(
            "truncate max-w-[200px] shrink-0",
            error ? "text-destructive" : "text-muted-foreground",
            status.kind === "ready" && "text-success",
          )}
        >
          · {statusText(status)}
        </span>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={() => onRemove(attachment.id)}
          className="p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-accent/10 transition-colors"
          aria-label={`Remover ${label}`}
        >
          <X className="size-3" />
        </button>
      )}
      {status?.kind === "uploading" && (
        // O `Progress` do @aira/ui não repassa `value` ao Radix: o aria-valuenow vai explícito.
        <Progress
          value={clampPct(status.pct)}
          aria-valuenow={clampPct(status.pct)}
          aria-label={`Enviando ${label}`}
          className="absolute inset-x-0 bottom-0 h-0.5 rounded-none"
        />
      )}
    </div>
  );
}

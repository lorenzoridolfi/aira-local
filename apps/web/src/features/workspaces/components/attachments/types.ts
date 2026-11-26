export type AttachmentRef =
  | {
      kind: "file";
      id: string;
      name: string;
      size: number;
      file?: File;
      /** Id do `orch_document` no RAG do cliente, quando o anexo já subiu (home). */
      documentId?: string;
    }
  | { kind: "quali"; id: string; title: string }
  | { kind: "space"; id: string; name: string }
  /** Doc da base de conhecimento (/canvas/library) — mock, sem File. */
  | { kind: "knowledge"; id: string; name: string; size: number }
  | {
      kind: "deliverable-artifact";
      id: string;
      deliveryId: string;
      deliveryName: string;
      folder: string | null;
      file: string;
      label: string;
    };

/** Etapa do processamento de um anexo enviado (espelha `orch_document.stage`). */
export type AttachmentStage = "stored" | "extracting" | "indexing" | "summarizing";

/**
 * Estado de um anexo enviado, exibido no chip. `message` já vem em texto para o
 * usuário (o mapa de `failure_code` mora em `rag-attachments.ts`).
 */
export type ChipStatus =
  | { kind: "uploading"; pct: number }
  | { kind: "processing"; stage: AttachmentStage }
  | { kind: "ready" }
  | { kind: "ready_without_summary" }
  | { kind: "failed"; message: string }
  | { kind: "unavailable"; message: string };

export interface DeliverableFolder {
  name: string;
  files: string[];
}

export interface SquadDeliverable {
  id: string;
  name: string;
  squadId: string;
  date: string;
  /** Arquivos soltos do entregável (ex.: o entregável final) — fora de pasta. */
  files?: string[];
  folders: DeliverableFolder[];
}

/** Texto exibido no chip / na lista para qualquer tipo de anexo. */
export function attachmentLabel(ref: AttachmentRef): string {
  switch (ref.kind) {
    case "file":
      return ref.name;
    case "quali":
      return ref.title;
    case "space":
      return ref.name;
    case "knowledge":
      return ref.name;
    case "deliverable-artifact":
      return ref.label;
  }
}

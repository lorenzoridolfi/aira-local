import type { SourceType } from "./SourceItem";
import type { UploadedSource } from "../hooks/use-knowledge-uploads";
import type { DocumentApiItem } from "../services/workspace-api-service";

export function artifactToSourceType(type: string): SourceType {
  switch (type) {
    case "persona": return "doc";
    case "interview": return "doc";
    default: return "file";
  }
}

export function extToSourceType(name: string): SourceType {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "pdf": return "pdf";
    case "doc": case "docx": return "doc";
    case "xls": case "xlsx": case "csv": return "excel";
    case "png": case "jpg": case "jpeg": case "svg": case "gif": case "webp": return "image";
    case "md": return "md";
    default: return "file";
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Documento da API → item da base de conhecimento do painel. */
export function documentToUploadedSource(doc: DocumentApiItem): UploadedSource {
  return {
    id: doc.id,
    title: doc.title || doc.fileName,
    type: extToSourceType(doc.fileName),
    size: formatFileSize(doc.fileSize),
    isActive: true,
    signedUrl: doc.signedUrl,
    indexingStatus: doc.indexingStatus as UploadedSource["indexingStatus"],
    indexError: typeof doc.metadata?.indexError === "string" ? doc.metadata.indexError : undefined,
  };
}

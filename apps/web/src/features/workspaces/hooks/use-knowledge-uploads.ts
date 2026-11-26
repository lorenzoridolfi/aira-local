import { useState, useRef, useEffect, useCallback } from "react";
import { toast } from "sonner";
import type { SourceType } from "../components/SourceItem";
import type { UploadRow } from "../components/UploadRowsList";
import {
  extToSourceType,
  formatFileSize,
} from "../components/knowledge-panel-helpers";
import { randomToken } from "@/lib/random";
import { startChunkedUpload } from "../services/chunked-uploader";
import type { UploadController } from "../services/chunked-uploader";
import {
  UPLOAD_MAX_FILE_SIZE_BYTES,
  UPLOAD_ALLOWED_MIME_TYPES,
  mimeDoArquivo,
} from "../constants/upload";
import { useAuth } from "@/providers/AuthProvider";

export type IndexingStatus = 'PENDING' | 'PROCESSING' | 'INDEXED' | 'FAILED';

export interface UploadedSource {
  id: string;
  title: string;
  type: SourceType;
  size: string;
  isActive: boolean;
  signedUrl?: string;
  indexingStatus?: IndexingStatus;
  /** Por que a indexação falhou, em texto para o usuário. */
  indexError?: string;
}

const UPLOAD_ROW_REMOVAL_DELAY_MS = 800;

function setRowProgress(
  rows: UploadRow[],
  id: string,
  progress: number,
): UploadRow[] {
  return rows.map((r) => (r.id === id ? { ...r, progress } : r));
}

function markRowDone(rows: UploadRow[], id: string): UploadRow[] {
  return rows.map((r) =>
    r.id === id ? { ...r, progress: 100, status: "done" } : r,
  );
}

function markRowError(rows: UploadRow[], id: string): UploadRow[] {
  return rows.map((r) => (r.id === id ? { ...r, status: "error" } : r));
}

function removeRow(rows: UploadRow[], id: string): UploadRow[] {
  return rows.filter((r) => r.id !== id);
}

interface UseKnowledgeUploadsOptions {
  workspaceId: string;
  initialUploadedSources?: UploadedSource[];
  onUploadComplete?: (source: UploadedSource) => void;
  /** `x-customer-id` do cliente selecionado (`useTenantScope`). */
  customerHeaders?: Record<string, string>;
  /**
   * Avisado quando um upload termina, para o dono da lista (`useWorkspace`)
   * recarregar do backend. A inserção local é só otimista: o efeito de
   * re-semeadura abaixo a substitui pela lista que o dono mantém.
   */
  onDocumentsChanged?: () => void;
}

export function useKnowledgeUploads({
  workspaceId,
  initialUploadedSources,
  onUploadComplete,
  customerHeaders,
  onDocumentsChanged,
}: UseKnowledgeUploadsOptions) {
  const { accessToken } = useAuth();
  const [isDragging, setIsDragging] = useState(false);
  const [uploadRows, setUploadRows] = useState<UploadRow[]>([]);
  const [uploadedSources, setUploadedSources] = useState<UploadedSource[]>(
    () => initialUploadedSources ?? [],
  );
  const isUploading = uploadRows.some((r) => r.status === "uploading");
  const dragCounterRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const controllersRef = useRef<Map<string, UploadController>>(new Map());
  // Linhas do último render, para decisões fora de updater. Ler uma variável
  // mutada DENTRO do updater de `setUploadRows` não funciona: no React 19 ele é
  // diferido para o render, e a leitura logo depois via sempre o valor inicial.
  const uploadRowsRef = useRef(uploadRows);
  uploadRowsRef.current = uploadRows;

  useEffect(() => {
    if (initialUploadedSources) setUploadedSources(initialUploadedSources);
  }, [initialUploadedSources]);

  const validateFile = useCallback((file: File): string | null => {
    if (!UPLOAD_ALLOWED_MIME_TYPES.has(mimeDoArquivo(file))) {
      return "Tipo de arquivo não suportado. Envie PDF, Word, Excel, PowerPoint, imagem ou texto.";
    }
    if (file.size > UPLOAD_MAX_FILE_SIZE_BYTES) {
      return "Arquivo excede o limite de 500 MB.";
    }
    return null;
  }, []);

  const scheduleRowRemoval = useCallback((id: string) => {
    setTimeout(() => {
      setUploadRows((prev) => removeRow(prev, id));
    }, UPLOAD_ROW_REMOVAL_DELAY_MS);
  }, []);

  const uploadSingleFile = useCallback(
    (row: UploadRow) => {
      const controller = startChunkedUpload({
        file: row.file,
        workspaceId,
        token: accessToken,
        customerHeaders,
        onProgress: (percent) => {
          setUploadRows((prev) => setRowProgress(prev, row.id, percent));
        },
        onComplete: (result) => {
          // O controller só sai do mapa ao concluir, falhar ou ser dispensado:
          // se ele não está mais lá, a linha foi dispensada e nada é registrado.
          const stillActive = controllersRef.current.has(row.id);
          controllersRef.current.delete(row.id);
          if (!stillActive) return;

          setUploadRows((prev) => markRowDone(prev, row.id));

          const newSource: UploadedSource = {
            id: result.documentId ?? `source-${row.id}`,
            title: row.name,
            type: extToSourceType(row.name),
            size: formatFileSize(row.file.size),
            isActive: true,
          };

          toast.success("Arquivo enviado com sucesso");

          if (onUploadComplete) {
            onUploadComplete(newSource);
          } else {
            setUploadedSources((prev) => [...prev, newSource]);
          }
          onDocumentsChanged?.();

          scheduleRowRemoval(row.id);
        },
        onError: () => {
          controllersRef.current.delete(row.id);
          setUploadRows((prev) => markRowError(prev, row.id));
          toast.error("Falha no envio do arquivo");
        },
      });

      controllersRef.current.set(row.id, controller);
    },
    [
      workspaceId,
      accessToken,
      customerHeaders,
      onUploadComplete,
      onDocumentsChanged,
      scheduleRowRemoval,
    ],
  );

  const handleFileSelect = useCallback(
    async (files: FileList | File[]) => {
      const fileArray = Array.from(files);
      const file = fileArray[0];
      if (!file) return;

      const error = validateFile(file);
      if (error) {
        toast.error(error);
        return;
      }

      const row: UploadRow = {
        id: `upload-${Date.now()}-${randomToken(5)}`,
        file,
        name: file.name,
        progress: 0,
        status: "uploading",
      };

      setUploadRows((prev) => [...prev, row]);
      uploadSingleFile(row);

      if (fileInputRef.current) fileInputRef.current.value = "";
    },
    [validateFile, uploadSingleFile],
  );

  const retryUpload = useCallback(
    (id: string) => {
      const rowToRetry = uploadRowsRef.current.find((r) => r.id === id);
      if (!rowToRetry) return;
      setUploadRows((prev) =>
        prev.map((r) =>
          r.id === id ? { ...r, progress: 0, status: "uploading" } : r,
        ),
      );
      uploadSingleFile({ ...rowToRetry, progress: 0, status: "uploading" });
    },
    [uploadSingleFile],
  );

  const dismissUpload = useCallback((id: string) => {
    const controller = controllersRef.current.get(id);
    if (controller) {
      controller.abort();
      controllersRef.current.delete(id);
    }
    setUploadRows((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current++;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) setIsDragging(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      dragCounterRef.current = 0;
      const files = e.dataTransfer.files;
      if (files && files.length > 0) handleFileSelect(files);
    },
    [handleFileSelect],
  );

  return {
    isDragging,
    isUploading,
    uploadRows,
    uploadedSources,
    setUploadedSources,
    fileInputRef,
    handleFileSelect,
    retryUpload,
    dismissUpload,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
  };
}

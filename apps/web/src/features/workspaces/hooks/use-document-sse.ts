import { useEffect, useRef, useState, useCallback } from "react";
import { toast } from "sonner";
import { useAuth } from "@/providers/AuthProvider";
import {
  connectDocumentSse,
  type DocumentStatusSseEvent,
} from "../services/document-sse.service";
import type { UploadedSource } from "./use-knowledge-uploads";

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30000;

interface UseDocumentSseOptions {
  workspaceId: string | undefined;
  documents: UploadedSource[];
  onStatusChange: (documentId: string, status: UploadedSource["indexingStatus"]) => void;
}

export function useDocumentSse({
  workspaceId,
  documents,
  onStatusChange,
}: UseDocumentSseOptions) {
  const { accessToken } = useAuth();
  const [connected, setConnected] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const documentsRef = useRef(documents);
  documentsRef.current = documents;
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  const cleanup = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setConnected(false);
  }, []);

  const connect = useCallback(() => {
    if (!workspaceId || !accessToken) return;

    cleanup();

    const controller = new AbortController();
    abortRef.current = controller;
    setConnected(true);
    reconnectAttemptRef.current = 0;

    connectDocumentSse({
      workspaceId,
      accessToken,
      signal: controller.signal,
      onEvent: (event: DocumentStatusSseEvent) => {
        onStatusChangeRef.current(event.documentId, event.status);

        const doc = documentsRef.current.find((d) => d.id === event.documentId);
        const docName = doc?.title ?? "Documento";

        if (event.status === "INDEXED") {
          toast.success(`${docName} indexado com sucesso`);
        } else if (event.status === "FAILED") {
          toast.error(`Falha ao indexar ${docName}`);
        }
      },
      onError: () => {
        setConnected(false);
        scheduleReconnect();
      },
    }).then(() => {
      if (!controller.signal.aborted) {
        setConnected(false);
        scheduleReconnect();
      }
    });
  }, [workspaceId, accessToken, cleanup]);

  const scheduleReconnect = useCallback(() => {
    const attempt = reconnectAttemptRef.current;
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** attempt, RECONNECT_MAX_MS);
    reconnectAttemptRef.current = attempt + 1;

    reconnectTimerRef.current = setTimeout(() => {
      connect();
    }, delay);
  }, [connect]);

  useEffect(() => {
    connect();
    return cleanup;
  }, [connect, cleanup]);

  return { sseConnected: connected };
}

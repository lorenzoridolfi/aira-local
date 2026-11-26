import { API_BASE } from "@/lib/env";

export interface DocumentStatusSseEvent {
  documentId: string;
  status: "PENDING" | "PROCESSING" | "INDEXED" | "FAILED";
  workspaceId: string;
}

export interface DocumentSseConnection {
  close: () => void;
}

interface ConnectOptions {
  workspaceId: string;
  accessToken: string;
  onEvent: (event: DocumentStatusSseEvent) => void;
  onError?: () => void;
  signal?: AbortSignal;
}

/** Payload JSON de uma linha `data:` do SSE; null se a linha não for uma. */
function sseDataPayload(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return null;
  return trimmed.slice(5).trim() || null;
}

/** Emite a linha quando ela carrega um evento de status completo. */
function emitStatusLine(
  line: string,
  onEvent: (event: DocumentStatusSseEvent) => void
): void {
  const jsonStr = sseDataPayload(line);
  if (!jsonStr) return;
  try {
    const parsed = JSON.parse(jsonStr);
    const payload = parsed.data as DocumentStatusSseEvent | undefined;
    if (payload?.documentId && payload?.status) {
      onEvent(payload);
    }
  } catch {
    // ignore malformed lines
  }
}

/**
 * Lê o corpo linha a linha até o fim do stream. A cauda sem `\n` final é
 * descartada — é o protocolo atual deste endpoint (o backend sempre fecha o
 * frame com quebra de linha).
 */
async function readSseLines(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  onLine: (line: string) => void
): Promise<void> {
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) return;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.forEach(onLine);
  }
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export async function connectDocumentSse({
  workspaceId,
  accessToken,
  onEvent,
  onError,
  signal,
}: ConnectOptions): Promise<void> {
  const url = `${API_BASE}/app/documents/events?workspaceId=${encodeURIComponent(workspaceId)}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });

  if (!res.ok) {
    onError?.();
    return;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    onError?.();
    return;
  }

  try {
    await readSseLines(reader, (line) => emitStatusLine(line, onEvent));
  } catch (err: unknown) {
    // Abort é encerramento normal (unmount/troca de workspace), não erro.
    if (isAbortError(err)) return;
    onError?.();
  } finally {
    reader.releaseLock();
  }
}

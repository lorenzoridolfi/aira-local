import {
  initiateUpload,
  uploadPart,
  completeUpload,
  abortUpload,
} from "./upload.service";
import type {
  CompleteUploadResponse,
  UploadPartResponse,
} from "./upload.service";
import { mimeDoArquivo } from "../constants/upload";

const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 1000;

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface ChunkedUploaderOptions {
  file: File;
  workspaceId: string;
  token: string | null;
  /** `x-customer-id` do cliente selecionado (`useTenantScope`); ver `upload.service`. */
  customerHeaders?: Record<string, string>;
  chunkSize?: number;
  onProgress: (percent: number) => void;
  onComplete: (result: CompleteUploadResponse) => void;
  onError: (error: Error) => void;
  signal?: AbortSignal;
}

export interface UploadController {
  abort: () => void;
}

export function startChunkedUpload(
  options: ChunkedUploaderOptions,
): UploadController {
  const {
    file,
    workspaceId,
    token,
    customerHeaders,
    chunkSize = DEFAULT_CHUNK_SIZE,
    onProgress,
    onComplete,
    onError,
    signal: externalSignal,
  } = options;

  const abortController = new AbortController();
  let uploadId: string | null = null;
  let aborted = false;

  const combinedSignal = externalSignal
    ? composeAbortSignals(externalSignal, abortController.signal)
    : abortController.signal;

  const run = async () => {
    try {
      const initResponse = await initiateUpload(
        token,
        {
          workspaceId,
          fileName: file.name,
          mimeType: mimeDoArquivo(file),
          fileSize: file.size,
        },
        combinedSignal,
        customerHeaders,
      );

      uploadId = initResponse.uploadId;
      const totalParts = initResponse.totalParts;
      const effectiveChunkSize = initResponse.chunkSize || chunkSize;
      const parts: UploadPartResponse[] = [];

      for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
        if (aborted || combinedSignal.aborted) return;

        const start = (partNumber - 1) * effectiveChunkSize;
        const end = Math.min(start + effectiveChunkSize, file.size);
        const chunk = file.slice(start, end);

        const partResult = await uploadPartWithRetry(
          token,
          uploadId,
          partNumber,
          chunk,
          combinedSignal,
          customerHeaders,
        );
        parts.push(partResult);

        const percent = Math.round((partNumber / totalParts) * 100);
        onProgress(percent);
      }

      if (aborted || combinedSignal.aborted) return;

      const result = await completeUpload(
        token,
        uploadId,
        { parts: parts.map((p) => ({ partNumber: p.partNumber, etag: p.etag })) },
        combinedSignal,
        customerHeaders,
      );

      onComplete(result);
    } catch (err) {
      if (aborted || combinedSignal.aborted) return;
      if (uploadId) {
        abortUpload(token, uploadId, customerHeaders).catch(() => {});
      }
      onError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  run();

  return {
    abort: () => {
      aborted = true;
      abortController.abort();
      if (uploadId) {
        abortUpload(token, uploadId, customerHeaders).catch(() => {});
      }
    },
  };
}

async function uploadPartWithRetry(
  token: string | null,
  uploadId: string,
  partNumber: number,
  chunk: Blob,
  signal: AbortSignal,
  customerHeaders?: Record<string, string>,
): Promise<UploadPartResponse> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await uploadPart(token, uploadId, partNumber, chunk, signal, customerHeaders);
    } catch (err) {
      if (signal.aborted) throw err;
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < MAX_RETRIES) {
        await delay(RETRY_BASE_DELAY_MS * 2 ** attempt);
      }
    }
  }

  throw lastError ?? new Error("Falha ao enviar a parte do arquivo.");
}

function composeAbortSignals(
  ...signals: AbortSignal[]
): AbortSignal {
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      return controller.signal;
    }
    signal.addEventListener("abort", () => controller.abort(signal.reason), {
      once: true,
    });
  }
  return controller.signal;
}

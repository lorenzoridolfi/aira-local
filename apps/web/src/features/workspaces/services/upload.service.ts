const API_BASE =
  (import.meta as any).env?.VITE_API_URL ?? "http://localhost:3000";
const TENANT_STORAGE_KEY = "currentTenantId";

function getTenantId(): string {
  try {
    return sessionStorage.getItem(TENANT_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

/**
 * O `X-Tenant-Id` é apagado pelo gateway e re-derivado do JWT; quem leva o
 * cliente selecionado do mjv-admin até o backend é o `x-customer-id` de
 * `customerHeaders` (`useTenantScope`). Sem ele o upload caía no tenant do
 * token e o documento sumia do espaço do cliente.
 */
function baseHeaders(
  token: string | null,
  customerHeaders?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = { ...customerHeaders };
  const tenantId = getTenantId();
  if (tenantId) headers["X-Tenant-Id"] = tenantId;
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return headers;
}

export interface InitiateUploadRequest {
  workspaceId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
}

export interface InitiateUploadResponse {
  uploadId: string;
  s3Key: string;
  chunkSize: number;
  totalParts: number;
}

export interface UploadPartResponse {
  partNumber: number;
  etag: string;
}

export interface CompleteUploadRequest {
  parts: Array<{ partNumber: number; etag: string }>;
}

export interface CompleteUploadResponse {
  uploadId: string;
  documentId: string | null;
  key: string;
  bucket: string;
  etag: string;
  size: number;
}

export interface UploadStatusResponse {
  uploadId: string;
  status: string;
  fileName: string;
  totalParts: number;
  uploadedParts: number[];
  createdAt: string;
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Upload API ${res.status}: ${text || res.statusText}`);
  }
  return res.json();
}

export async function initiateUpload(
  token: string | null,
  data: InitiateUploadRequest,
  signal?: AbortSignal,
  customerHeaders?: Record<string, string>,
): Promise<InitiateUploadResponse> {
  const res = await fetch(`${API_BASE}/app/uploads`, {
    method: "POST",
    headers: { ...baseHeaders(token, customerHeaders), "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal,
  });
  return handleResponse<InitiateUploadResponse>(res);
}

export async function uploadPart(
  token: string | null,
  uploadId: string,
  partNumber: number,
  chunk: Blob,
  signal?: AbortSignal,
  customerHeaders?: Record<string, string>,
): Promise<UploadPartResponse> {
  const res = await fetch(
    `${API_BASE}/app/uploads/${uploadId}/parts/${partNumber}`,
    {
      method: "PUT",
      headers: {
        ...baseHeaders(token, customerHeaders),
        "Content-Type": "application/octet-stream",
      },
      body: chunk,
      signal,
    },
  );
  return handleResponse<UploadPartResponse>(res);
}

export async function completeUpload(
  token: string | null,
  uploadId: string,
  data: CompleteUploadRequest,
  signal?: AbortSignal,
  customerHeaders?: Record<string, string>,
): Promise<CompleteUploadResponse> {
  const res = await fetch(`${API_BASE}/app/uploads/${uploadId}/complete`, {
    method: "POST",
    headers: { ...baseHeaders(token, customerHeaders), "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal,
  });
  return handleResponse<CompleteUploadResponse>(res);
}

export async function abortUpload(
  token: string | null,
  uploadId: string,
  customerHeaders?: Record<string, string>,
): Promise<void> {
  const res = await fetch(`${API_BASE}/app/uploads/${uploadId}`, {
    method: "DELETE",
    headers: baseHeaders(token, customerHeaders),
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Abort failed: ${res.status}`);
  }
}

export async function getUploadStatus(
  token: string | null,
  uploadId: string,
  signal?: AbortSignal,
  customerHeaders?: Record<string, string>,
): Promise<UploadStatusResponse> {
  const res = await fetch(`${API_BASE}/app/uploads/${uploadId}`, {
    method: "GET",
    headers: baseHeaders(token, customerHeaders),
    signal,
  });
  return handleResponse<UploadStatusResponse>(res);
}

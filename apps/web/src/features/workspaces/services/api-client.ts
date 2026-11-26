// src/features/workspaces/services/api-client.ts
//
// Cliente HTTP centralizado para o backend de Workspaces (FastAPI, port 5802).
// Injeta header X-Tenant-Id (acting tenant) — backend valida contra mjv_scope_tenants do JWT.
// Decisão C3: ver D:\Git\.tasks\roles-fe-rendering-and-access-design.md §13.

const BACKEND_URL_KEY = "aira_backend_url";
const DEFAULT_BACKEND_URL = "http://localhost:5802/api";
const TENANT_STORAGE_KEY = "currentTenantId";

function getBackendUrl(): string {
  try {
    return localStorage.getItem(BACKEND_URL_KEY) || DEFAULT_BACKEND_URL;
  } catch {
    return DEFAULT_BACKEND_URL;
  }
}

function getActingTenantId(): string | null {
  try {
    return sessionStorage.getItem(TENANT_STORAGE_KEY);
  } catch {
    return null;
  }
}

function buildHeaders(extra?: HeadersInit): HeadersInit {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const tenantId = getActingTenantId();
  if (tenantId) headers["X-Tenant-Id"] = tenantId;
  if (extra) Object.assign(headers, extra as Record<string, string>);
  return headers;
}

export async function apiFetch<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const base = getBackendUrl();
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: buildHeaders(init?.headers),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Backend ${res.status}: ${text || res.statusText}`
    );
  }
  return res.json();
}

export function apiStream(
  path: string,
  body: unknown,
  signal?: AbortSignal
): Promise<Response> {
  const base = getBackendUrl();
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: buildHeaders(),
    body: JSON.stringify(body),
    signal,
  });
}

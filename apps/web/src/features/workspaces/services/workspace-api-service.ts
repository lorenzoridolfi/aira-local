import { apiFetch } from '@/lib/api';
import type { Workspace, CreateWorkspaceInput, WorkspaceListResponse, WorkspaceApiItem } from '../types';

export interface DocumentApiItem {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  indexingStatus: string;
  signedUrl: string;
  createdAt: string;
  updatedAt: string;
  /** Do api-app. `indexError` diz por que a última indexação falhou. */
  metadata?: Record<string, unknown> | null;
}

function mapApiItemToWorkspace(item: WorkspaceApiItem): Workspace {
  return {
    id: item.id,
    name: item.name,
    tenantIds: item.tenantIds ?? [],
    allClients: item.allClients ?? false,
    challenge: item.name,
    icon: item.icon ?? 'Box',
    color: item.color ?? '#6366f1',
    custom_instructions: item.context ?? undefined,
    rag_status: 'empty',
    artifact_ids: [],
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  };
}

export const workspaceApiService = {
  getWorkspaces: async (
    token: string | null,
    page = 1,
    limit = 20
  ): Promise<{ workspaces: Workspace[]; total: number }> => {
    const res = await apiFetch<WorkspaceListResponse>(
      `/app/workspaces?page=${page}&limit=${limit}`,
      { token }
    );
    return {
      workspaces: res.data.map(mapApiItemToWorkspace),
      total: res.total,
    };
  },

  getWorkspace: async (
    token: string | null,
    id: string,
    headers?: Record<string, string>
  ): Promise<Workspace> => {
    const res = await apiFetch<WorkspaceApiItem>(`/app/workspaces/${id}`, { token, headers });
    return mapApiItemToWorkspace(res);
  },

  createWorkspace: async (
    token: string | null,
    input: CreateWorkspaceInput,
    headers?: Record<string, string>
  ): Promise<Workspace> => {
    const res = await apiFetch<WorkspaceApiItem>('/app/workspaces', {
      token,
      headers,
      method: 'POST',
      body: JSON.stringify({
        name: input.name,
        icon: input.icon,
        color: input.color,
        context: input.custom_instructions,
      }),
    });
    return mapApiItemToWorkspace(res);
  },

  updateWorkspace: async (
    token: string | null,
    id: string,
    input: { name: string; icon: string; color: string; context: string | null },
    headers?: Record<string, string>
  ): Promise<Workspace> => {
    const res = await apiFetch<WorkspaceApiItem>(`/app/workspaces/${id}`, {
      token,
      headers,
      method: 'PUT',
      body: JSON.stringify(input),
    });
    return mapApiItemToWorkspace(res);
  },

  updateAudience: async (
    token: string | null,
    id: string,
    audience: { tenantIds: string[]; allClients: boolean },
    headers?: Record<string, string>
  ): Promise<Workspace> => {
    const res = await apiFetch<WorkspaceApiItem>(`/app/workspaces/${id}`, {
      token,
      headers,
      method: 'PUT',
      body: JSON.stringify(audience),
    });
    return mapApiItemToWorkspace(res);
  },

  deleteWorkspace: async (
    token: string | null,
    id: string,
    headers?: Record<string, string>
  ): Promise<void> => {
    await apiFetch<void>(`/app/workspaces/${id}`, {
      token,
      headers,
      method: 'DELETE',
    });
  },

  getDocuments: async (
    token: string | null,
    workspaceId: string,
    page = 1,
    limit = 100,
    headers?: Record<string, string>
  ): Promise<{ data: DocumentApiItem[]; total: number }> => {
    return apiFetch<{ data: DocumentApiItem[]; total: number }>(
      `/app/workspaces/${workspaceId}/documents?page=${page}&limit=${limit}`,
      { token, headers }
    );
  },

  deleteDocument: async (
    token: string | null,
    workspaceId: string,
    documentId: string,
    headers?: Record<string, string>
  ): Promise<void> => {
    await apiFetch<void>(
      `/app/workspaces/${workspaceId}/documents/${documentId}`,
      { token, headers, method: 'DELETE' }
    );
  },

  retryIndexing: async (
    token: string | null,
    workspaceId: string,
    documentId: string,
    headers?: Record<string, string>
  ): Promise<void> => {
    await apiFetch<void>(
      `/api/app/workspaces/${workspaceId}/documents/${documentId}/retry`,
      { token, headers, method: 'POST' }
    );
  },
};

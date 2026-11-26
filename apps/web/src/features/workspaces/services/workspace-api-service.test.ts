import { describe, it, expect, vi, beforeEach } from 'vitest';
import { workspaceApiService } from './workspace-api-service';

const mockResponse = {
  data: [
    {
      id: '123e4567-e89b-12d3-a456-426614174000',
      tenantIds: ['tenant-1'],
      allClients: false,
      name: 'Pesquisa UX',
      createdAt: '2026-04-01T10:00:00.000Z',
      updatedAt: '2026-04-02T14:30:00.000Z',
    },
    {
      id: '223e4567-e89b-12d3-a456-426614174001',
      tenantIds: ['tenant-1'],
      allClients: false,
      name: 'Análise Q2',
      createdAt: '2026-03-15T08:00:00.000Z',
      updatedAt: '2026-03-20T09:00:00.000Z',
    },
  ],
  total: 2,
  page: 1,
  limit: 20,
};

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('workspaceApiService.getWorkspaces', () => {
  it('retorna workspaces mapeados corretamente da API', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.resolve(mockResponse),
    });

    const result = await workspaceApiService.getWorkspaces('fake-token');

    expect(result.total).toBe(2);
    expect(result.workspaces).toHaveLength(2);
    expect(result.workspaces[0]).toEqual({
      id: '123e4567-e89b-12d3-a456-426614174000',
      name: 'Pesquisa UX',
      tenantIds: ['tenant-1'],
      allClients: false,
      challenge: 'Pesquisa UX',
      icon: 'Box',
      color: '#6366f1',
      rag_status: 'empty',
      artifact_ids: [],
      created_at: '2026-04-01T10:00:00.000Z',
      updated_at: '2026-04-02T14:30:00.000Z',
    });
  });

  it('envia Authorization header com o token', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.resolve(mockResponse),
    });

    await workspaceApiService.getWorkspaces('my-jwt-token');

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/app/workspaces?page=1&limit=20'),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer my-jwt-token',
        }),
      })
    );
  });

  it('lança erro quando a API retorna status não-ok', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      text: () => Promise.resolve('Token expirado'),
    });

    await expect(workspaceApiService.getWorkspaces('expired-token')).rejects.toThrow(
      'Token expirado'
    );
  });

  it('usa paginação customizada', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.resolve({ ...mockResponse, page: 2, limit: 10 }),
    });

    await workspaceApiService.getWorkspaces('token', 2, 10);

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/app/workspaces?page=2&limit=10'),
      expect.anything()
    );
  });
});

/**
 * O `x-customer-id` é o cliente escolhido pelo `mjv-admin`; o `api-app` o lê para
 * resolver o tenant efetivo. Ausente (nunca vazio) quando não há cliente.
 */
describe('workspace-api-service — escopo do cliente', () => {
  const okCom = (body: unknown) =>
    vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.resolve(body),
    });

  const workspaceApiItem = {
    id: '123e4567-e89b-12d3-a456-426614174000',
    tenantIds: ['tenant-1'],
    allClients: false,
    name: 'Pesquisa UX',
    createdAt: '2026-04-01T10:00:00.000Z',
    updatedAt: '2026-04-02T14:30:00.000Z',
  };

  it('getWorkspace repassa o header do cliente', async () => {
    globalThis.fetch = okCom(workspaceApiItem);

    await workspaceApiService.getWorkspace('tok', 'w-1', { 'x-customer-id': 'cli-a' });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/app/workspaces/w-1'),
      expect.objectContaining({
        headers: expect.objectContaining({ 'x-customer-id': 'cli-a' }),
      })
    );
  });

  it('getDocuments repassa o header do cliente', async () => {
    globalThis.fetch = okCom({ data: [], total: 0 });

    await workspaceApiService.getDocuments('tok', 'w-1', 1, 100, {
      'x-customer-id': 'cli-a',
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/app/workspaces/w-1/documents?page=1&limit=100'),
      expect.objectContaining({
        headers: expect.objectContaining({ 'x-customer-id': 'cli-a' }),
      })
    );
  });

  it('sem cliente, nenhum x-customer-id é enviado', async () => {
    globalThis.fetch = okCom(workspaceApiItem);

    await workspaceApiService.getWorkspace('tok', 'w-1');

    const headers = (vi.mocked(globalThis.fetch).mock.calls[0][1] as RequestInit)
      .headers as Record<string, string>;
    expect(headers).not.toHaveProperty('x-customer-id');
  });

  /**
   * MTFG-05: as ESCRITAS. Sem o header elas gravam no tenant de ORIGEM do token —
   * um espaço criado pelo `mjv-admin` com o cliente A escolhido nasceria fora do A.
   */
  it('createWorkspace repassa o header do cliente', async () => {
    globalThis.fetch = okCom(workspaceApiItem);

    await workspaceApiService.createWorkspace(
      'tok',
      { name: 'Novo', icon: 'Box', color: '#fff' } as never,
      { 'x-customer-id': 'cli-a' }
    );

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/app/workspaces'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'x-customer-id': 'cli-a' }),
      })
    );
  });

  it('updateWorkspace repassa o header do cliente', async () => {
    globalThis.fetch = okCom(workspaceApiItem);

    await workspaceApiService.updateWorkspace(
      'tok',
      'w-1',
      { name: 'X', icon: 'Box', color: '#fff', context: null },
      { 'x-customer-id': 'cli-a' }
    );

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/app/workspaces/w-1'),
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({ 'x-customer-id': 'cli-a' }),
      })
    );
  });

  it('updateAudience repassa o header do cliente', async () => {
    globalThis.fetch = okCom(workspaceApiItem);

    await workspaceApiService.updateAudience(
      'tok',
      'w-1',
      { tenantIds: ['t-1'], allClients: false },
      { 'x-customer-id': 'cli-a' }
    );

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/app/workspaces/w-1'),
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({ 'x-customer-id': 'cli-a' }),
      })
    );
  });

  it('deleteWorkspace repassa o header do cliente', async () => {
    globalThis.fetch = okCom(undefined);

    await workspaceApiService.deleteWorkspace('tok', 'w-1', { 'x-customer-id': 'cli-a' });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/app/workspaces/w-1'),
      expect.objectContaining({
        method: 'DELETE',
        headers: expect.objectContaining({ 'x-customer-id': 'cli-a' }),
      })
    );
  });

  it('deleteDocument repassa o header do cliente', async () => {
    globalThis.fetch = okCom(undefined);

    await workspaceApiService.deleteDocument('tok', 'w-1', 'd-1', {
      'x-customer-id': 'cli-a',
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/app/workspaces/w-1/documents/d-1'),
      expect.objectContaining({
        method: 'DELETE',
        headers: expect.objectContaining({ 'x-customer-id': 'cli-a' }),
      })
    );
  });

  it('retryIndexing repassa o header do cliente', async () => {
    globalThis.fetch = okCom(undefined);

    await workspaceApiService.retryIndexing('tok', 'w-1', 'd-1', {
      'x-customer-id': 'cli-a',
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/app/workspaces/w-1/documents/d-1/retry'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'x-customer-id': 'cli-a' }),
      })
    );
  });

  it('escrita sem cliente não manda x-customer-id vazio', async () => {
    globalThis.fetch = okCom(workspaceApiItem);

    await workspaceApiService.createWorkspace('tok', {
      name: 'Novo',
      icon: 'Box',
      color: '#fff',
    } as never);

    const headers = (vi.mocked(globalThis.fetch).mock.calls[0][1] as RequestInit)
      .headers as Record<string, string>;
    expect(headers).not.toHaveProperty('x-customer-id');
  });
});

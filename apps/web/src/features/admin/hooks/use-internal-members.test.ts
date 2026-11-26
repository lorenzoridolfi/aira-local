import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useInternalMembers } from './use-internal-members';
import { apiFetch } from '@/lib/api';
import { toast } from 'sonner';

// O hook dispara toast.error em falha; mockamos para inspecionar a chamada.
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

// Mocka o módulo de API: queremos inspecionar a URL (querystring) passada ao apiFetch.
vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

// O hook usa accessToken do useAuth; mockamos um token fixo.
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'fake-token' }),
}));

const apiFetchMock = vi.mocked(apiFetch);

function envelope(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    data: [
      {
        id: 'im1',
        email: 'ana@mjv.com.br',
        name: 'Ana',
        appRole: 'mjv-admin',
        // `status` é obrigatório no InternalMemberDto e o backend o envia em
        // todos os caminhos (prisma-mjv-member.repository.ts). A fixture o
        // omitia, então o mapeamento caía no ramo 'inactive'.
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        lastAccessAt: '2026-05-01T10:00:00.000Z',
      },
      {
        id: 'im2',
        email: 'bia@mjv.com.br',
        name: 'Bia',
        appRole: 'mjv-member',
        status: 'inactive',
        createdAt: '2026-02-01T00:00:00.000Z',
        lastAccessAt: null,
      },
    ],
    total: 27,
    page: 1,
    limit: 10,
    ...overrides,
  };
}

beforeEach(() => {
  apiFetchMock.mockReset();
  apiFetchMock.mockResolvedValue(envelope());
});

describe('useInternalMembers', () => {
  it('monta a querystring com page e limit=10 por padrão (sem search/role)', async () => {
    renderHook(() => useInternalMembers().useData());

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());

    const url = String(apiFetchMock.mock.calls[0][0]);
    expect(url).toContain('/app/admin/members/internals?');
    expect(url).toContain('page=1');
    expect(url).toContain('limit=10');
    expect(url).not.toContain('search=');
    expect(url).not.toContain('role=');
  });

  it('inclui search e role na querystring quando definidos', async () => {
    const { result } = renderHook(() => useInternalMembers().useData());
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());

    act(() => {
      result.current.setSearch('ana');
      result.current.setRole('admin');
    });

    await waitFor(() => {
      const calls = apiFetchMock.mock.calls;
      const url = String(calls[calls.length - 1][0]);
      expect(url).toContain('search=ana');
      expect(url).toContain('role=admin');
    });
  });

  it('reflete page no querystring via setPage', async () => {
    const { result } = renderHook(() => useInternalMembers().useData());
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());

    act(() => {
      result.current.setPage(3);
    });

    await waitFor(() => {
      const calls = apiFetchMock.mock.calls;
      const url = String(calls[calls.length - 1][0]);
      expect(url).toContain('page=3');
    });
  });

  it('mapeia o envelope.data para Member[] com last_access_at vindo de lastAccessAt (inclui null)', async () => {
    const { result } = renderHook(() => useInternalMembers().useData());

    await waitFor(() => expect(result.current.members.length).toBe(2));

    expect(result.current.members[0]).toEqual({
      id: 'im1',
      full_name: 'Ana',
      email: 'ana@mjv.com.br',
      role: 'mjv-admin',
      status: 'active',
      last_access_at: '2026-05-01T10:00:00.000Z',
    });
    expect(result.current.members[1].last_access_at).toBeNull();
  });

  it('expõe total vindo do envelope', async () => {
    const { result } = renderHook(() => useInternalMembers().useData());

    await waitFor(() => expect(result.current.total).toBe(27));
  });

  it('expõe error e dispara toast quando o fetch falha', async () => {
    apiFetchMock.mockRejectedValueOnce(new Error('boom'));

    const { result } = renderHook(() => useInternalMembers().useData());

    await waitFor(() => expect(result.current.error).toBe('boom'));
    expect(toast.error).toHaveBeenCalled();
  });
});

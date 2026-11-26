import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useUpdateInternalMemberRole } from './use-update-internal-member-role';
import { apiFetch } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'fake-token' }),
}));

const apiFetchMock = vi.mocked(apiFetch);

describe('useUpdateInternalMemberRole', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it('loading fica true durante o request e false após resolver', async () => {
    let resolve!: (v: unknown) => void;
    apiFetchMock.mockReturnValueOnce(new Promise((r) => { resolve = r; }) as Promise<unknown>);

    const { result } = renderHook(() => useUpdateInternalMemberRole());

    let mutatePromise!: Promise<void>;
    act(() => {
      mutatePromise = result.current.mutate('m1', 'mjv-admin');
    });

    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolve({});
      await mutatePromise;
    });

    expect(result.current.loading).toBe(false);
  });

  it('sucesso: resolve sem erro e chama apiFetch com os parâmetros corretos', async () => {
    apiFetchMock.mockResolvedValueOnce({});

    const { result } = renderHook(() => useUpdateInternalMemberRole());

    await act(async () => {
      await result.current.mutate('member-42', 'mjv-member', 'Admin User');
    });

    expect(apiFetchMock).toHaveBeenCalledOnce();
    expect(apiFetchMock).toHaveBeenCalledWith(
      '/app/admin/members/internals/member-42/role',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ role: 'mjv-member', actorName: 'Admin User' }),
        token: 'fake-token',
      }),
    );
    expect(result.current.loading).toBe(false);
  });

  it('erro de apiFetch: rejeita e restaura loading para false', async () => {
    apiFetchMock.mockRejectedValueOnce(new Error('Forbidden'));

    const { result } = renderHook(() => useUpdateInternalMemberRole());

    await act(async () => {
      await expect(result.current.mutate('m1', 'mjv-admin')).rejects.toThrow('Forbidden');
    });

    expect(result.current.loading).toBe(false);
  });
});

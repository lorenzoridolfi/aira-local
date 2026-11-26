import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AuthProvider } from '@/providers/AuthProvider';
import { useUserAvatar } from './use-user-avatar';

// Avatar do usuário logado: foto do Google (login SSO) quando o backend manda
// `avatarUrl`; sem ela, o avatar gerado pelo nome (DiceBear).

function fakeJwt(): string {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const body = {
    sub: 'u1',
    email: 'a@b.com',
    name: 'Ada Lovelace',
    realm_access: { roles: ['customer-member'] },
  };
  return `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(body)}.sig`;
}

function bootWith(user: Record<string, unknown>) {
  globalThis.fetch = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    headers: new Headers(),
    json: () => Promise.resolve({ access_token: fakeJwt(), expires_in: 900, user }),
  } as unknown as Response);
}

const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>;

const baseUser = { id: 'u1', email: 'a@b.com', name: 'Ada Lovelace', app_role: 'customer-member' };

beforeEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(document, 'cookie', {
    value: 'aira_csrf=csrf-123',
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useUserAvatar', () => {
  it('usa a foto do Google quando o backend manda avatarUrl', async () => {
    const foto = 'https://lh3.googleusercontent.com/a/foto';
    bootWith({ ...baseUser, avatarUrl: foto });

    const { result } = renderHook(() => useUserAvatar(), { wrapper });

    await waitFor(() => expect(result.current.userImg).toBe(foto));
  });

  it('sem avatarUrl, cai no avatar gerado pelo nome', async () => {
    bootWith({ ...baseUser, avatarUrl: null });

    const { result } = renderHook(() => useUserAvatar(), { wrapper });

    // Âncora do boot: o nome só chega depois do refresh.
    await waitFor(() => expect(result.current.userName).toBe('Ada Lovelace'));
    expect(result.current.userImg).toMatch(/^https:\/\/api\.dicebear\.com\/.*seed=Ada%20Lovelace/);
    expect(result.current.avatarInitials).toBe('AL');
  });
});

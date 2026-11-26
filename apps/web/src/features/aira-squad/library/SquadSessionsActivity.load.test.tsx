import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StrictMode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

/**
 * Carga inicial da aba Sessões — spec `library-loading-requisicao-unica` (LLR-04/05).
 * `GET /squad/v1/session` sai UMA vez por cliente: nem o double-invoke do StrictMode
 * nem a renovação do token repetem a leitura. Trocar de cliente, sim (outro balde).
 */
const h = vi.hoisted(() => ({
  token: 'tok' as string | null,
  tenant: 'tenant-a' as string | null,
  list: vi.fn(),
}));

vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ accessToken: h.token }), useIsMjvAdmin: () => false }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('../lib/squad-engine', () => ({
  listSquadSessions: (...a: unknown[]) => {
    h.list(...(a as []));
    return Promise.resolve([]);
  },
  createSquadSession: vi.fn(),
  deleteSquadSession: vi.fn(),
  renameSquadSession: vi.fn(),
  cancelSquadSession: vi.fn(),
}));
vi.mock('@/providers/TenantProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/providers/TenantProvider')>();
  return {
    ...actual,
    useTenant: () => ({ currentTenantId: h.tenant }),
    useTenantScope: () => ({
      deferred: false,
      customerHeaders: h.tenant ? { 'x-customer-id': h.tenant } : undefined,
      scopeKey: h.tenant ?? '',
    }),
  };
});

import { SquadSessionsActivity } from './SquadSessionsActivity';

const tree = () => (
  <StrictMode>
    <MemoryRouter>
      <SquadSessionsActivity />
    </MemoryRouter>
  </StrictMode>
);

beforeEach(() => {
  h.list.mockClear();
  h.token = 'tok';
  h.tenant = 'tenant-a';
});

describe('SquadSessionsActivity — leitura única da lista', () => {
  it('sob StrictMode a lista é pedida uma vez só', async () => {
    render(tree());
    await waitFor(() => expect(screen.queryByText('Carregando sessões…')).not.toBeInTheDocument());
    expect(h.list).toHaveBeenCalledTimes(1);
  });

  it('token renovado não relê a lista', async () => {
    const { rerender } = render(tree());
    await waitFor(() => expect(h.list).toHaveBeenCalledTimes(1));

    h.token = 'tok-renovado';
    rerender(tree());
    await waitFor(() => expect(screen.queryByText('Carregando sessões…')).not.toBeInTheDocument());
    expect(h.list).toHaveBeenCalledTimes(1);
  });

  it('sem token, espera em loading e lê uma vez quando o token chega', async () => {
    h.token = null;
    const { rerender } = render(tree());
    expect(screen.getByText('Carregando sessões…')).toBeInTheDocument();
    expect(h.list).not.toHaveBeenCalled();

    h.token = 'tok';
    rerender(tree());
    await waitFor(() => expect(h.list).toHaveBeenCalledTimes(1));
    expect(h.list).toHaveBeenCalledWith('tok', 'tenant-a');
  });

  it('trocar de cliente relê a lista, do balde do novo cliente', async () => {
    const { rerender } = render(tree());
    await waitFor(() => expect(h.list).toHaveBeenCalledTimes(1));

    h.tenant = 'tenant-b';
    rerender(tree());
    await waitFor(() => expect(h.list).toHaveBeenCalledTimes(2));
    expect(h.list).toHaveBeenLastCalledWith('tok', 'tenant-b');
  });
});

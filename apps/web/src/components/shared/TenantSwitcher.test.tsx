import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantSwitcher, tenantScopedFallback } from './TenantSwitcher';

// Estado controlável pelos testes. vi.hoisted garante que existam antes dos
// factories de vi.mock (que são içados ao topo do módulo).
const { mockNavigate, mockSetCurrentTenant, locationRef } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockSetCurrentTenant: vi.fn(),
  locationRef: { pathname: '/quali' },
}));

vi.mock('react-router', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: locationRef.pathname }),
}));

vi.mock('@/features/tenants/hooks/use-tenants', () => ({
  useTenants: () => ({
    tenants: [
      { id: 'a', name: 'Cliente A', avatar_url: null },
      { id: 'b', name: 'Cliente B', avatar_url: null },
    ],
  }),
}));

vi.mock('@/providers/TenantProvider', () => ({
  useTenant: () => ({ currentTenantId: 'a', setCurrentTenant: mockSetCurrentTenant }),
}));

vi.mock('@/providers/AuthProvider', () => ({
  useIsMjvAdmin: () => true,
  useIsMjvMember: () => false,
}));

describe('tenantScopedFallback', () => {
  it('retorna null para telas de seção/lista (permanece na página)', () => {
    expect(tenantScopedFallback('/quali')).toBeNull();
    expect(tenantScopedFallback('/quali/research')).toBeNull();
    expect(tenantScopedFallback('/chat')).toBeNull();
    expect(tenantScopedFallback('/personas')).toBeNull();
    expect(tenantScopedFallback('/')).toBeNull();
  });

  it('recua /workspaces/:id para a lista /workspaces, mas mantém /workspaces', () => {
    expect(tenantScopedFallback('/workspaces/abc-123')).toBe('/workspaces');
    expect(tenantScopedFallback('/workspaces')).toBeNull();
  });

  it('recua /settings/tenant/:tenantId para /settings, mas mantém /settings simples', () => {
    expect(tenantScopedFallback('/settings/tenant/xyz')).toBe('/settings');
    expect(tenantScopedFallback('/settings')).toBeNull();
    expect(tenantScopedFallback('/settings/dashboard')).toBeNull();
  });

  it('recua a sala para /canvas e o squad aberto no Studio para a lista dele', () => {
    expect(tenantScopedFallback('/canvas/abc123')).toBe('/canvas');
    expect(tenantScopedFallback('/canvas/abc123/deliverable')).toBe('/canvas');
    expect(tenantScopedFallback('/canvas')).toBeNull();
    expect(tenantScopedFallback('/canvas/library/squads')).toBeNull();
    expect(tenantScopedFallback('/canvas/triage')).toBeNull();
    // Desde 23/09 o Studio recorta pelo cliente: o squad aberto pode não ser dele.
    expect(tenantScopedFallback('/canvas/studio/squads/comite/agents')).toBe('/canvas/studio/squads');
    expect(tenantScopedFallback('/canvas/studio/squads')).toBeNull();
    expect(tenantScopedFallback('/canvas/studio/dossiers')).toBeNull();
  });
});

describe('TenantSwitcher — trocar de cliente', () => {
  beforeEach(() => {
    locationRef.pathname = '/quali';
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  async function selectOtherTenant() {
    const user = userEvent.setup();
    await user.click(screen.getByText('Cliente A'));
    await user.click(await screen.findByText('Cliente B'));
  }

  it('atualiza o tenant e permanece na rota atual numa tela de seção', async () => {
    render(<TenantSwitcher />);
    await selectOtherTenant();

    expect(mockSetCurrentTenant).toHaveBeenCalledWith('b');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('recua para /workspaces ao trocar de cliente em /workspaces/:id', async () => {
    locationRef.pathname = '/workspaces/old-tenant-ws';
    render(<TenantSwitcher />);
    await selectOtherTenant();

    expect(mockSetCurrentTenant).toHaveBeenCalledWith('b');
    expect(mockNavigate).toHaveBeenCalledWith('/workspaces');
  });

  it('recua para /settings ao trocar de cliente em /settings/tenant/:tenantId', async () => {
    locationRef.pathname = '/settings/tenant/old-tenant';
    render(<TenantSwitcher />);
    await selectOtherTenant();

    expect(mockSetCurrentTenant).toHaveBeenCalledWith('b');
    expect(mockNavigate).toHaveBeenCalledWith('/settings');
  });
});

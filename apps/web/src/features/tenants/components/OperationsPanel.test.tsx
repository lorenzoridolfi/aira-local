import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/features/admin/hooks/use-customer-audit', () => ({
  useCustomerAuditEventsPaginated: vi.fn(),
}));

vi.mock('@/features/admin/hooks/use-internal-audit', () => ({
  useInternalAuditPaginated: vi.fn(() => ({
    items: [],
    total: 0,
    loading: false,
    error: null,
    hasMore: false,
    loadMore: vi.fn(),
  })),
}));

vi.mock('@/features/admin/hooks/use-internal-usage', () => ({
  useInternalUsage: vi.fn(() => ({
    useData: () => ({ data: [], loading: false, error: null }),
  })),
}));

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: vi.fn(() => ({ accessToken: 'token' })),
}));

import { useCustomerAuditEventsPaginated } from '@/features/admin/hooks/use-customer-audit';
import { OperationsPanel } from './OperationsPanel';

const mockUseCustomerAudit = vi.mocked(useCustomerAuditEventsPaginated);

function defaultReturn(overrides = {}) {
  return {
    items: [],
    total: 0,
    loading: false,
    error: null,
    hasMore: false,
    loadMore: vi.fn(),
    ...overrides,
  };
}

describe('AuditSection (cliente)', () => {
  beforeEach(() => {
    mockUseCustomerAudit.mockReturnValue(defaultReturn());
  });

  it('chama useCustomerAuditEventsPaginated com o tenantId correto quando accordion abre', async () => {
    const user = userEvent.setup();
    render(
      <OperationsPanel
        tenantId="tenant-abc"
        hideBilling
        hideUsage
      />,
    );

    const trigger = screen.getByRole('button', { name: /auditoria/i });
    await user.click(trigger);

    expect(mockUseCustomerAudit).toHaveBeenCalledWith('tenant-abc', true);
  });

  it('exibe mensagem de vazio quando items=[]', async () => {
    const user = userEvent.setup();
    mockUseCustomerAudit.mockReturnValue(defaultReturn({ items: [] }));

    render(
      <OperationsPanel
        tenantId="tenant-abc"
        hideBilling
        hideUsage
      />,
    );

    const trigger = screen.getByRole('button', { name: /auditoria/i });
    await user.click(trigger);

    expect(
      screen.getByText('Nenhum evento de auditoria registrado.'),
    ).toBeInTheDocument();
  });
});

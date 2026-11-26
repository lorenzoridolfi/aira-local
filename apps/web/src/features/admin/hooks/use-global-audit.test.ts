import { describe, it, expect } from 'vitest';
import { mapAuditEvent } from './use-global-audit';

describe('mapAuditEvent', () => {
  it('mapeia camelCase (API) para snake_case (GlobalAuditEvent)', () => {
    const mapped = mapAuditEvent({
      id: 'gau-2',
      actor: 'Bruno Lima',
      action: 'plan_changed',
      tenantId: 'tenant-bradesco',
      tenantName: 'Bradesco',
      metadata: { from: 'starter', to: 'pro' },
      createdAt: '2026-04-29T09:15:00.000Z',
    });

    expect(mapped).toEqual({
      id: 'gau-2',
      actor: 'Bruno Lima',
      action: 'plan_changed',
      tenant_id: 'tenant-bradesco',
      tenant_name: 'Bradesco',
      metadata: { from: 'starter', to: 'pro' },
      created_at: '2026-04-29T09:15:00.000Z',
    });
  });

  it('preserva campos opcionais ausentes como undefined', () => {
    const mapped = mapAuditEvent({
      id: 'gau-1',
      actor: 'Bruno Lima',
      action: 'impersonate_enter',
      createdAt: '2026-04-29T12:30:00.000Z',
    });

    expect(mapped.tenant_id).toBeUndefined();
    expect(mapped.tenant_name).toBeUndefined();
    expect(mapped.metadata).toBeUndefined();
    expect(mapped.created_at).toBe('2026-04-29T12:30:00.000Z');
  });
});

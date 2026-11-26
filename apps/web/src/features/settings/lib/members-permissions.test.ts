import { describe, expect, it } from 'vitest';
import { permissionsForVariant } from './members-permissions';

describe('permissionsForVariant', () => {
  it('commercial: source=customer, todas actions true, inclusive sobre o último admin', () => {
    expect(permissionsForVariant('commercial')).toEqual({
      source: 'customer',
      actions: {
        canChangeRole: true,
        canDeactivate: true,
        canRemove: true,
        canInvite: true,
        canOverrideLastAdmin: true,
        canManageMjvConsultants: true,
      },
    });
  });

  it('operational: source=mjv-team, canChangeRole=true (regra de singleton aplicada no backend)', () => {
    expect(permissionsForVariant('operational')).toEqual({
      source: 'mjv-team',
      actions: {
        canChangeRole: true,
        canDeactivate: true,
        canRemove: true,
        canInvite: true,
      },
    });
  });

  it('mjv-member: source=customer, todas actions false (read-only)', () => {
    expect(permissionsForVariant('mjv-member')).toEqual({
      source: 'customer',
      actions: {
        canChangeRole: false,
        canDeactivate: false,
        canRemove: false,
        canInvite: false,
      },
    });
  });

  // RN-OAM-009 / D3: desabilitar e reabilitar seguem exclusivos do mjv-admin,
  // e o backend devolve 403 nesses handlers — a UI não pode oferecer a ação.
  it('customer-admin: source=customer, tudo menos canDeactivate', () => {
    expect(permissionsForVariant('customer-admin')).toEqual({
      source: 'customer',
      actions: {
        canChangeRole: true,
        canDeactivate: false,
        canRemove: true,
        canInvite: true,
      },
    });
  });
});

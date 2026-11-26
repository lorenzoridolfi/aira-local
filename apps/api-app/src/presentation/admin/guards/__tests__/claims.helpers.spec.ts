import { describe, expect, it } from 'vitest';

import { primaryAdminRole } from '../claims.helpers';

describe('primaryAdminRole', () => {
  it('mjv-admin vence customer-admin', () => {
    expect(primaryAdminRole(['customer-admin', 'mjv-admin'])).toBe('mjv-admin');
  });

  it('mjv-admin quando presente sozinho', () => {
    expect(primaryAdminRole(['mjv-admin'])).toBe('mjv-admin');
  });

  it('customer-admin quando não há mjv-admin', () => {
    expect(primaryAdminRole(['customer-member', 'customer-admin'])).toBe('customer-admin');
  });

  it("'' quando não há nenhuma role admin", () => {
    expect(primaryAdminRole(['mjv-member', 'customer-member'])).toBe('');
  });

  it("'' para lista vazia", () => {
    expect(primaryAdminRole([])).toBe('');
  });
});

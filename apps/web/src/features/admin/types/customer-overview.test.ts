import { describe, expect, it } from 'vitest';
import { overviewMemberToMember, type OverviewMember } from './customer-overview';

const base: OverviewMember = {
  id: 'assign-1',
  name: 'João MJV',
  email: 'joao@mjv.com.br',
  role: 'mjv-member',
  status: 'active',
  lastAccessAt: null,
  source: 'mjv',
  mjvUserId: 'mjv-1',
};

describe('overviewMemberToMember', () => {
  // O `id` da linha MJV é o da atribuição: sem o `mjv_user_id` o drill-in não
  // tem como chamar `/mjv-members/:mjvUserId/feature-flags`.
  it('linha MJV leva o mjv_user_id e mantém o id da atribuição', () => {
    const m = overviewMemberToMember(base);
    expect(m.id).toBe('assign-1');
    expect(m.mjv_user_id).toBe('mjv-1');
  });

  it('linha do cliente não ganha mjv_user_id', () => {
    const m = overviewMemberToMember({ ...base, id: 'u-1', source: 'customer', mjvUserId: undefined });
    expect(m.mjv_user_id).toBeUndefined();
  });
});

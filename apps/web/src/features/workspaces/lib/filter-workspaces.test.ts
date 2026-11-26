import { describe, it, expect } from 'vitest';
import { filterWorkspacesByContext, describeAudience } from './filter-workspaces';
import type { Workspace } from '../types';

const ws = (
  id: string,
  opts: { tenantIds?: string[]; allClients?: boolean } = {},
): Workspace => ({
  id,
  name: id,
  color: '#000',
  rag_status: 'empty',
  artifact_ids: [],
  created_at: '',
  updated_at: '',
  tenantIds: opts.tenantIds,
  allClients: opts.allClients,
});

// a = interno; b = itau; c = interno; d = itau+vibra; e = todos os clientes
const all = [
  ws('a'),
  ws('b', { tenantIds: ['tenant-itau'] }),
  ws('c'),
  ws('d', { tenantIds: ['tenant-itau', 'tenant-vibra'] }),
  ws('e', { allClients: true }),
];

describe('filterWorkspacesByContext', () => {
  it('não-admin vê todos os espaços', () => {
    const r = filterWorkspacesByContext(all, { isMjvAdmin: false, currentTenantId: null });
    expect(r).toHaveLength(5);
  });

  it('mjv-admin sem cliente vê só os internos', () => {
    const r = filterWorkspacesByContext(all, { isMjvAdmin: true, currentTenantId: null });
    expect(r.map((w) => w.id)).toEqual(['a', 'c']);
  });

  it('mjv-admin com cliente vê os daquele cliente + os de todos os clientes', () => {
    const r = filterWorkspacesByContext(all, { isMjvAdmin: true, currentTenantId: 'tenant-itau' });
    expect(r.map((w) => w.id)).toEqual(['b', 'd', 'e']);
  });

  it('mjv-admin em cliente sem espaços específicos vê só os de todos', () => {
    const r = filterWorkspacesByContext(all, { isMjvAdmin: true, currentTenantId: 'tenant-bb' });
    expect(r.map((w) => w.id)).toEqual(['e']);
  });
});

describe('describeAudience', () => {
  it('interno quando sem clientes e não-todos', () => {
    expect(describeAudience({})).toBe('Interno');
    expect(describeAudience({ tenantIds: [] })).toBe('Interno');
  });
  it('"Geral" quando allClients', () => {
    expect(describeAudience({ allClients: true })).toBe('Geral');
    expect(describeAudience({ allClients: true, tenantIds: ['x'] })).toBe('Geral');
  });
  it('conta clientes específicos', () => {
    expect(describeAudience({ tenantIds: ['a'] })).toBe('1 cliente');
    expect(describeAudience({ tenantIds: ['a', 'b', 'c'] })).toBe('3 clientes');
  });
});

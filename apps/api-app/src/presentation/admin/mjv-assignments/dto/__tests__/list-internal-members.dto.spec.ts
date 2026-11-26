import { describe, it, expect } from 'vitest';
import { ListInternalMembersSchema } from '../list-internal-members.dto';

describe('ListInternalMembersSchema', () => {
  it('aplica defaults (page 1, limit 10, sem search/role) quando a query é vazia', () => {
    const r = ListInternalMembersSchema.parse({});
    expect(r).toEqual({ page: 1, limit: 10 });
    expect(r.search).toBeUndefined();
    expect(r.role).toBeUndefined();
  });

  it('coage strings da query em número', () => {
    const r = ListInternalMembersSchema.parse({ page: '2', limit: '5' });
    expect(r.page).toBe(2);
    expect(r.limit).toBe(5);
  });

  it('rejeita limit > 100', () => {
    expect(ListInternalMembersSchema.safeParse({ limit: 101 }).success).toBe(false);
  });

  it('rejeita page = 0', () => {
    expect(ListInternalMembersSchema.safeParse({ page: 0 }).success).toBe(false);
  });

  it('rejeita role inválida', () => {
    expect(ListInternalMembersSchema.safeParse({ role: 'owner' }).success).toBe(false);
  });

  it('aceita role admin', () => {
    const r = ListInternalMembersSchema.safeParse({ role: 'admin' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.role).toBe('admin');
  });

  it('aceita role member', () => {
    const r = ListInternalMembersSchema.safeParse({ role: 'member' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.role).toBe('member');
  });

  it('faz trim no search', () => {
    const r = ListInternalMembersSchema.parse({ search: '  ana  ' });
    expect(r.search).toBe('ana');
  });
});

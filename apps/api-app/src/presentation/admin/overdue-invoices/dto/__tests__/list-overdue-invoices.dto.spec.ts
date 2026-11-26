import { describe, it, expect } from 'vitest';
import { ListOverdueInvoicesSchema } from '../list-overdue-invoices.dto';

describe('ListOverdueInvoicesSchema', () => {
  it('aplica defaults (page 1, limit 10) quando a query é vazia', () => {
    const r = ListOverdueInvoicesSchema.parse({});
    expect(r).toEqual({ page: 1, limit: 10 });
  });

  it('coage strings da query em número', () => {
    const r = ListOverdueInvoicesSchema.parse({ page: '2', limit: '25' });
    expect(r).toEqual({ page: 2, limit: 25 });
  });

  it('rejeita page < 1', () => {
    expect(ListOverdueInvoicesSchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('rejeita limit > 100', () => {
    expect(ListOverdueInvoicesSchema.safeParse({ limit: '101' }).success).toBe(false);
  });

  it('rejeita valor não-numérico', () => {
    expect(ListOverdueInvoicesSchema.safeParse({ page: 'abc' }).success).toBe(false);
  });
});

import { describe, it, expect } from 'vitest';
import { ListAuditEventsSchema } from '../list-audit-events.dto';

describe('ListAuditEventsSchema', () => {
  it('aplica defaults (page 1, limit 10) quando a query é vazia', () => {
    const r = ListAuditEventsSchema.parse({});
    expect(r).toEqual({ page: 1, limit: 10 });
  });

  it('coage strings da query em número', () => {
    const r = ListAuditEventsSchema.parse({ page: '2', limit: '25' });
    expect(r).toEqual({ page: 2, limit: 25 });
  });

  it('rejeita page < 1', () => {
    expect(ListAuditEventsSchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('rejeita limit > 100', () => {
    expect(ListAuditEventsSchema.safeParse({ limit: '101' }).success).toBe(false);
  });

  it('rejeita valor não-numérico', () => {
    expect(ListAuditEventsSchema.safeParse({ page: 'abc' }).success).toBe(false);
  });
});

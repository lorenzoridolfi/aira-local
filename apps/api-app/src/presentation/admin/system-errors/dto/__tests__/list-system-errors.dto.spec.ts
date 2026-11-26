import { describe, it, expect } from 'vitest';
import { ListSystemErrorsSchema } from '../list-system-errors.dto';

describe('ListSystemErrorsSchema', () => {
  it('aplica defaults (page 1, limit 10) quando a query é vazia', () => {
    const r = ListSystemErrorsSchema.parse({});
    expect(r).toEqual({ page: 1, limit: 10 });
  });

  it('coage strings da query em número', () => {
    const r = ListSystemErrorsSchema.parse({ page: '2', limit: '25' });
    expect(r).toEqual({ page: 2, limit: 25 });
  });

  it('rejeita page < 1', () => {
    expect(ListSystemErrorsSchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('rejeita limit > 100', () => {
    expect(ListSystemErrorsSchema.safeParse({ limit: '101' }).success).toBe(false);
  });

  it('rejeita valor não-numérico', () => {
    expect(ListSystemErrorsSchema.safeParse({ page: 'abc' }).success).toBe(false);
  });
});

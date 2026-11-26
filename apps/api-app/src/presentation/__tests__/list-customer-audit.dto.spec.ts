import { describe, it, expect } from 'vitest';
import { ListCustomerAuditSchema } from '../admin/customers/dto/list-customer-audit.dto';

describe('ListCustomerAuditSchema', () => {
  it('aplica valores default quando nenhum campo é informado', () => {
    const result = ListCustomerAuditSchema.parse({});
    expect(result.page).toBe(1);
    expect(result.limit).toBe(10);
  });

  it('rejeita limit maior que 100', () => {
    expect(() => ListCustomerAuditSchema.parse({ limit: 101 })).toThrow();
  });

  it('rejeita page menor que 1', () => {
    expect(() => ListCustomerAuditSchema.parse({ page: 0 })).toThrow();
  });

  it('aceita valores válidos', () => {
    const result = ListCustomerAuditSchema.parse({ page: 2, limit: 50 });
    expect(result.page).toBe(2);
    expect(result.limit).toBe(50);
  });
});

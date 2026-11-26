import { describe, it, expect } from 'vitest';
import { MockOverdueInvoiceRepository } from '../mock-overdue-invoice.repository';

describe('MockOverdueInvoiceRepository', () => {
  const repo = new MockOverdueInvoiceRepository();

  it('página 1 (limit 10) retorna 10 itens e total 14', async () => {
    const r = await repo.findInvoices({ page: 1, limit: 10 });
    expect(r.data).toHaveLength(10);
    expect(r.total).toBe(14);
  });

  it('página 2 (limit 10) retorna os 4 itens restantes', async () => {
    const r = await repo.findInvoices({ page: 2, limit: 10 });
    expect(r.data).toHaveLength(4);
    expect(r.total).toBe(14);
  });

  it('página fora de faixa retorna vazio mas preserva o total', async () => {
    const r = await repo.findInvoices({ page: 99, limit: 10 });
    expect(r.data).toEqual([]);
    expect(r.total).toBe(14);
  });

  it('ordena por daysOverdue desc (mais vencida primeiro)', async () => {
    const r = await repo.findInvoices({ page: 1, limit: 14 });
    const days = r.data.map((e) => e.daysOverdue);
    const expected = [...days].sort((a, b) => b - a);
    expect(days).toEqual(expected);
    // sanidade: o primeiro é a fatura mais vencida (INV-2026-03-ML, 45 dias)
    expect(r.data[0].id).toBe('INV-2026-03-ML');
  });
});

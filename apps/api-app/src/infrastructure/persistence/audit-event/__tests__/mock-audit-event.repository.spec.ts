import { describe, it, expect } from 'vitest';
import { MockAuditEventRepository } from '../mock-audit-event.repository';

describe('MockAuditEventRepository', () => {
  const repo = new MockAuditEventRepository();

  it('página 1 (limit 10) retorna 10 itens e total 15', async () => {
    const r = await repo.findEvents({ page: 1, limit: 10 });
    expect(r.data).toHaveLength(10);
    expect(r.total).toBe(15);
  });

  it('página 2 (limit 10) retorna os 5 itens restantes', async () => {
    const r = await repo.findEvents({ page: 2, limit: 10 });
    expect(r.data).toHaveLength(5);
    expect(r.total).toBe(15);
  });

  it('página fora de faixa retorna vazio mas preserva o total', async () => {
    const r = await repo.findEvents({ page: 99, limit: 10 });
    expect(r.data).toEqual([]);
    expect(r.total).toBe(15);
  });

  it('ordena por createdAt desc (mais recente primeiro)', async () => {
    const r = await repo.findEvents({ page: 1, limit: 15 });
    const dates = r.data.map((e) => e.createdAt);
    const expected = [...dates].sort((a, b) => b.localeCompare(a));
    expect(dates).toEqual(expected);
    // sanidade: o primeiro é o evento mais recente (gau-3, 12:48 de 29/04)
    expect(r.data[0].id).toBe('gau-3');
  });
});

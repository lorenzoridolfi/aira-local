import { describe, it, expect } from 'vitest';
import { MockSystemErrorRepository } from '../mock-system-error.repository';

describe('MockSystemErrorRepository', () => {
  const repo = new MockSystemErrorRepository();

  it('página 1 (limit 10) retorna 10 itens e total 14', async () => {
    const r = await repo.findErrors({ page: 1, limit: 10 });
    expect(r.data).toHaveLength(10);
    expect(r.total).toBe(14);
  });

  it('página 2 (limit 10) retorna os 4 itens restantes', async () => {
    const r = await repo.findErrors({ page: 2, limit: 10 });
    expect(r.data).toHaveLength(4);
    expect(r.total).toBe(14);
  });

  it('página fora de faixa retorna vazio mas preserva o total', async () => {
    const r = await repo.findErrors({ page: 99, limit: 10 });
    expect(r.data).toEqual([]);
    expect(r.total).toBe(14);
  });

  it('ordena por failedAt desc (mais recente primeiro)', async () => {
    const r = await repo.findErrors({ page: 1, limit: 14 });
    const dates = r.data.map((e) => e.failedAt);
    const expected = [...dates].sort((a, b) => b.localeCompare(a));
    expect(dates).toEqual(expected);
    // sanidade: o primeiro é o erro mais recente (export-personas-2347, 11:50 de 29/04)
    expect(r.data[0].id).toBe('export-personas-2347');
  });
});

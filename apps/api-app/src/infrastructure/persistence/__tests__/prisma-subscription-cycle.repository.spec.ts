import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrismaSubscriptionCycleRepository } from '../prisma-subscription-cycle.repository';
import type { PrismaService } from '../../prisma/prisma.service';

function makeRow(over: Partial<{ totalTokens: number; totalPersonas: number; totalInterviews: number; createdAt: Date }> = {}) {
  return {
    totalTokens: 100,
    totalPersonas: 2,
    totalInterviews: 1,
    createdAt: new Date('2026-04-15T00:00:00Z'),
    ...over,
  };
}

describe('PrismaSubscriptionCycleRepository.findInternalUsageRecentMonths', () => {
  let findMany: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaSubscriptionCycleRepository;

  beforeEach(() => {
    findMany = vi.fn().mockResolvedValue([]);
    prisma = { subscriptionCycle: { findMany } } as unknown as PrismaService;
    repo = new PrismaSubscriptionCycleRepository(prisma);
  });

  it('retorna [] quando não há ciclos', async () => {
    const result = await repo.findInternalUsageRecentMonths(6);
    expect(result).toEqual([]);
  });

  it('define costBrl como 0 (sem equivalente no modelo)', async () => {
    findMany.mockResolvedValue([makeRow()]);
    const [row] = await repo.findInternalUsageRecentMonths(6);
    expect(row!.costBrl).toBe(0);
  });

  it('formata o mês no padrão "mmm/yyyy" em pt-BR', async () => {
    findMany.mockResolvedValue([makeRow({ createdAt: new Date('2026-04-15T00:00:00Z') })]);
    const [row] = await repo.findInternalUsageRecentMonths(6);
    expect(row!.month).toBe('abr/2026');
  });

  it('agrega tokens/personas/interviews de ciclos no mesmo mês', async () => {
    findMany.mockResolvedValue([
      makeRow({ totalTokens: 300, totalPersonas: 3, totalInterviews: 2, createdAt: new Date('2026-04-01T00:00:00Z') }),
      makeRow({ totalTokens: 700, totalPersonas: 5, totalInterviews: 4, createdAt: new Date('2026-04-20T00:00:00Z') }),
    ]);
    const result = await repo.findInternalUsageRecentMonths(6);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ month: 'abr/2026', tokens: 1000, personas: 8, interviews: 6 });
  });

  it('ordena do mês mais recente para o mais antigo', async () => {
    findMany.mockResolvedValue([
      makeRow({ createdAt: new Date('2026-04-01T00:00:00Z') }),
      makeRow({ createdAt: new Date('2026-02-01T00:00:00Z') }),
      makeRow({ createdAt: new Date('2026-03-01T00:00:00Z') }),
    ]);
    const result = await repo.findInternalUsageRecentMonths(6);
    expect(result.map((r) => r.month)).toEqual(['abr/2026', 'mar/2026', 'fev/2026']);
  });

  it('respeita o limit', async () => {
    findMany.mockResolvedValue([
      makeRow({ createdAt: new Date('2026-04-01T00:00:00Z') }),
      makeRow({ createdAt: new Date('2026-03-01T00:00:00Z') }),
      makeRow({ createdAt: new Date('2026-02-01T00:00:00Z') }),
    ]);
    const result = await repo.findInternalUsageRecentMonths(2);
    expect(result).toHaveLength(2);
    expect(result.map((r) => r.month)).toEqual(['abr/2026', 'mar/2026']);
  });
});

import { describe, it, expect, vi } from 'vitest';
import { GetInternalUsageUseCase } from '../get-internal-usage.usecase';
import type { SubscriptionCycleRepository } from '../../../domain/subscription-cycle/subscription-cycle.repository';
import type { InternalUsageMonth } from '../../../domain/internal-usage/internal-usage';

describe('GetInternalUsageUseCase', () => {
  it('pede os 6 meses mais atuais ao repositório', async () => {
    const findInternalUsageRecentMonths = vi.fn().mockResolvedValue([]);
    const repo = { findInternalUsageRecentMonths } as unknown as SubscriptionCycleRepository;

    await new GetInternalUsageUseCase(repo).execute();

    expect(findInternalUsageRecentMonths).toHaveBeenCalledTimes(1);
    expect(findInternalUsageRecentMonths).toHaveBeenCalledWith(6);
  });

  it('embrulha as linhas do repo no envelope { items }', async () => {
    const rows: InternalUsageMonth[] = [
      { month: 'abr/2026', tokens: 1_240_000, costBrl: 0, personas: 23, interviews: 12 },
    ];
    const repo = {
      findInternalUsageRecentMonths: vi.fn().mockResolvedValue(rows),
    } as unknown as SubscriptionCycleRepository;

    const output = await new GetInternalUsageUseCase(repo).execute();

    expect(output.items).toBe(rows);
  });

  it('caso vazio: items []', async () => {
    const repo = {
      findInternalUsageRecentMonths: vi.fn().mockResolvedValue([]),
    } as unknown as SubscriptionCycleRepository;

    const output = await new GetInternalUsageUseCase(repo).execute();

    expect(output.items).toEqual([]);
  });
});

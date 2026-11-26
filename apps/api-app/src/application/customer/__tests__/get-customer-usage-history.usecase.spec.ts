import { describe, expect, it, vi } from 'vitest';
import { GetCustomerUsageHistoryUseCase } from '../get-customer-usage-history.usecase';
import { CustomerNotFoundError } from '../../../domain/customer/customer-account.errors';

function make(customer: unknown) {
  const customerRepo = { findById: vi.fn().mockResolvedValue(customer) };
  const months = [{ month: 'nov/2026', tokens: 10, costBrl: 1.5, personas: 1, interviews: 0 }];
  const usageRepo = { findMonthlyUsage: vi.fn().mockResolvedValue(months) };
  const uc = new GetCustomerUsageHistoryUseCase(customerRepo as never, usageRepo as never);
  return { uc, usageRepo, months };
}

describe('GetCustomerUsageHistoryUseCase', () => {
  it('devolve os 6 meses do cliente', async () => {
    const { uc, usageRepo, months } = make({ id: 'c1' });
    await expect(uc.execute({ customerId: 'c1' })).resolves.toEqual({ items: months });
    expect(usageRepo.findMonthlyUsage).toHaveBeenCalledWith('c1', 6);
  });

  it('cliente inexistente → CustomerNotFoundError, sem consultar o consumo', async () => {
    const { uc, usageRepo } = make(null);
    await expect(uc.execute({ customerId: 'x' })).rejects.toBeInstanceOf(CustomerNotFoundError);
    expect(usageRepo.findMonthlyUsage).not.toHaveBeenCalled();
  });
});

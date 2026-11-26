import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GetTenantToolsUseCase } from '../get-tenant-tools.usecase';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { CustomerNotFoundError } from '../../../domain/customer/customer-account.errors';

describe('GetTenantToolsUseCase', () => {
  let customerRepo: { findById: ReturnType<typeof vi.fn> };
  let useCase: GetTenantToolsUseCase;

  beforeEach(() => {
    customerRepo = { findById: vi.fn() };
    useCase = new GetTenantToolsUseCase(customerRepo as never);
  });

  it('cliente com tools devolve o tools_enabled cru, recursos inclusive', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    const gravado = {
      personas_sinteticas: true,
      workspaces: false,
      ai_squad: false,
      pesquisa_quali: false,
    };
    customer.updateTools(gravado);
    customerRepo.findById.mockResolvedValue(customer);

    expect(await useCase.execute(customer.id)).toEqual(gravado);
    expect(customerRepo.findById).toHaveBeenCalledWith(customer.id);
  });

  it('cliente com tools_enabled NULL devolve null (quem interpreta é o resolvedor)', async () => {
    customerRepo.findById.mockResolvedValue(CustomerAccount.create({ name: 'Acme' }));

    expect(await useCase.execute('cust-1')).toBeNull();
  });

  it('não consulta o plano: o cliente com plano devolve só o tools_enabled', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customer.assignPlan('plan-1');
    customerRepo.findById.mockResolvedValue(customer);

    expect(await useCase.execute(customer.id)).toBeNull();
    expect(customerRepo.findById).toHaveBeenCalledTimes(1);
  });

  it('cliente inexistente lança CustomerNotFoundError', async () => {
    customerRepo.findById.mockResolvedValue(null);

    await expect(useCase.execute('nao-existe')).rejects.toThrow(CustomerNotFoundError);
  });
});

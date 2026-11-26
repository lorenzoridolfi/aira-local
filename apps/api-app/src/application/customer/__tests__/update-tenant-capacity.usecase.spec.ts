import { describe, it, expect, beforeEach, vi } from 'vitest';
import { UpdateTenantCapacityUseCase } from '../update-tenant-capacity.usecase';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../../domain/customer/customer-account.errors';
import type { InternalAudit } from '../../../domain/internal-audit/internal-audit.entity';
import type { TenantCapacityLimits } from '../../../domain/shared/tenant-capacity.types';

const ILIMITADO: TenantCapacityLimits = {
  personas_grupos_max: null,
  personas_por_grupo_max: null,
  pesquisas_quali_max: null,
};

class InMemoryCustomerRepo implements CustomerAccountRepository {
  customers: CustomerAccount[] = [];
  async findAll(): Promise<CustomerAccount[]> {
    return [...this.customers];
  }
  async findById(id: string): Promise<CustomerAccount | null> {
    return this.customers.find((c) => c.id === id) ?? null;
  }
  async existsBySlug(): Promise<boolean> {
    return false;
  }
  async save(customer: CustomerAccount): Promise<void> {
    const idx = this.customers.findIndex((c) => c.id === customer.id);
    if (idx >= 0) this.customers[idx] = customer;
    else this.customers.push(customer);
  }
  async disableWithUsers(): Promise<void> {}
}

describe('UpdateTenantCapacityUseCase', () => {
  let useCase: UpdateTenantCapacityUseCase;
  let customerRepo: InMemoryCustomerRepo;
  let auditRepo: { save: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    customerRepo = new InMemoryCustomerRepo();
    auditRepo = { save: vi.fn().mockResolvedValue(undefined) };
    useCase = new UpdateTenantCapacityUseCase(customerRepo, auditRepo as never);
  });

  it('cliente novo nasce sem tetos (ilimitado)', () => {
    expect(CustomerAccount.create({ name: 'Acme' }).capacityLimits).toBeNull();
  });

  it('grava os tetos do cliente', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);
    const limits = { personas_grupos_max: 5, personas_por_grupo_max: 20, pesquisas_quali_max: 3 };

    const saved = await useCase.execute({ customerId: customer.id, capacityLimits: limits });

    expect(saved.capacityLimits).toEqual(limits);
    expect(customerRepo.customers[0]!.capacityLimits).toEqual(limits);
  });

  it('null volta o teto para ilimitado, substituindo o objeto inteiro', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customer.updateCapacity({ personas_grupos_max: 5, personas_por_grupo_max: 20, pesquisas_quali_max: 3 });
    customerRepo.customers.push(customer);

    const saved = await useCase.execute({ customerId: customer.id, capacityLimits: ILIMITADO });

    expect(saved.capacityLimits).toEqual(ILIMITADO);
  });

  it('não mexe nas tools do cliente', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    const tools = { personas_sinteticas: true, workspaces: false, ai_squad: true, pesquisa_quali: false };
    customer.updateTools(tools);
    customerRepo.customers.push(customer);

    const saved = await useCase.execute({ customerId: customer.id, capacityLimits: ILIMITADO });

    expect(saved.toolsEnabled).toEqual(tools);
  });

  it('lança CustomerNotFoundError para cliente inexistente', async () => {
    await expect(
      useCase.execute({ customerId: 'nao-existe', capacityLimits: ILIMITADO }),
    ).rejects.toThrow(CustomerNotFoundError);
    expect(auditRepo.save).not.toHaveBeenCalled();
  });

  it('registra auditoria com os tetos e o actor', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);

    await useCase.execute({
      customerId: customer.id,
      capacityLimits: { ...ILIMITADO, personas_grupos_max: 5 },
      actorName: 'Admin MJV',
      actorRole: 'mjv-admin',
    });

    expect(auditRepo.save).toHaveBeenCalledTimes(1);
    const event = auditRepo.save.mock.calls[0]![0] as InternalAudit;
    expect(event.event).toBe('Capacidade do cliente atualizada');
    expect(event.actor).toBe('Admin MJV');
    expect(event.actorRole).toBe('mjv-admin');
    expect(event.tenantId).toBe(customer.id);
    expect(event.detail).toBe(
      'Acme — Grupos de persona: 5, Personas por grupo: ilimitado, Pesquisas quali: ilimitado',
    );
  });

  it('falha na auditoria não reverte a gravação', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);
    auditRepo.save.mockRejectedValue(new Error('db fora'));
    const limits = { ...ILIMITADO, pesquisas_quali_max: 2 };

    const saved = await useCase.execute({ customerId: customer.id, capacityLimits: limits });

    expect(saved.capacityLimits).toEqual(limits);
    expect(customerRepo.customers[0]!.capacityLimits).toEqual(limits);
  });
});

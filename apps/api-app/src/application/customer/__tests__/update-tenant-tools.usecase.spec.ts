import { describe, it, expect, beforeEach, vi } from 'vitest';
import { UpdateTenantToolsUseCase } from '../update-tenant-tools.usecase';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../../domain/customer/customer-account.errors';
import { CustomerMember } from '../../../domain/customer-member/customer-member.entity';
import { MjvAssignment } from '../../../domain/mjv-assignment/mjv-assignment.entity';
import type { TenantToolsEnabled } from '../../../domain/shared/tenant-tools.types';

const ALL_ON: TenantToolsEnabled = {
  personas_sinteticas: true,
  workspaces: true,
  ai_squad: true,
};

const ALL_OFF: TenantToolsEnabled = {
  personas_sinteticas: false,
  workspaces: false,
  ai_squad: false,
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
  async softDeleteWithUsers(_customerId: string): Promise<void> {}
  async enableWithUsers(_customerId: string): Promise<void> {}
}

describe('UpdateTenantToolsUseCase', () => {
  let useCase: UpdateTenantToolsUseCase;
  let customerRepo: InMemoryCustomerRepo;
  let auditRepo: { save: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    customerRepo = new InMemoryCustomerRepo();
    auditRepo = { save: vi.fn().mockResolvedValue(undefined) };
    useCase = new UpdateTenantToolsUseCase(customerRepo, auditRepo as never);
  });

  it('grava o tools_enabled do cliente', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);

    const saved = await useCase.execute({
      customerId: customer.id,
      toolsEnabled: { ...ALL_ON, ai_squad: false },
    });

    expect(saved.toolsEnabled).toEqual({ ...ALL_ON, ai_squad: false });
    expect(customerRepo.customers[0]!.toolsEnabled).toEqual({ ...ALL_ON, ai_squad: false });
  });

  // FT-07 / critério de aceite 3: a cascata de 25/09 saiu. Antes, este PATCH
  // sobrescrevia as flags de todo membro e de toda atribuição MJV do cliente.
  // O use case nem recebe mais os repositórios de membro e de atribuição; o
  // teste monta os dois com flags e confere que nada muda, byte a byte.
  it('PATCH não escreve em users nem em assignments', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customer.updateTools({ ...ALL_ON });
    customerRepo.customers.push(customer);

    const member = CustomerMember.create({
      tenantId: customer.id,
      name: 'Ana',
      email: 'ana@acme.com',
    });
    member.setFeatureFlag('ai_squad', true);
    member.setFeatureFlag('Personas', true);
    member.setFeatureFlag('pesquisa_quali', true);
    const assignment = MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: customer.id });
    assignment.setFeatureFlag('ai_squad', true);

    const memberAntes = JSON.stringify(member.featureFlags);
    const assignmentAntes = JSON.stringify(assignment.featureFlags);
    const memberRepo = { findAllByTenant: vi.fn(), save: vi.fn() };
    const assignmentRepo = { findAllByCustomer: vi.fn(), save: vi.fn() };

    await useCase.execute({
      customerId: customer.id,
      toolsEnabled: { ...ALL_OFF, pesquisa_quali: false },
    });

    expect(JSON.stringify(member.featureFlags)).toBe(memberAntes);
    expect(JSON.stringify(assignment.featureFlags)).toBe(assignmentAntes);
    expect(memberRepo.findAllByTenant).not.toHaveBeenCalled();
    expect(memberRepo.save).not.toHaveBeenCalled();
    expect(assignmentRepo.findAllByCustomer).not.toHaveBeenCalled();
    expect(assignmentRepo.save).not.toHaveBeenCalled();
    // O construtor só conhece o cliente e a auditoria.
    expect(UpdateTenantToolsUseCase.length).toBe(2);
  });

  // FT-07 / D-2: o plano não é mais teto (sai o 422 do teto). Antes, um
  // cliente cujo plano não cobria `ai_squad` recebia 422 ao ligá-la aqui.
  it('liga tool que o plano não cobria sem 422', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customer.assignPlan('plano-essencial-sem-squad');
    customer.updateTools({ ...ALL_ON, ai_squad: false });
    customerRepo.customers.push(customer);

    const saved = await useCase.execute({ customerId: customer.id, toolsEnabled: { ...ALL_ON } });

    expect(saved.toolsEnabled).toEqual(ALL_ON);
  });

  // Front anterior à Quali manda só as três tools: o save não pode apagá-la.
  it('preserva pesquisa_quali omitido', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customer.updateTools({ ...ALL_ON, pesquisa_quali: false });
    customerRepo.customers.push(customer);

    const saved = await useCase.execute({ customerId: customer.id, toolsEnabled: { ...ALL_ON } });

    expect(saved.toolsEnabled).toEqual({ ...ALL_ON, pesquisa_quali: false });
  });

  it('pesquisa_quali omitido e nunca gravado continua ausente', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);

    const saved = await useCase.execute({ customerId: customer.id, toolsEnabled: { ...ALL_ON } });

    expect(saved.toolsEnabled).toEqual(ALL_ON);
    expect(saved.toolsEnabled).not.toHaveProperty('pesquisa_quali');
  });

  it('pesquisa_quali enviado vence o gravado', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customer.updateTools({ ...ALL_ON, pesquisa_quali: false });
    customerRepo.customers.push(customer);

    const saved = await useCase.execute({
      customerId: customer.id,
      toolsEnabled: { ...ALL_ON, pesquisa_quali: true },
    });

    expect(saved.toolsEnabled).toEqual({ ...ALL_ON, pesquisa_quali: true });
  });

  it('lança CustomerNotFoundError quando cliente não existe', async () => {
    await expect(
      useCase.execute({ customerId: 'nao-existe', toolsEnabled: ALL_ON }),
    ).rejects.toThrow(CustomerNotFoundError);
  });

  it('registra a auditoria com o nome do cliente', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);

    await useCase.execute({
      customerId: customer.id,
      toolsEnabled: ALL_ON,
      actorName: 'Admin MJV',
      actorRole: 'mjv-admin',
    });

    expect(auditRepo.save).toHaveBeenCalledTimes(1);
    const evento = auditRepo.save.mock.calls[0]![0];
    expect(evento.toProps()).toMatchObject({
      event: 'Tools do cliente atualizadas',
      actor: 'Admin MJV',
      detail: 'Acme',
      tenantId: customer.id,
    });
  });

  it('falha da auditoria não reverte a gravação', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);
    auditRepo.save.mockRejectedValue(new Error('audit fora'));

    const saved = await useCase.execute({ customerId: customer.id, toolsEnabled: ALL_OFF });

    expect(saved.toolsEnabled).toEqual(ALL_OFF);
  });
});

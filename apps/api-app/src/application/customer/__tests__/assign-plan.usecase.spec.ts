import { AssignPlanUseCase } from '../assign-plan.usecase';
import { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import { PlanRepository } from '../../../domain/plan/plan.repository';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { Plan } from '../../../domain/plan/plan.entity';
import { CustomerNotFoundError } from '../../../domain/customer/customer-account.errors';
import { PlanNotFoundError } from '../../../domain/plan/plan.errors';

class InMemoryCustomerRepository implements CustomerAccountRepository {
  customers: CustomerAccount[] = [];

  async findAll(): Promise<CustomerAccount[]> {
    return [...this.customers];
  }

  async findById(id: string): Promise<CustomerAccount | null> {
    return this.customers.find((c) => c.id === id) ?? null;
  }

  async existsBySlug(_slug: string): Promise<boolean> {
    return false;
  }

  async save(customer: CustomerAccount): Promise<void> {
    const idx = this.customers.findIndex((c) => c.id === customer.id);
    if (idx >= 0) {
      this.customers[idx] = customer;
    } else {
      this.customers.push(customer);
    }
  }

  async disableWithUsers(_customerId: string): Promise<void> {}
  async softDeleteWithUsers(_customerId: string): Promise<void> {}
  async enableWithUsers(_customerId: string): Promise<void> {}
}

class InMemoryPlanRepository implements PlanRepository {
  plans: Plan[] = [];

  async findAll(): Promise<Plan[]> {
    return [...this.plans];
  }

  async findById(id: string): Promise<Plan | null> {
    return this.plans.find((p) => p.id === id) ?? null;
  }

  async save(plan: Plan): Promise<void> {
    this.plans.push(plan);
  }
}

describe('AssignPlanUseCase', () => {
  let useCase: AssignPlanUseCase;
  let customerRepo: InMemoryCustomerRepository;
  let planRepo: InMemoryPlanRepository;

  beforeEach(() => {
    customerRepo = new InMemoryCustomerRepository();
    planRepo = new InMemoryPlanRepository();
    useCase = new AssignPlanUseCase(customerRepo, planRepo);
  });

  it('deve atribuir plano ao cliente e status vira active', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);

    const plan = Plan.create({ name: 'Starter', seats: 5, tokens: 1000, storageGb: 10 });
    planRepo.plans.push(plan);

    const result = await useCase.execute({ customerId: customer.id, planId: plan.id });

    expect(result.status).toBe('active');
    expect(result.planId).toBe(plan.id);
  });

  // FT-08 / critério de aceite 8: até 30/09/2026 a troca capava o
  // `tools_enabled` do cliente e as flags dos membros pelo plano novo. O plano
  // não carrega mais ferramenta, e a troca só grava o `planId`.
  it('trocar o plano não altera tools_enabled nem as flags dos membros', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    const toolsAntes = {
      personas_sinteticas: true,
      workspaces: false,
      ai_squad: true,
      pesquisa_quali: false,
    };
    customer.updateTools({ ...toolsAntes });
    customerRepo.customers.push(customer);
    const plan = Plan.create({ name: 'Essencial', seats: 5, tokens: 1000, storageGb: 10 });
    planRepo.plans.push(plan);
    // As flags dos membros moram em outro repositório, que o use case nem
    // recebe mais: o construtor só conhece cliente e plano.
    expect(AssignPlanUseCase.length).toBe(2);

    const result = await useCase.execute({ customerId: customer.id, planId: plan.id });

    expect(result.planId).toBe(plan.id);
    expect(result.toolsEnabled).toEqual(toolsAntes);
    expect(customerRepo.customers[0]?.toolsEnabled).toEqual(toolsAntes);
  });

  it('cliente com tools_enabled NULL continua NULL depois da troca', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);
    const plan = Plan.create({ name: 'Starter', seats: 5, tokens: 1000, storageGb: 10 });
    planRepo.plans.push(plan);

    const result = await useCase.execute({ customerId: customer.id, planId: plan.id });

    expect(result.toolsEnabled ?? null).toBeNull();
  });

  it('a resposta não traz mais as tools do plano', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);
    const plan = Plan.create({ name: 'Starter', seats: 5, tokens: 1000, storageGb: 10 });
    planRepo.plans.push(plan);

    const result = await useCase.execute({ customerId: customer.id, planId: plan.id });

    expect(result).not.toHaveProperty('planFeatureFlags');
  });

  it('deve lançar CustomerNotFoundError quando cliente não existe', async () => {
    const plan = Plan.create({ name: 'Starter', seats: 5, tokens: 1000, storageGb: 10 });
    planRepo.plans.push(plan);

    await expect(
      useCase.execute({ customerId: 'nao-existe', planId: plan.id }),
    ).rejects.toThrow(CustomerNotFoundError);
  });

  it('deve lançar PlanNotFoundError quando plano não existe', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);

    await expect(
      useCase.execute({ customerId: customer.id, planId: 'nao-existe' }),
    ).rejects.toThrow(PlanNotFoundError);
  });
});

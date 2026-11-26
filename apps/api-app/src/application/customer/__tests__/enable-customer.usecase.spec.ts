import { EnableCustomerUseCase } from '../enable-customer.usecase';
import { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import { CustomerAccount, type CustomerStatus } from '../../../domain/customer/customer-account.entity';
import { CustomerNotFoundError } from '../../../domain/customer/customer-account.errors';

class InMemoryCustomerRepository implements CustomerAccountRepository {
  customers: CustomerAccount[] = [];
  enableWithUsersCalledWith: CustomerStatus | null = null;

  async findAll(): Promise<CustomerAccount[]> {
    return [...this.customers];
  }

  async findById(id: string): Promise<CustomerAccount | null> {
    return this.customers.find((c) => c.id === id) ?? null;
  }

  async existsBySlug(_slug: string): Promise<boolean> {
    return false;
  }

  async save(_customer: CustomerAccount): Promise<void> {}

  async disableWithUsers(_customerId: string): Promise<void> {}
  async softDeleteWithUsers(_customerId: string): Promise<void> {}
  async enableWithUsers(_customerId: string, status: CustomerStatus): Promise<void> {
    this.enableWithUsersCalledWith = status;
  }
}

describe('EnableCustomerUseCase', () => {
  let useCase: EnableCustomerUseCase;
  let repo: InMemoryCustomerRepository;

  beforeEach(() => {
    repo = new InMemoryCustomerRepository();
    useCase = new EnableCustomerUseCase(repo);
  });

  it('reativa o cliente pausado com plano como active e limpa disabledAt', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customer.assignPlan('plano-1');
    customer.disable();
    repo.customers.push(customer);

    const result = await useCase.execute({ customerId: customer.id });

    expect(result.status).toBe('active');
    expect(result.disabledAt).toBeNull();
    expect(repo.enableWithUsersCalledWith).toBe('active');
  });

  it('o pausado sem plano volta a trial', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customer.disable();
    repo.customers.push(customer);

    const result = await useCase.execute({ customerId: customer.id });

    expect(result.status).toBe('trial');
    expect(repo.enableWithUsersCalledWith).toBe('trial');
  });

  it('é idempotente com o cliente que não está pausado', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    repo.customers.push(customer);

    const result = await useCase.execute({ customerId: customer.id });

    expect(result.status).toBe('trial');
    expect(repo.enableWithUsersCalledWith).toBeNull();
  });

  it('lança CustomerNotFoundError quando o cliente não existe', async () => {
    await expect(useCase.execute({ customerId: 'nao-existe' })).rejects.toThrow(CustomerNotFoundError);
  });
});

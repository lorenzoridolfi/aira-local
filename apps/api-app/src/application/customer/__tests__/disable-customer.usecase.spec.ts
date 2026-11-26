import { DisableCustomerUseCase } from '../disable-customer.usecase';
import { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { CustomerNotFoundError } from '../../../domain/customer/customer-account.errors';

class InMemoryCustomerRepository implements CustomerAccountRepository {
  customers: CustomerAccount[] = [];
  disableWithUsersCalled = false;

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

  async disableWithUsers(_customerId: string): Promise<void> {
    this.disableWithUsersCalled = true;
  }
  async softDeleteWithUsers(_customerId: string): Promise<void> {}
  async enableWithUsers(_customerId: string): Promise<void> {}
}

describe('DisableCustomerUseCase', () => {
  let useCase: DisableCustomerUseCase;
  let repo: InMemoryCustomerRepository;

  beforeEach(() => {
    repo = new InMemoryCustomerRepository();
    useCase = new DisableCustomerUseCase(repo);
  });

  it('deve desabilitar cliente e setar disabledAt', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    repo.customers.push(customer);

    const result = await useCase.execute({ customerId: customer.id });

    expect(result.status).toBe('disabled');
    expect(result.disabledAt).toBeInstanceOf(Date);
    expect(repo.disableWithUsersCalled).toBe(true);
  });

  it('deve ser idempotente quando cliente já está desabilitado', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customer.disable();
    repo.customers.push(customer);
    repo.disableWithUsersCalled = false;

    const result = await useCase.execute({ customerId: customer.id });

    expect(result.status).toBe('disabled');
    expect(repo.disableWithUsersCalled).toBe(false);
  });

  it('deve lançar CustomerNotFoundError quando cliente não existe', async () => {
    await expect(
      useCase.execute({ customerId: 'nao-existe' }),
    ).rejects.toThrow(CustomerNotFoundError);
  });
});

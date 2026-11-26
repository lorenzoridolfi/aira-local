import { DeleteCustomerUseCase } from '../delete-customer.usecase';
import { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { CannotDeleteOwnCustomerError, CustomerNotFoundError } from '../../../domain/customer/customer-account.errors';

class InMemoryCustomerRepository implements CustomerAccountRepository {
  customers: CustomerAccount[] = [];
  excluidos: string[] = [];

  async findAll(): Promise<CustomerAccount[]> {
    return this.customers.filter((c) => !this.excluidos.includes(c.id));
  }

  async findById(id: string): Promise<CustomerAccount | null> {
    if (this.excluidos.includes(id)) return null;
    return this.customers.find((c) => c.id === id) ?? null;
  }

  async existsBySlug(_slug: string): Promise<boolean> {
    return false;
  }

  async save(_customer: CustomerAccount): Promise<void> {}

  async disableWithUsers(_customerId: string): Promise<void> {}
  async enableWithUsers(_customerId: string): Promise<void> {}
  async softDeleteWithUsers(customerId: string): Promise<void> {
    this.excluidos.push(customerId);
  }
}

describe('DeleteCustomerUseCase', () => {
  let useCase: DeleteCustomerUseCase;
  let repo: InMemoryCustomerRepository;

  beforeEach(() => {
    repo = new InMemoryCustomerRepository();
    useCase = new DeleteCustomerUseCase(repo);
  });

  it('exclui o cliente, que some da lista', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    repo.customers.push(customer);

    await useCase.execute({ customerId: customer.id, actorTenantId: 'outro' });

    expect(repo.excluidos).toEqual([customer.id]);
    expect(await repo.findAll()).toEqual([]);
  });

  it('recusa excluir o cliente de quem pede', async () => {
    const customer = CustomerAccount.create({ name: 'MJV' });
    repo.customers.push(customer);

    await expect(
      useCase.execute({ customerId: customer.id, actorTenantId: customer.id }),
    ).rejects.toThrow(CannotDeleteOwnCustomerError);
    expect(repo.excluidos).toEqual([]);
  });

  it('o cliente já excluído, ou que nunca existiu, dá CustomerNotFoundError', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    repo.customers.push(customer);
    await useCase.execute({ customerId: customer.id });

    await expect(useCase.execute({ customerId: customer.id })).rejects.toThrow(CustomerNotFoundError);
    await expect(useCase.execute({ customerId: 'nao-existe' })).rejects.toThrow(CustomerNotFoundError);
  });
});

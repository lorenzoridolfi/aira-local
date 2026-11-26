import { CreateCustomerUseCase } from '../create-customer.usecase';
import { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import { InternalAuditRepository } from '../../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../../domain/internal-audit/internal-audit.entity';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { CustomerNameRequiredError } from '../../../domain/customer/customer-account.errors';

class InMemoryCustomerRepository implements CustomerAccountRepository {
  customers: CustomerAccount[] = [];
  private slugsToReturn: boolean[] = [];

  setExistsBySlugResults(...results: boolean[]) {
    this.slugsToReturn = [...results];
  }

  async findAll(): Promise<CustomerAccount[]> {
    return [...this.customers];
  }

  async findById(id: string): Promise<CustomerAccount | null> {
    return this.customers.find((c) => c.id === id) ?? null;
  }

  async existsBySlug(_slug: string): Promise<boolean> {
    if (this.slugsToReturn.length > 0) {
      return this.slugsToReturn.shift()!;
    }
    return false;
  }

  async save(customer: CustomerAccount): Promise<void> {
    this.customers.push(customer);
  }

  async disableWithUsers(_customerId: string): Promise<void> {}
  async softDeleteWithUsers(_customerId: string): Promise<void> {}
  async enableWithUsers(_customerId: string): Promise<void> {}
}

class StubAuditRepository implements InternalAuditRepository {
  async save(_event: InternalAudit): Promise<void> {}
  async findPaginated(page: number, limit: number) { return { items: [], total: 0, page, limit }; }
  async findByActors(_actors: string[], page: number, limit: number) { return { items: [], total: 0, page, limit }; }
  async findByTenantId(_tenantId: string, page: number, limit: number) { return { items: [], total: 0, page, limit }; }
}

describe('CreateCustomerUseCase', () => {
  let useCase: CreateCustomerUseCase;
  let repo: InMemoryCustomerRepository;

  beforeEach(() => {
    repo = new InMemoryCustomerRepository();
    useCase = new CreateCustomerUseCase(repo, new StubAuditRepository());
  });

  it('deve criar cliente com nome válido e retornar id e slug', async () => {
    const result = await useCase.execute({ name: 'Acme Corp' });

    expect(result.id).toBeDefined();
    expect(result.slug).toBeDefined();
    expect(repo.customers).toHaveLength(1);
  });

  it('deve gerar slug a partir do nome', async () => {
    const result = await useCase.execute({ name: 'Acme Corp' });

    expect(result.slug).toBe('acme-corp');
  });

  it('deve adicionar sufixo no slug quando já existe duplicata', async () => {
    repo.setExistsBySlugResults(true, false);

    const result = await useCase.execute({ name: 'Acme Corp' });

    expect(result.slug).toBe('acme-corp-2');
  });

  it('deve lançar CustomerNameRequiredError quando nome é vazio', async () => {
    await expect(useCase.execute({ name: '' })).rejects.toThrow(CustomerNameRequiredError);
  });
});

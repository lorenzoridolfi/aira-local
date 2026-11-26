import { ListCustomersUseCase } from '../list-customers.usecase';
import { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import type { MjvAssignmentRepository } from '../../../domain/mjv-assignment/mjv-assignment.repository';
import { MjvAssignment } from '../../../domain/mjv-assignment/mjv-assignment.entity';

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
    this.customers.push(customer);
  }

  async disableWithUsers(_customerId: string): Promise<void> {}
  async softDeleteWithUsers(_customerId: string): Promise<void> {}
  async enableWithUsers(_customerId: string): Promise<void> {}
}

function makeAssignmentRepo(assignments: MjvAssignment[] = []): MjvAssignmentRepository {
  return {
    findAllByCustomer: vi.fn(),
    findAllByMjvUser: vi.fn(async (mjvUserId: string) =>
      assignments.filter((a) => a.mjvUserId === mjvUserId),
    ),
    findByUserAndCustomer: vi.fn(),
    save: vi.fn(),
    deleteByUserAndCustomer: vi.fn(),
    existsAssignment: vi.fn(),
  };
}

const ADMIN = { roles: ['mjv-admin'] };

describe('ListCustomersUseCase', () => {
  let useCase: ListCustomersUseCase;
  let repo: InMemoryCustomerRepository;

  beforeEach(() => {
    repo = new InMemoryCustomerRepository();
    useCase = new ListCustomersUseCase(repo, makeAssignmentRepo());
  });

  it('deve retornar lista vazia quando não há clientes', async () => {
    const result = await useCase.execute(ADMIN);

    expect(result).toEqual([]);
  });

  it('deve retornar props de todos os clientes', async () => {
    repo.customers.push(CustomerAccount.create({ name: 'Alpha' }));
    repo.customers.push(CustomerAccount.create({ name: 'Beta' }));

    const result = await useCase.execute(ADMIN);

    expect(result).toHaveLength(2);
    expect(result[0]?.name).toBe('Alpha');
    expect(result[1]?.name).toBe('Beta');
    expect(result[0]).toHaveProperty('id');
    expect(result[0]).toHaveProperty('slug');
    expect(result[0]).toHaveProperty('status');
  });

  // FT-05 (spec `ferramentas-so-no-tenant`): o plano não carrega mais
  // ferramenta. A lista devolve as tools do cliente (`toolsEnabled`) e não
  // traz mais `planFeatureFlags`.
  describe('tools do cliente', () => {
    it('não traz planFeatureFlags, mesmo com plano', async () => {
      const cliente = CustomerAccount.create({ name: 'Alpha' });
      cliente.assignPlan('plan-1');
      repo.customers.push(cliente);

      const [alpha] = await useCase.execute(ADMIN);

      expect(alpha).not.toHaveProperty('planFeatureFlags');
      expect(alpha?.planId).toBe('plan-1');
    });

    it('traz o toolsEnabled gravado do cliente', async () => {
      const cliente = CustomerAccount.create({ name: 'Alpha' });
      cliente.updateTools({ personas_sinteticas: true, workspaces: false, ai_squad: true });
      repo.customers.push(cliente);

      const [alpha] = await useCase.execute(ADMIN);

      expect(alpha?.toolsEnabled).toEqual({
        personas_sinteticas: true,
        workspaces: false,
        ai_squad: true,
      });
    });
  });

  // VMM-01 / spec `sidebar-clientes-do-membro-mjv`.
  describe('recorte por perfil', () => {
    const MEMBER = 'mjv-user-1';

    beforeEach(() => {
      repo.customers.push(
        CustomerAccount.create({ name: 'Alpha' }),
        CustomerAccount.create({ name: 'Beta' }),
        CustomerAccount.create({ name: 'Gama' }),
      );
    });

    function atribui(mjvUserId: string, ...nomes: string[]): MjvAssignment[] {
      return nomes.map((n) =>
        MjvAssignment.create({ mjvUserId, customerId: repo.customers.find((c) => c.name === n)!.id }),
      );
    }

    it('mjv-admin vê todos, sem consultar atribuições', async () => {
      const assignments = makeAssignmentRepo();
      useCase = new ListCustomersUseCase(repo, assignments);

      const result = await useCase.execute({ roles: ['mjv-admin'], userId: 'qualquer' });

      expect(result.map((c) => c.name)).toEqual(['Alpha', 'Beta', 'Gama']);
      expect(assignments.findAllByMjvUser).not.toHaveBeenCalled();
    });

    it('mjv-admin + mjv-member no token → vale o admin', async () => {
      useCase = new ListCustomersUseCase(repo, makeAssignmentRepo(atribui(MEMBER, 'Beta')));

      const result = await useCase.execute({ roles: ['mjv-member', 'mjv-admin'], userId: MEMBER });

      expect(result).toHaveLength(3);
    });

    it('mjv-member vê só os clientes atribuídos a ele', async () => {
      useCase = new ListCustomersUseCase(
        repo,
        makeAssignmentRepo([...atribui(MEMBER, 'Alpha', 'Gama'), ...atribui('outro', 'Beta')]),
      );

      const result = await useCase.execute({ roles: ['mjv-member'], userId: MEMBER });

      expect(result.map((c) => c.name)).toEqual(['Alpha', 'Gama']);
    });

    it('mjv-member sem atribuição → []', async () => {
      useCase = new ListCustomersUseCase(repo, makeAssignmentRepo(atribui('outro', 'Beta')));

      await expect(useCase.execute({ roles: ['mjv-member'], userId: MEMBER })).resolves.toEqual([]);
    });

    it.each([undefined, '', '   '])('mjv-member sem x-user-sub (%j) → [] (fail-closed)', async (userId) => {
      const assignments = makeAssignmentRepo(atribui(MEMBER, 'Alpha'));
      useCase = new ListCustomersUseCase(repo, assignments);

      await expect(useCase.execute({ roles: ['mjv-member'], userId })).resolves.toEqual([]);
      expect(assignments.findAllByMjvUser).not.toHaveBeenCalled();
    });

    it('sem roles → [] (nunca a lista global)', async () => {
      useCase = new ListCustomersUseCase(repo, makeAssignmentRepo());

      await expect(useCase.execute()).resolves.toEqual([]);
    });
  });
});

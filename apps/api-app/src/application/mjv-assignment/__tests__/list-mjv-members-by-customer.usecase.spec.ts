import { ListMjvMembersByCustomerUseCase } from '../list-mjv-members-by-customer.usecase';
import type { MjvAssignmentRepository, MjvAssignmentWithMember } from '../../../domain/mjv-assignment/mjv-assignment.repository';
import type { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import type { MjvAssignment } from '../../../domain/mjv-assignment/mjv-assignment.entity';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { CustomerForAssignmentNotFoundError } from '../../../domain/mjv-assignment/mjv-assignment.errors';

class InMemoryAssignmentRepository implements MjvAssignmentRepository {
  async findAllByMjvUser() {
    return [];
  }

  assignments: MjvAssignmentWithMember[] = [];

  async findAllByCustomer(customerId: string): Promise<MjvAssignmentWithMember[]> {
    return this.assignments.filter((a) => a.customerId === customerId);
  }

  async save(_assignment: MjvAssignment): Promise<void> {}

  async deleteByUserAndCustomer(): Promise<boolean> {
    return false;
  }

  async existsAssignment(_mjvUserId: string, _customerId: string): Promise<boolean> {
    return false;
  }
}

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

describe('ListMjvMembersByCustomerUseCase', () => {
  let useCase: ListMjvMembersByCustomerUseCase;
  let assignmentRepo: InMemoryAssignmentRepository;
  let customerRepo: InMemoryCustomerRepository;

  beforeEach(() => {
    assignmentRepo = new InMemoryAssignmentRepository();
    customerRepo = new InMemoryCustomerRepository();
    useCase = new ListMjvMembersByCustomerUseCase(assignmentRepo, customerRepo);
  });

  it('retorna lista vazia quando sem assignments', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);

    const result = await useCase.execute({ customerId: customer.id });

    expect(result).toEqual([]);
  });

  it('retorna assignments quando existem', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);

    const mjvUser = { id: 'mjv-1', email: 'a@mjv.com', name: 'Ana', appRole: 'admin', createdAt: new Date(), lastAccessAt: null };
    assignmentRepo.assignments.push({
      id: 'asgn-1',
      mjvUserId: 'mjv-1',
      customerId: customer.id,
      assignedAt: new Date(),
      mjvUser,
    });

    const result = await useCase.execute({ customerId: customer.id });

    expect(result).toHaveLength(1);
    expect(result[0].mjvUserId).toBe('mjv-1');
    expect(result[0].customerId).toBe(customer.id);
    expect(result[0].mjvUser).toMatchObject({ id: 'mjv-1', name: 'Ana' });
  });

  it('customer inexistente lança CustomerForAssignmentNotFoundError', async () => {
    await expect(useCase.execute({ customerId: 'non-existent' })).rejects.toThrow(
      CustomerForAssignmentNotFoundError,
    );
  });
});

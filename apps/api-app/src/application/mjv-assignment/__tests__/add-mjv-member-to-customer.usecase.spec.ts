import { AddMjvMemberToCustomerUseCase } from '../add-mjv-member-to-customer.usecase';
import type { MjvAssignmentRepository, MjvAssignmentWithMember } from '../../../domain/mjv-assignment/mjv-assignment.repository';
import type { MjvMemberRepository } from '../../../domain/mjv-assignment/mjv-member.repository';
import type { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import type { MjvAssignment } from '../../../domain/mjv-assignment/mjv-assignment.entity';
import type { MjvMemberProps } from '../../../domain/mjv-assignment/mjv-member.types';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { CustomerForAssignmentNotFoundError, MjvMemberNotFoundError } from '../../../domain/mjv-assignment/mjv-assignment.errors';

class InMemoryAssignmentRepository implements MjvAssignmentRepository {
  async findAllByMjvUser() {
    return [];
  }

  assignments: MjvAssignmentWithMember[] = [];
  saved: MjvAssignment[] = [];

  async findAllByCustomer(customerId: string): Promise<MjvAssignmentWithMember[]> {
    return this.assignments.filter((a) => a.customerId === customerId);
  }

  async save(assignment: MjvAssignment): Promise<void> {
    this.saved.push(assignment);
    this.assignments.push({
      ...assignment.toProps(),
      mjvUser: { id: assignment.mjvUserId, email: '', name: '', appRole: '', status: 'active', createdAt: new Date(), lastAccessAt: null },
    });
  }

  async deleteByUserAndCustomer(): Promise<boolean> {
    return false;
  }

  async existsAssignment(mjvUserId: string, customerId: string): Promise<boolean> {
    return this.assignments.some((a) => a.mjvUserId === mjvUserId && a.customerId === customerId);
  }
}

class InMemoryMemberRepository implements MjvMemberRepository {
  members: MjvMemberProps[] = [];

  async findAll(): Promise<{ data: MjvMemberProps[]; total: number }> {
    return { data: [...this.members], total: this.members.length };
  }

  async findById(id: string): Promise<MjvMemberProps | null> {
    return this.members.find((m) => m.id === id) ?? null;
  }

  async findKeycloakId(_id: string): Promise<string | null> {
    return null;
  }

  async updateRole(_id: string, _role: string): Promise<MjvMemberProps> {
    return this.members[0]!;
  }

  async countByRole(_role: string): Promise<number> {
    return 0;
  }

  async disable(_id: string): Promise<MjvMemberProps> {
    return this.members[0]!;
  }

  async enable(_id: string): Promise<MjvMemberProps> {
    return this.members[0]!;
  }

  async findByEmail(email: string): Promise<MjvMemberProps | null> {
    return this.members.find((m) => m.email === email) ?? null;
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

describe('AddMjvMemberToCustomerUseCase', () => {
  let useCase: AddMjvMemberToCustomerUseCase;
  let assignmentRepo: InMemoryAssignmentRepository;
  let memberRepo: InMemoryMemberRepository;
  let customerRepo: InMemoryCustomerRepository;

  beforeEach(() => {
    assignmentRepo = new InMemoryAssignmentRepository();
    memberRepo = new InMemoryMemberRepository();
    customerRepo = new InMemoryCustomerRepository();
    useCase = new AddMjvMemberToCustomerUseCase(assignmentRepo, memberRepo, customerRepo);
  });

  it('cria assignment e retorna props', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);
    memberRepo.members.push({ id: 'mjv-1', email: 'a@mjv.com', name: 'Ana', appRole: 'admin', status: 'active', createdAt: new Date(), lastAccessAt: null });

    const result = await useCase.execute({ customerId: customer.id, mjvUserId: 'mjv-1' });

    expect(result.customerId).toBe(customer.id);
    expect(result.mjvUserId).toBe('mjv-1');
    expect(result).toHaveProperty('id');
    expect(result).toHaveProperty('assignedAt');
    expect(assignmentRepo.saved).toHaveLength(1);
  });

  it('segundo POST com mesmo par é idempotente — não cria duplicata', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);
    memberRepo.members.push({ id: 'mjv-1', email: 'a@mjv.com', name: 'Ana', appRole: 'admin', status: 'active', createdAt: new Date(), lastAccessAt: null });

    const first = await useCase.execute({ customerId: customer.id, mjvUserId: 'mjv-1' });
    const second = await useCase.execute({ customerId: customer.id, mjvUserId: 'mjv-1' });

    expect(second.id).toBe(first.id);
    expect(assignmentRepo.saved).toHaveLength(1);
  });

  it('customer inexistente lança CustomerForAssignmentNotFoundError', async () => {
    memberRepo.members.push({ id: 'mjv-1', email: 'a@mjv.com', name: 'Ana', appRole: 'admin', status: 'active', createdAt: new Date(), lastAccessAt: null });

    await expect(
      useCase.execute({ customerId: 'non-existent', mjvUserId: 'mjv-1' }),
    ).rejects.toThrow(CustomerForAssignmentNotFoundError);
  });

  it('MjvUser inexistente lança MjvMemberNotFoundError', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);

    await expect(
      useCase.execute({ customerId: customer.id, mjvUserId: 'non-existent' }),
    ).rejects.toThrow(MjvMemberNotFoundError);
  });
});

import { ListCustomerMembersUseCase } from '../list-customer-members.usecase';
import { CustomerMemberRepository } from '../../../domain/customer-member/customer-member.repository';
import { CustomerMember } from '../../../domain/customer-member/customer-member.entity';

class InMemoryMemberRepository implements CustomerMemberRepository {
  members: CustomerMember[] = [];

  async findAllByTenant(tenantId: string): Promise<CustomerMember[]> {
    return this.members.filter((m) => m.tenantId === tenantId);
  }

  async findById(id: string, tenantId: string): Promise<CustomerMember | null> {
    return this.members.find((m) => m.id === id && m.tenantId === tenantId) ?? null;
  }

  async existsByEmail(email: string, tenantId: string): Promise<boolean> {
    return this.members.some((m) => m.email === email && m.tenantId === tenantId);
  }

  async findByEmailGlobally(email: string): Promise<{ id: string; tenantId: string } | null> {
    const m = this.members.find((m) => m.email === email);
    return m ? { id: m.id, tenantId: m.tenantId } : null;
  }

  async save(member: CustomerMember): Promise<void> {
    const idx = this.members.findIndex((m) => m.id === member.id);
    if (idx >= 0) {
      this.members[idx] = member;
    } else {
      this.members.push(member);
    }
  }

  async countActiveByTenant(tenantId: string): Promise<number> {
    return this.members.filter(
      (m) => m.tenantId === tenantId && ['active', 'pending'].includes(m.status),
    ).length;
  }

  async countActiveAdminsByTenant(tenantId: string): Promise<number> {
    return this.members.filter(
      (m) => m.tenantId === tenantId && m.appRole === 'customer-admin' && m.status === 'active',
    ).length;
  }
}

describe('ListCustomerMembersUseCase', () => {
  let useCase: ListCustomerMembersUseCase;
  let repo: InMemoryMemberRepository;

  beforeEach(() => {
    repo = new InMemoryMemberRepository();
    useCase = new ListCustomerMembersUseCase(repo);
  });

  it('deve retornar array vazio quando não há membros', async () => {
    const result = await useCase.execute({ customerId: 'tenant-1' });

    expect(result).toEqual([]);
  });

  it('deve retornar props de todos os membros do tenant', async () => {
    const tenantId = 'tenant-1';
    const member1 = CustomerMember.create({ tenantId, name: 'Alice', email: 'alice@example.com' });
    const member2 = CustomerMember.create({ tenantId, name: 'Bob', email: 'bob@example.com' });
    const otherTenantMember = CustomerMember.create({
      tenantId: 'outro-tenant',
      name: 'Outro',
      email: 'outro@example.com',
    });

    repo.members.push(member1, member2, otherTenantMember);

    const result = await useCase.execute({ customerId: tenantId });

    expect(result).toHaveLength(2);
    expect(result[0].email).toBe('alice@example.com');
    expect(result[1].email).toBe('bob@example.com');
    expect(result[0].tenantId).toBe(tenantId);
    expect(result[1].tenantId).toBe(tenantId);
  });
});

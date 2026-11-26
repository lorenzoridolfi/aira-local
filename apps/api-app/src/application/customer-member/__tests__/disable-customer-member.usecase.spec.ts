import { DisableCustomerMemberUseCase } from '../disable-customer-member.usecase';
import { CustomerMemberRepository } from '../../../domain/customer-member/customer-member.repository';
import { CustomerMember } from '../../../domain/customer-member/customer-member.entity';
import { MemberNotFoundError } from '../../../domain/customer-member/customer-member.errors';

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

  async save(member: CustomerMember): Promise<void> {
    const idx = this.members.findIndex((m) => m.id === member.id);
    if (idx >= 0) {
      this.members[idx] = member;
    } else {
      this.members.push(member);
    }
  }
}

describe('DisableCustomerMemberUseCase', () => {
  let useCase: DisableCustomerMemberUseCase;
  let repo: InMemoryMemberRepository;
  const tenantId = 'tenant-1';

  beforeEach(() => {
    repo = new InMemoryMemberRepository();
    useCase = new DisableCustomerMemberUseCase(repo);
  });

  it('membro tem status disabled após execute', async () => {
    const member = CustomerMember.create({ tenantId, name: 'Alice', email: 'alice@example.com' });
    repo.members.push(member);

    const result = await useCase.execute({ customerId: tenantId, memberId: member.id });

    expect(result.status).toBe('disabled');
  });

  it('segunda chamada é idempotente e retorna sem erro', async () => {
    const member = CustomerMember.create({ tenantId, name: 'Bob', email: 'bob@example.com' });
    repo.members.push(member);

    await useCase.execute({ customerId: tenantId, memberId: member.id });

    await expect(
      useCase.execute({ customerId: tenantId, memberId: member.id }),
    ).resolves.toBeDefined();
  });

  it('membro inexistente lança MemberNotFoundError', async () => {
    await expect(
      useCase.execute({ customerId: tenantId, memberId: 'nao-existe' }),
    ).rejects.toThrow(MemberNotFoundError);
  });
});

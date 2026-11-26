import { EnableCustomerMemberUseCase } from '../enable-customer-member.usecase';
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

describe('EnableCustomerMemberUseCase', () => {
  let enableUseCase: EnableCustomerMemberUseCase;
  let disableUseCase: DisableCustomerMemberUseCase;
  let repo: InMemoryMemberRepository;
  const tenantId = 'tenant-1';

  beforeEach(() => {
    repo = new InMemoryMemberRepository();
    enableUseCase = new EnableCustomerMemberUseCase(repo);
    disableUseCase = new DisableCustomerMemberUseCase(repo);
  });

  it('reativa membro desabilitado (status active, disabledAt null)', async () => {
    const member = CustomerMember.create({ tenantId, name: 'Alice', email: 'alice@example.com' });
    repo.members.push(member);
    await disableUseCase.execute({ customerId: tenantId, memberId: member.id });

    const result = await enableUseCase.execute({ customerId: tenantId, memberId: member.id });

    expect(result.status).toBe('active');
    expect(result.disabledAt).toBeNull();
  });

  it('é idempotente para membro não-desabilitado', async () => {
    const member = CustomerMember.create({ tenantId, name: 'Bob', email: 'bob@example.com' });
    repo.members.push(member);

    const result = await enableUseCase.execute({ customerId: tenantId, memberId: member.id });

    // Membro 'pending' não vira 'active' — só desabilitados são reativados.
    expect(result.status).toBe('pending');
  });

  it('membro inexistente lança MemberNotFoundError', async () => {
    await expect(
      enableUseCase.execute({ customerId: tenantId, memberId: 'nao-existe' }),
    ).rejects.toThrow(MemberNotFoundError);
  });
});

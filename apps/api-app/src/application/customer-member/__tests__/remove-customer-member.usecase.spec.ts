import { RemoveCustomerMemberUseCase } from '../remove-customer-member.usecase';
import { CustomerMemberRepository } from '../../../domain/customer-member/customer-member.repository';
import { CustomerMember } from '../../../domain/customer-member/customer-member.entity';
import type { MemberStatus } from '../../../domain/customer-member/customer-member.entity';
import {
  LastActiveAdminError,
  MemberNotFoundError,
} from '../../../domain/customer-member/customer-member.errors';

class InMemoryMemberRepository implements CustomerMemberRepository {
  members: CustomerMember[] = [];
  countActiveAdminsCalls = 0;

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
    const m = this.members.find((x) => x.email === email);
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
      (m) => m.tenantId === tenantId && (m.status === 'active' || m.status === 'pending'),
    ).length;
  }

  async countActiveAdminsByTenant(tenantId: string): Promise<number> {
    this.countActiveAdminsCalls += 1;
    return this.members.filter(
      (m) => m.tenantId === tenantId && m.appRole === 'customer-admin' && m.status === 'active',
    ).length;
  }
}

const tenantId = 'tenant-1';

function makeMember(over: {
  name: string;
  email: string;
  role?: string;
  status?: MemberStatus;
}): CustomerMember {
  const base = CustomerMember.create({
    tenantId,
    name: over.name,
    email: over.email,
    role: over.role,
  });
  return CustomerMember.reconstitute({ ...base.toProps(), status: over.status ?? 'active' });
}

describe('RemoveCustomerMemberUseCase', () => {
  let useCase: RemoveCustomerMemberUseCase;
  let repo: InMemoryMemberRepository;

  beforeEach(() => {
    repo = new InMemoryMemberRepository();
    useCase = new RemoveCustomerMemberUseCase(repo);
  });

  it('membro tem status removed após execute', async () => {
    const member = CustomerMember.create({ tenantId, name: 'Alice', email: 'alice@example.com' });
    repo.members.push(member);

    await useCase.execute({ customerId: tenantId, memberId: member.id });

    const saved = repo.members.find((m) => m.id === member.id)!;
    expect(saved.status).toBe('removed');
  });

  it('segunda chamada é idempotente e não lança erro', async () => {
    const member = CustomerMember.create({ tenantId, name: 'Bob', email: 'bob@example.com' });
    repo.members.push(member);

    await useCase.execute({ customerId: tenantId, memberId: member.id });

    await expect(
      useCase.execute({ customerId: tenantId, memberId: member.id }),
    ).resolves.toBeUndefined();
  });

  it('membro inexistente lança MemberNotFoundError', async () => {
    await expect(
      useCase.execute({ customerId: tenantId, memberId: 'nao-existe' }),
    ).rejects.toThrow(MemberNotFoundError);
  });

  // RN-OAM-007 / AC OAM-US-03.4
  describe('guarda de último admin ativo', () => {
    it('remover o único admin ativo lança LastActiveAdminError e preserva o membro', async () => {
      const admin = makeMember({ name: 'Única', email: 'unica@example.com', role: 'customer-admin' });
      repo.members.push(admin);

      await expect(
        useCase.execute({ customerId: tenantId, memberId: admin.id }),
      ).rejects.toThrow(LastActiveAdminError);

      expect(repo.members.find((m) => m.id === admin.id)!.status).toBe('active');
    });

    it('remover um admin havendo outro ativo funciona', async () => {
      const alvo = makeMember({ name: 'Alvo', email: 'alvo@example.com', role: 'customer-admin' });
      const outro = makeMember({ name: 'Outro', email: 'outro@example.com', role: 'customer-admin' });
      repo.members.push(alvo, outro);

      await useCase.execute({ customerId: tenantId, memberId: alvo.id });

      expect(repo.members.find((m) => m.id === alvo.id)!.status).toBe('removed');
    });

    it('customer-admin removendo o único admin ativo segue recebendo LastActiveAdminError', async () => {
      const admin = makeMember({ name: 'Única', email: 'unica@example.com', role: 'customer-admin' });
      repo.members.push(admin);

      await expect(
        useCase.execute({ customerId: tenantId, memberId: admin.id, callerRole: 'customer-admin' }),
      ).rejects.toThrow(LastActiveAdminError);
    });

    it('mjv-admin remove o único admin ativo sem consultar a contagem', async () => {
      const admin = makeMember({ name: 'Única', email: 'unica@example.com', role: 'customer-admin' });
      repo.members.push(admin);

      await useCase.execute({ customerId: tenantId, memberId: admin.id, callerRole: 'mjv-admin' });

      expect(repo.members.find((m) => m.id === admin.id)!.status).toBe('removed');
      expect(repo.countActiveAdminsCalls).toBe(0);
    });

    it('remover um customer-member nunca consulta a contagem', async () => {
      const member = makeMember({ name: 'Comum', email: 'comum@example.com' });
      repo.members.push(member);

      await useCase.execute({ customerId: tenantId, memberId: member.id });

      expect(repo.countActiveAdminsCalls).toBe(0);
    });

    it('membro já removido volta idempotente sem consultar a contagem', async () => {
      const admin = makeMember({
        name: 'Removida',
        email: 'removida@example.com',
        role: 'customer-admin',
        status: 'removed',
      });
      repo.members.push(admin);

      await expect(
        useCase.execute({ customerId: tenantId, memberId: admin.id }),
      ).resolves.toBeUndefined();
      expect(repo.countActiveAdminsCalls).toBe(0);
    });
  });
});

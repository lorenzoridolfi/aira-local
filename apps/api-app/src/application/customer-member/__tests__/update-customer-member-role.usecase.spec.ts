import { UpdateCustomerMemberRoleUseCase } from '../update-customer-member-role.usecase';
import { CustomerMemberRepository } from '../../../domain/customer-member/customer-member.repository';
import { CustomerMember } from '../../../domain/customer-member/customer-member.entity';
import type { MemberStatus } from '../../../domain/customer-member/customer-member.entity';
import {
  LastActiveAdminError,
  MemberNotFoundError,
  MemberRoleForbiddenError,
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

/** `create` nasce sempre `pending`/`customer-member`; a contagem de admins olha `active`. */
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

describe('UpdateCustomerMemberRoleUseCase', () => {
  let useCase: UpdateCustomerMemberRoleUseCase;
  let repo: InMemoryMemberRepository;

  beforeEach(() => {
    repo = new InMemoryMemberRepository();
    useCase = new UpdateCustomerMemberRoleUseCase(repo);
  });

  it('membro inexistente lança MemberNotFoundError', async () => {
    await expect(
      useCase.execute({
        customerId: tenantId,
        memberId: 'nao-existe',
        role: 'customer-admin',
        callerRole: 'mjv-admin',
      }),
    ).rejects.toThrow(MemberNotFoundError);
  });

  describe('caller mjv-admin (regressão — comportamento preservado)', () => {
    it('atribui qualquer role, inclusive as internas da MJV', async () => {
      const member = makeMember({ name: 'Alice', email: 'alice@example.com' });
      repo.members.push(member);

      await expect(
        useCase.execute({
          customerId: tenantId,
          memberId: member.id,
          role: 'customer-admin',
          callerRole: 'mjv-admin',
        }),
      ).resolves.toMatchObject({ appRole: 'customer-admin' });

      await expect(
        useCase.execute({
          customerId: tenantId,
          memberId: member.id,
          role: 'mjv-member',
          callerRole: 'mjv-admin',
        }),
      ).resolves.toMatchObject({ appRole: 'mjv-member' });
    });

    it('não passa pela checagem de último admin', async () => {
      const admin = makeMember({ name: 'Única', email: 'unica@example.com', role: 'customer-admin' });
      repo.members.push(admin);

      const result = await useCase.execute({
        customerId: tenantId,
        memberId: admin.id,
        role: 'customer-member',
        callerRole: 'mjv-admin',
      });

      expect(result.appRole).toBe('customer-member');
      expect(repo.countActiveAdminsCalls).toBe(0);
    });
  });

  describe('caller customer-admin', () => {
    // RN-OAM-006 — substitui a RN-GMC-010: promover é o caso de uso central da US.
    it('promove um customer-member a customer-admin', async () => {
      const member = makeMember({ name: 'Bob', email: 'bob@example.com' });
      repo.members.push(member);

      const result = await useCase.execute({
        customerId: tenantId,
        memberId: member.id,
        role: 'customer-admin',
        callerRole: 'customer-admin',
      });

      expect(result.appRole).toBe('customer-admin');
    });

    it('promoção não consulta a contagem de admins', async () => {
      const member = makeMember({ name: 'Bob', email: 'bob@example.com' });
      repo.members.push(member);

      await useCase.execute({
        customerId: tenantId,
        memberId: member.id,
        role: 'customer-admin',
        callerRole: 'customer-admin',
      });

      expect(repo.countActiveAdminsCalls).toBe(0);
    });

    // RN-OAM-007 — rebaixar é permitido enquanto sobrar admin ativo.
    it('rebaixa um customer-admin havendo outro admin ativo', async () => {
      const alvo = makeMember({ name: 'Alvo', email: 'alvo@example.com', role: 'customer-admin' });
      const outro = makeMember({ name: 'Outro', email: 'outro@example.com', role: 'customer-admin' });
      repo.members.push(alvo, outro);

      const result = await useCase.execute({
        customerId: tenantId,
        memberId: alvo.id,
        role: 'customer-member',
        callerRole: 'customer-admin',
      });

      expect(result.appRole).toBe('customer-member');
      expect(repo.countActiveAdminsCalls).toBe(1);
    });

    it('rebaixar o único admin ativo lança LastActiveAdminError e preserva a role', async () => {
      const alvo = makeMember({ name: 'Único', email: 'unico@example.com', role: 'customer-admin' });
      repo.members.push(alvo);

      await expect(
        useCase.execute({
          customerId: tenantId,
          memberId: alvo.id,
          role: 'customer-member',
          callerRole: 'customer-admin',
        }),
      ).rejects.toThrow(LastActiveAdminError);

      expect(repo.members.find((m) => m.id === alvo.id)!.appRole).toBe('customer-admin');
    });

    // Um admin `pending` nunca acessou: não é proteção contra ficar sem gestão.
    it('admin pending não conta como admin ativo na guarda', async () => {
      const alvo = makeMember({ name: 'Ativo', email: 'ativo@example.com', role: 'customer-admin' });
      const convidado = makeMember({
        name: 'Convidado',
        email: 'convidado@example.com',
        role: 'customer-admin',
        status: 'pending',
      });
      repo.members.push(alvo, convidado);

      await expect(
        useCase.execute({
          customerId: tenantId,
          memberId: alvo.id,
          role: 'customer-member',
          callerRole: 'customer-admin',
        }),
      ).rejects.toThrow(LastActiveAdminError);
    });

    // RN-OAM-008
    it.each(['mjv-admin', 'mjv-member'])('recusa atribuir a role %s', async (role) => {
      const member = makeMember({ name: 'Carol', email: 'carol@example.com' });
      repo.members.push(member);

      await expect(
        useCase.execute({
          customerId: tenantId,
          memberId: member.id,
          role,
          callerRole: 'customer-admin',
        }),
      ).rejects.toThrow(MemberRoleForbiddenError);
    });

    // RN-OAM-011 — consultor MJV vinculado à organização não é gerido pelo cliente.
    it.each(['mjv-admin', 'mjv-member'])('recusa alterar a role de um membro %s', async (role) => {
      const consultor = makeMember({ name: 'Consultor', email: 'consultor@mjv.com.br', role });
      repo.members.push(consultor);

      await expect(
        useCase.execute({
          customerId: tenantId,
          memberId: consultor.id,
          role: 'customer-member',
          callerRole: 'customer-admin',
        }),
      ).rejects.toThrow(MemberRoleForbiddenError);
    });

    it('reatribuir customer-admin a quem já é admin não dispara a guarda', async () => {
      const alvo = makeMember({ name: 'Único', email: 'unico@example.com', role: 'customer-admin' });
      repo.members.push(alvo);

      await expect(
        useCase.execute({
          customerId: tenantId,
          memberId: alvo.id,
          role: 'customer-admin',
          callerRole: 'customer-admin',
        }),
      ).resolves.toMatchObject({ appRole: 'customer-admin' });
      expect(repo.countActiveAdminsCalls).toBe(0);
    });
  });
});

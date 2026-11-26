import { describe, it, expect, beforeEach } from 'vitest';
import { UpdateCustomerMemberFeatureFlagsUseCase } from '../update-customer-member-feature-flags.usecase';
import { CustomerMemberRepository } from '../../../domain/customer-member/customer-member.repository';
import { CustomerMember } from '../../../domain/customer-member/customer-member.entity';
import { MemberNotFoundError, MemberNotInTenantError } from '../../../domain/customer-member/customer-member.errors';
import { FeatureFlag } from '../../../domain/shared/feature-flag.types';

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
    const found = this.members.find((m) => m.email === email);
    return found ? { id: found.id, tenantId: found.tenantId } : null;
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
    return this.members.filter((m) => m.tenantId === tenantId && m.status === 'active').length;
  }

  async countActiveAdminsByTenant(tenantId: string): Promise<number> {
    return this.members.filter(
      (m) => m.tenantId === tenantId && m.appRole === 'customer-admin' && m.status === 'active',
    ).length;
  }
}

describe('UpdateCustomerMemberFeatureFlagsUseCase', () => {
  let useCase: UpdateCustomerMemberFeatureFlagsUseCase;
  let repo: InMemoryMemberRepository;
  const tenantId = 'tenant-1';
  const flags: FeatureFlag[] = [{ name: 'new-ui', enable: true }];

  beforeEach(() => {
    repo = new InMemoryMemberRepository();
    useCase = new UpdateCustomerMemberFeatureFlagsUseCase(repo);
  });

  it('happy path: atualiza featureFlags e retorna props corretos', async () => {
    const member = CustomerMember.create({ tenantId, name: 'Alice', email: 'alice@example.com' });
    repo.members.push(member);

    const result = await useCase.execute({ customerId: tenantId, memberId: member.id, flags });

    expect(result.featureFlags).toEqual(flags);
  });

  it('lança MemberNotFoundError para memberId inexistente', async () => {
    await expect(
      useCase.execute({ customerId: tenantId, memberId: 'nao-existe', flags }),
    ).rejects.toThrow(MemberNotFoundError);
  });

  it('lança MemberNotInTenantError quando membro pertence a outro tenant', async () => {
    const member = CustomerMember.create({ tenantId: 'outro-tenant', name: 'Bob', email: 'bob@example.com' });
    // findById procura por id + tenantId, então retorna null para tenant errado → MemberNotFoundError
    // Para testar MemberNotInTenantError precisamos de um cenário onde o membro é encontrado mas o tenantId não bate
    // Isso ocorre quando usamos findById sem filtro de tenant e depois checamos manualmente.
    // Como o repositório real usa findById(id, tenantId), aqui simulamos adicionando ao repo com tenantId diferente
    // e buscando com customerId = tenantId (não encontra → MemberNotFoundError não MemberNotInTenantError).
    // Para cobrir MemberNotInTenantError, usamos um repositório que ignora tenantId no findById:
    const repoIgnoringTenant: CustomerMemberRepository = {
      ...repo,
      findById: async (id: string) => repo.members.find((m) => m.id === id) ?? null,
      findAllByTenant: repo.findAllByTenant.bind(repo),
      existsByEmail: repo.existsByEmail.bind(repo),
      findByEmailGlobally: repo.findByEmailGlobally.bind(repo),
      save: repo.save.bind(repo),
      countActiveByTenant: repo.countActiveByTenant.bind(repo),
      countActiveAdminsByTenant: repo.countActiveAdminsByTenant.bind(repo),
    };
    repo.members.push(member);
    const useCaseAlt = new UpdateCustomerMemberFeatureFlagsUseCase(repoIgnoringTenant);

    await expect(
      useCaseAlt.execute({ customerId: tenantId, memberId: member.id, flags }),
    ).rejects.toThrow(MemberNotInTenantError);
  });

  it('salva featureFlags atualizados no repositório', async () => {
    const member = CustomerMember.create({ tenantId, name: 'Carol', email: 'carol@example.com' });
    repo.members.push(member);
    const newFlags: FeatureFlag[] = [{ name: 'beta', enable: false }, { name: 'dark-mode', enable: true }];

    await useCase.execute({ customerId: tenantId, memberId: member.id, flags: newFlags });

    const saved = repo.members.find((m) => m.id === member.id)!;
    expect(saved.featureFlags).toEqual(newFlags);
  });
});

// Sem teto (spec `ferramentas-so-no-tenant`, FT-09, critério de aceite 9): até
// 30/09/2026 o plano era teto de escrita e ligar tool fora dele dava 422. Agora
// a flag do membro é independente do plano e do tenant: o use case nem recebe
// mais quem os leria.
describe('UpdateCustomerMemberFeatureFlagsUseCase — sem teto', () => {
  const tenantId = 'tenant-1';
  let repo: InMemoryMemberRepository;
  let member: CustomerMember;
  let useCase: UpdateCustomerMemberFeatureFlagsUseCase;

  beforeEach(() => {
    repo = new InMemoryMemberRepository();
    member = CustomerMember.create({ tenantId, name: 'Dora', email: 'dora@example.com' });
    repo.members.push(member);
    useCase = new UpdateCustomerMemberFeatureFlagsUseCase(repo);
  });

  it('liga tool que o tenant desligou sem erro', async () => {
    // O construtor só conhece o repositório de membros: nem plano, nem tenant.
    expect(UpdateCustomerMemberFeatureFlagsUseCase.length).toBe(1);

    await useCase.execute({
      customerId: tenantId,
      memberId: member.id,
      flags: [{ name: 'ai_squad', enable: true }],
    });

    expect(repo.members.find((m) => m.id === member.id)!.featureFlags).toEqual([
      { name: 'ai_squad', enable: true },
    ]);
  });

  it('liga as três tools de uma vez, sem recorte', async () => {
    const todas: FeatureFlag[] = [
      { name: 'personas_sinteticas', enable: true },
      { name: 'workspaces', enable: true },
      { name: 'ai_squad', enable: true },
    ];

    const result = await useCase.execute({ customerId: tenantId, memberId: member.id, flags: todas });

    expect(result.featureFlags).toEqual(todas);
  });

  it('desligar tool continua permitido', async () => {
    await useCase.execute({
      customerId: tenantId,
      memberId: member.id,
      flags: [{ name: 'ai_squad', enable: false }],
    });

    expect(repo.members.find((m) => m.id === member.id)!.featureFlags).toEqual([
      { name: 'ai_squad', enable: false },
    ]);
  });

  it('flag que não é tool (demo_febraban) passa intacta', async () => {
    await useCase.execute({
      customerId: tenantId,
      memberId: member.id,
      flags: [{ name: 'demo_febraban', enable: true }],
    });

    expect(repo.members.find((m) => m.id === member.id)!.featureFlags).toEqual([
      { name: 'demo_febraban', enable: true },
    ]);
  });
});

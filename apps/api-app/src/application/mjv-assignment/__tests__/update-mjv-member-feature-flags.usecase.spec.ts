import { describe, it, expect, beforeEach } from 'vitest';
import { UpdateMjvMemberFeatureFlagsUseCase } from '../update-mjv-member-feature-flags.usecase';
import type { MjvAssignmentRepository, MjvAssignmentWithMember } from '../../../domain/mjv-assignment/mjv-assignment.repository';
import { MjvAssignment } from '../../../domain/mjv-assignment/mjv-assignment.entity';
import { MjvMemberNotFoundError } from '../../../domain/mjv-assignment/mjv-assignment.errors';

class InMemoryAssignmentRepository implements MjvAssignmentRepository {
  async findAllByMjvUser() {
    return [];
  }

  assignments: MjvAssignment[] = [];

  async findAllByCustomer(_customerId: string): Promise<MjvAssignmentWithMember[]> {
    return [];
  }

  async findByUserAndCustomer(mjvUserId: string, customerId: string): Promise<MjvAssignment | null> {
    return this.assignments.find(a => a.mjvUserId === mjvUserId && a.customerId === customerId) ?? null;
  }

  async save(assignment: MjvAssignment): Promise<void> {
    const idx = this.assignments.findIndex(a => a.id === assignment.id);
    if (idx >= 0) this.assignments[idx] = assignment; else this.assignments.push(assignment);
  }

  async deleteByUserAndCustomer(): Promise<boolean> {
    return false;
  }

  async existsAssignment(mjvUserId: string, customerId: string): Promise<boolean> {
    return this.assignments.some(a => a.mjvUserId === mjvUserId && a.customerId === customerId);
  }
}

describe('UpdateMjvMemberFeatureFlagsUseCase', () => {
  let useCase: UpdateMjvMemberFeatureFlagsUseCase;
  let repo: InMemoryAssignmentRepository;

  beforeEach(() => {
    repo = new InMemoryAssignmentRepository();
    useCase = new UpdateMjvMemberFeatureFlagsUseCase(repo);
  });

  it('happy path: retorna props com featureFlags atualizados', async () => {
    const assignment = MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: 'cust-1' });
    await repo.save(assignment);

    const flags = [{ name: 'NEW_UI', enable: true }];
    const result = await useCase.execute({ mjvUserId: 'mjv-1', customerId: 'cust-1', flags });

    expect(result.featureFlags).toEqual(flags);
    expect(result.mjvUserId).toBe('mjv-1');
    expect(result.customerId).toBe('cust-1');
  });

  it('assignment não encontrado lança MjvMemberNotFoundError', async () => {
    await expect(
      useCase.execute({ mjvUserId: 'non-existent', customerId: 'cust-1', flags: [] }),
    ).rejects.toThrow(MjvMemberNotFoundError);
  });

  it('salva flags no repositório após execute', async () => {
    const assignment = MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: 'cust-1' });
    await repo.save(assignment);

    const flags = [{ name: 'FEATURE_X', enable: false }];
    await useCase.execute({ mjvUserId: 'mjv-1', customerId: 'cust-1', flags });

    const saved = await repo.findByUserAndCustomer('mjv-1', 'cust-1');
    expect(saved?.featureFlags).toEqual(flags);
  });
});

// Sem teto (spec `ferramentas-so-no-tenant`, FT-09, critério de aceite 9): até
// 30/09/2026 o plano do cliente era teto da atribuição e ligar tool fora dele
// dava 422. Agora a atribuição é independente do plano e do tenant.
describe('UpdateMjvMemberFeatureFlagsUseCase — sem teto', () => {
  let repo: InMemoryAssignmentRepository;
  let useCase: UpdateMjvMemberFeatureFlagsUseCase;

  beforeEach(async () => {
    repo = new InMemoryAssignmentRepository();
    await repo.save(MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: 'cust-1' }));
    useCase = new UpdateMjvMemberFeatureFlagsUseCase(repo);
  });

  it('liga tool que o tenant desligou sem erro', async () => {
    // O construtor só conhece o repositório de atribuições: nem plano, nem tenant.
    expect(UpdateMjvMemberFeatureFlagsUseCase.length).toBe(1);

    await useCase.execute({
      customerId: 'cust-1',
      mjvUserId: 'mjv-1',
      flags: [{ name: 'workspaces', enable: true }],
    });

    const saved = await repo.findByUserAndCustomer('mjv-1', 'cust-1');
    expect(saved?.featureFlags).toEqual([{ name: 'workspaces', enable: true }]);
  });

  it('desligar continua passando', async () => {
    await useCase.execute({
      customerId: 'cust-1',
      mjvUserId: 'mjv-1',
      flags: [{ name: 'workspaces', enable: false }],
    });

    const saved = await repo.findByUserAndCustomer('mjv-1', 'cust-1');
    expect(saved?.featureFlags).toEqual([{ name: 'workspaces', enable: false }]);
  });
});

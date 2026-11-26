import { describe, it, expect, beforeEach, vi } from 'vitest';
import { UpdateMjvMemberRoleUseCase } from '../update-mjv-member-role.usecase';
import type { MjvMemberRepository, PaginatedMjvMembers, ListInternalMembersFilter } from '../../../domain/mjv-assignment/mjv-member.repository';
import type { MjvMemberProps } from '../../../domain/mjv-assignment/mjv-member.types';
import type { InternalAuditRepository, PaginatedInternalAudit } from '../../../domain/internal-audit/internal-audit.repository';
import type { InternalAudit } from '../../../domain/internal-audit/internal-audit.entity';
import type { IMemberRoleSyncPort } from '../member-role-sync.port';
import { MjvMemberNotFoundError, LastMjvAdminError } from '../../../domain/mjv-assignment/mjv-assignment.errors';

function makeMember(overrides: Partial<MjvMemberProps> = {}): MjvMemberProps {
  return {
    id: 'member-1',
    email: 'joao@mjv.com',
    name: 'João Silva',
    appRole: 'mjv-admin',
    status: 'active',
    createdAt: new Date(),
    lastAccessAt: null,
    ...overrides,
  };
}

class InMemoryMemberRepository implements MjvMemberRepository {
  private members: MjvMemberProps[] = [];
  private roleCounts: Record<string, number> = {};

  seed(members: MjvMemberProps[]) {
    this.members = members;
    this.roleCounts = members.reduce<Record<string, number>>((acc, m) => {
      acc[m.appRole] = (acc[m.appRole] ?? 0) + 1;
      return acc;
    }, {});
  }

  async findAll(_filter: ListInternalMembersFilter): Promise<PaginatedMjvMembers> {
    return { data: this.members, total: this.members.length };
  }

  async findById(id: string): Promise<MjvMemberProps | null> {
    return this.members.find((m) => m.id === id) ?? null;
  }

  /** Id do provedor de identidade devolvido pelo repo. `null` = usuário sem provedor. */
  keycloakId: string | null = null;

  async findKeycloakId(_id: string): Promise<string | null> {
    return this.keycloakId;
  }

  async updateRole(id: string, role: string): Promise<MjvMemberProps> {
    const idx = this.members.findIndex((m) => m.id === id);
    this.members[idx] = { ...this.members[idx]!, appRole: role };
    return this.members[idx]!;
  }

  async countByRole(role: string): Promise<number> {
    return this.roleCounts[role] ?? 0;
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

class InMemoryAuditRepository implements InternalAuditRepository {
  saved: InternalAudit[] = [];
  shouldThrow = false;

  async save(event: InternalAudit): Promise<void> {
    if (this.shouldThrow) throw new Error('audit storage failure');
    this.saved.push(event);
  }

  async findPaginated(_page: number, _limit: number): Promise<PaginatedInternalAudit> {
    return { items: this.saved, total: this.saved.length, page: _page, limit: _limit };
  }

  async findByActors(_actors: string[], _page: number, _limit: number): Promise<PaginatedInternalAudit> {
    return { items: this.saved, total: this.saved.length, page: _page, limit: _limit };
  }

  async findByTenantId(_tenantId: string, _page: number, _limit: number): Promise<PaginatedInternalAudit> {
    return { items: this.saved, total: this.saved.length, page: _page, limit: _limit };
  }
}

describe('UpdateMjvMemberRoleUseCase', () => {
  let repo: InMemoryMemberRepository;
  let auditRepo: InMemoryAuditRepository;
  let memberRoleSync: IMemberRoleSyncPort;
  let useCase: UpdateMjvMemberRoleUseCase;

  beforeEach(() => {
    repo = new InMemoryMemberRepository();
    auditRepo = new InMemoryAuditRepository();
    memberRoleSync = { swapMemberRole: vi.fn().mockResolvedValue(undefined) };
    useCase = new UpdateMjvMemberRoleUseCase(repo, auditRepo, memberRoleSync);
  });

  it('promove mjv-member para mjv-admin e salva auditoria', async () => {
    repo.seed([makeMember({ id: 'member-1', appRole: 'mjv-member' })]);

    const result = await useCase.execute({ memberId: 'member-1', role: 'mjv-admin', actorName: 'Super Admin' });

    expect(result.appRole).toBe('mjv-admin');
    expect(auditRepo.saved).toHaveLength(1);
    expect(auditRepo.saved[0].event).toBe('Alteração de role');
    expect(auditRepo.saved[0].actor).toBe('Super Admin');
    expect(auditRepo.saved[0].detail).toContain('de mjv-member para mjv-admin');
    expect(auditRepo.saved[0].detail).toContain('[João Silva]');
  });

  it('rebaixa mjv-admin para mjv-member quando há 2 admins', async () => {
    repo.seed([
      makeMember({ id: 'member-1', appRole: 'mjv-admin' }),
      makeMember({ id: 'member-2', email: 'maria@mjv.com', name: 'Maria', appRole: 'mjv-admin' }),
    ]);

    const result = await useCase.execute({ memberId: 'member-1', role: 'mjv-member' });

    expect(result.appRole).toBe('mjv-member');
  });

  it('lança MjvMemberNotFoundError quando membro não existe', async () => {
    repo.seed([]);

    await expect(useCase.execute({ memberId: 'nao-existe', role: 'mjv-member' }))
      .rejects.toThrow(MjvMemberNotFoundError);
  });

  it('lança LastMjvAdminError ao tentar rebaixar único mjv-admin', async () => {
    repo.seed([makeMember({ id: 'member-1', appRole: 'mjv-admin' })]);

    await expect(useCase.execute({ memberId: 'member-1', role: 'mjv-member' }))
      .rejects.toThrow(LastMjvAdminError);
  });

  it('retorna sucesso mesmo quando auditRepo.save lança erro', async () => {
    repo.seed([makeMember({ id: 'member-1', appRole: 'mjv-member' })]);
    auditRepo.shouldThrow = true;

    const result = await useCase.execute({ memberId: 'member-1', role: 'mjv-admin' });

    expect(result.appRole).toBe('mjv-admin');
  });

  it('usa "mjv-admin" como actor padrão quando actorName não é informado', async () => {
    repo.seed([makeMember({ id: 'member-1', appRole: 'mjv-member' })]);

    await useCase.execute({ memberId: 'member-1', role: 'mjv-admin' });

    expect(auditRepo.saved[0].actor).toBe('mjv-admin');
  });

  // CPI-12 — o swap de papel já era tolerante à ausência de provedor; estes testes são a
  // prova que faltava, não uma mudança de comportamento.
  describe('sem provedor de identidade (CPI-12)', () => {
    it('keycloakId null → swapMemberRole não é chamado e a troca conclui', async () => {
      repo.seed([makeMember({ id: 'member-1', appRole: 'mjv-member' })]);
      repo.keycloakId = null;

      const result = await useCase.execute({ memberId: 'member-1', role: 'mjv-admin' });

      expect(result.appRole).toBe('mjv-admin');
      expect(memberRoleSync.swapMemberRole).not.toHaveBeenCalled();
    });

    it('swapMemberRole lançando → a troca conclui assim mesmo, com warn', async () => {
      repo.seed([makeMember({ id: 'member-1', appRole: 'mjv-member' })]);
      repo.keycloakId = 'kc-1';
      const warn = vi
        .spyOn(useCase['logger'], 'warn')
        .mockImplementation(() => undefined);
      (memberRoleSync.swapMemberRole as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Provisionamento de identidade respondeu de forma inesperada'),
      );

      const result = await useCase.execute({ memberId: 'member-1', role: 'mjv-admin' });

      expect(result.appRole).toBe('mjv-admin');
      expect(warn).toHaveBeenCalledTimes(1);
      const texto = String(warn.mock.calls[0]?.[0]);
      for (const proibido of ['provision-admin', 'internal/roles', 'api-auth', 'statusCode']) {
        expect(texto).not.toContain(proibido);
      }
      warn.mockRestore();
    });

    it('keycloakId presente e swap ok → o papel anterior e o novo são repassados', async () => {
      repo.seed([makeMember({ id: 'member-1', appRole: 'mjv-member' })]);
      repo.keycloakId = 'kc-1';

      await useCase.execute({ memberId: 'member-1', role: 'mjv-admin' });

      expect(memberRoleSync.swapMemberRole).toHaveBeenCalledWith('kc-1', 'mjv-member', 'mjv-admin');
    });
  });
});

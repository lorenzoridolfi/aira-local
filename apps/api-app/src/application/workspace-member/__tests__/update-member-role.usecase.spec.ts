import { UpdateMemberRoleUseCase } from '../update-member-role.usecase';
import { InMemoryWorkspaceMemberRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace-member.repository';
import { WorkspaceMember } from '../../../domain/workspace-member';
import { WorkspaceMemberNotFoundError, WorkspaceMemberInvalidRoleError } from '../../../domain/errors/workspace-member-errors';

describe('UpdateMemberRoleUseCase', () => {
  let useCase: UpdateMemberRoleUseCase;
  let memberRepo: InMemoryWorkspaceMemberRepository;

  beforeEach(() => {
    memberRepo = new InMemoryWorkspaceMemberRepository();
    useCase = new UpdateMemberRoleUseCase(memberRepo);
  });

  it('deve atualizar role do membro', async () => {
    await memberRepo.add(WorkspaceMember.create({ id: 'm-1', tenantId: 'tenant-1', workspaceId: 'ws-1', userId: 'u-1', role: 'member' }));

    const result = await useCase.execute({
      tenantId: 'tenant-1',
      workspaceId: 'ws-1',
      userId: 'u-1',
      role: 'admin',
    });

    expect(result.role).toBe('admin');
  });

  it('deve lançar WorkspaceMemberNotFoundError quando membro não existe', async () => {
    await expect(useCase.execute({
      tenantId: 'tenant-1',
      workspaceId: 'ws-1',
      userId: 'inexistente',
      role: 'admin',
    })).rejects.toThrow(WorkspaceMemberNotFoundError);
  });

  it('deve lançar WorkspaceMemberInvalidRoleError para role inválida', async () => {
    await memberRepo.add(WorkspaceMember.create({ id: 'm-1', tenantId: 'tenant-1', workspaceId: 'ws-1', userId: 'u-1', role: 'member' }));

    await expect(useCase.execute({
      tenantId: 'tenant-1',
      workspaceId: 'ws-1',
      userId: 'u-1',
      role: 'invalid',
    })).rejects.toThrow(WorkspaceMemberInvalidRoleError);
  });
});

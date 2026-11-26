import { ListMembersUseCase } from '../list-members.usecase';
import { InMemoryWorkspaceMemberRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace-member.repository';
import { InMemoryWorkspaceRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace.repository';
import { Workspace } from '../../../domain/workspace';
import { WorkspaceMember } from '../../../domain/workspace-member';
import { WorkspaceNotFoundError } from '../../../domain/errors/workspace-errors';

describe('ListMembersUseCase', () => {
  let useCase: ListMembersUseCase;
  let memberRepo: InMemoryWorkspaceMemberRepository;
  let workspaceRepo: InMemoryWorkspaceRepository;

  beforeEach(() => {
    memberRepo = new InMemoryWorkspaceMemberRepository();
    workspaceRepo = new InMemoryWorkspaceRepository();
    useCase = new ListMembersUseCase(memberRepo, workspaceRepo);
  });

  it('deve retornar lista vazia quando workspace não tem membros', async () => {
    await workspaceRepo.create(Workspace.create({ id: 'ws-1', tenantId: 'tenant-1', name: 'WS' }));

    const result = await useCase.execute({ tenantId: 'tenant-1', workspaceId: 'ws-1' });

    expect(result).toHaveLength(0);
  });

  it('deve retornar membros do workspace', async () => {
    await workspaceRepo.create(Workspace.create({ id: 'ws-1', tenantId: 'tenant-1', name: 'WS' }));
    await memberRepo.add(WorkspaceMember.create({ id: 'm-1', tenantId: 'tenant-1', workspaceId: 'ws-1', userId: 'u-1', role: 'owner' }));
    await memberRepo.add(WorkspaceMember.create({ id: 'm-2', tenantId: 'tenant-1', workspaceId: 'ws-1', userId: 'u-2', role: 'member' }));

    const result = await useCase.execute({ tenantId: 'tenant-1', workspaceId: 'ws-1' });

    expect(result).toHaveLength(2);
  });

  it('deve retornar apenas membros do tenant correto', async () => {
    await workspaceRepo.create(Workspace.create({ id: 'ws-1', tenantId: 'tenant-1', name: 'WS' }));
    await memberRepo.add(WorkspaceMember.create({ id: 'm-1', tenantId: 'tenant-1', workspaceId: 'ws-1', userId: 'u-1', role: 'member' }));
    await memberRepo.add(WorkspaceMember.create({ id: 'm-2', tenantId: 'tenant-2', workspaceId: 'ws-1', userId: 'u-2', role: 'member' }));

    const result = await useCase.execute({ tenantId: 'tenant-1', workspaceId: 'ws-1' });

    expect(result).toHaveLength(1);
    expect(result[0].userId).toBe('u-1');
  });

  it('deve lançar WorkspaceNotFoundError quando workspace não existe', async () => {
    await expect(useCase.execute({ tenantId: 'tenant-1', workspaceId: 'inexistente' }))
      .rejects.toThrow(WorkspaceNotFoundError);
  });
});

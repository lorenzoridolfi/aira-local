import { AddMemberUseCase } from '../add-member.usecase';
import { InMemoryWorkspaceMemberRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace-member.repository';
import { InMemoryWorkspaceRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace.repository';
import { Workspace } from '../../../domain/workspace';
import { WorkspaceNotFoundError } from '../../../domain/errors/workspace-errors';
import { WorkspaceMemberAlreadyExistsError } from '../../../domain/errors/workspace-member-errors';
import { WorkspaceMemberInvalidRoleError } from '../../../domain/errors/workspace-member-errors';

describe('AddMemberUseCase', () => {
  let useCase: AddMemberUseCase;
  let memberRepo: InMemoryWorkspaceMemberRepository;
  let workspaceRepo: InMemoryWorkspaceRepository;

  beforeEach(() => {
    memberRepo = new InMemoryWorkspaceMemberRepository();
    workspaceRepo = new InMemoryWorkspaceRepository();
    useCase = new AddMemberUseCase(memberRepo, workspaceRepo);
  });

  it('deve adicionar membro a um workspace existente', async () => {
    await workspaceRepo.create(Workspace.create({ id: 'ws-1', tenantId: 'tenant-1', name: 'WS' }));

    const result = await useCase.execute({
      tenantId: 'tenant-1',
      workspaceId: 'ws-1',
      userId: 'user-1',
      role: 'member',
    });

    expect(result.id).toBeDefined();
    expect(result.workspaceId).toBe('ws-1');
    expect(result.userId).toBe('user-1');
    expect(result.role).toBe('member');
    expect(memberRepo.members).toHaveLength(1);
  });

  it('deve lançar WorkspaceNotFoundError quando workspace não existe', async () => {
    await expect(useCase.execute({
      tenantId: 'tenant-1',
      workspaceId: 'inexistente',
      userId: 'user-1',
      role: 'member',
    })).rejects.toThrow(WorkspaceNotFoundError);
  });

  it('deve lançar WorkspaceMemberAlreadyExistsError quando membro já existe', async () => {
    await workspaceRepo.create(Workspace.create({ id: 'ws-1', tenantId: 'tenant-1', name: 'WS' }));
    await useCase.execute({ tenantId: 'tenant-1', workspaceId: 'ws-1', userId: 'user-1', role: 'member' });

    await expect(useCase.execute({
      tenantId: 'tenant-1',
      workspaceId: 'ws-1',
      userId: 'user-1',
      role: 'admin',
    })).rejects.toThrow(WorkspaceMemberAlreadyExistsError);
  });

  it('deve lançar WorkspaceMemberInvalidRoleError para role inválida', async () => {
    await workspaceRepo.create(Workspace.create({ id: 'ws-1', tenantId: 'tenant-1', name: 'WS' }));

    await expect(useCase.execute({
      tenantId: 'tenant-1',
      workspaceId: 'ws-1',
      userId: 'user-1',
      role: 'superuser',
    })).rejects.toThrow(WorkspaceMemberInvalidRoleError);
  });
});

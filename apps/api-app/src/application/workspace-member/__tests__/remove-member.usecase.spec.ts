import { RemoveMemberUseCase } from '../remove-member.usecase';
import { InMemoryWorkspaceMemberRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace-member.repository';
import { WorkspaceMember } from '../../../domain/workspace-member';
import { WorkspaceMemberNotFoundError } from '../../../domain/errors/workspace-member-errors';

describe('RemoveMemberUseCase', () => {
  let useCase: RemoveMemberUseCase;
  let memberRepo: InMemoryWorkspaceMemberRepository;

  beforeEach(() => {
    memberRepo = new InMemoryWorkspaceMemberRepository();
    useCase = new RemoveMemberUseCase(memberRepo);
  });

  it('deve remover membro existente', async () => {
    await memberRepo.add(WorkspaceMember.create({ id: 'm-1', tenantId: 'tenant-1', workspaceId: 'ws-1', userId: 'u-1', role: 'member' }));

    await useCase.execute({ tenantId: 'tenant-1', workspaceId: 'ws-1', userId: 'u-1' });

    expect(memberRepo.members).toHaveLength(0);
  });

  it('deve lançar WorkspaceMemberNotFoundError quando membro não existe', async () => {
    await expect(useCase.execute({
      tenantId: 'tenant-1',
      workspaceId: 'ws-1',
      userId: 'inexistente',
    })).rejects.toThrow(WorkspaceMemberNotFoundError);
  });

  it('deve lançar WorkspaceMemberNotFoundError quando tenantId não corresponde', async () => {
    await memberRepo.add(WorkspaceMember.create({ id: 'm-1', tenantId: 'tenant-1', workspaceId: 'ws-1', userId: 'u-1', role: 'member' }));

    await expect(useCase.execute({
      tenantId: 'tenant-outro',
      workspaceId: 'ws-1',
      userId: 'u-1',
    })).rejects.toThrow(WorkspaceMemberNotFoundError);
  });
});

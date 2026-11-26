import { GetWorkspaceUseCase } from '../get-workspace.usecase';
import { InMemoryWorkspaceRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace.repository';
import { Workspace } from '../../../domain/workspace';
import { WorkspaceNotFoundError } from '../../../domain/errors/workspace-errors';

describe('GetWorkspaceUseCase', () => {
  let useCase: GetWorkspaceUseCase;
  let repo: InMemoryWorkspaceRepository;

  beforeEach(() => {
    repo = new InMemoryWorkspaceRepository();
    useCase = new GetWorkspaceUseCase(repo);
  });

  it('deve retornar props do workspace existente', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'WS' });
    await repo.create(ws);

    const result = await useCase.execute({ tenantId: 'tenant-001', workspaceId: 'ws-001' });

    expect(result.id).toBe('ws-001');
    expect(result.name).toBe('WS');
  });

  it('deve lançar WorkspaceNotFoundError quando workspace não existe', async () => {
    await expect(useCase.execute({ tenantId: 'tenant-001', workspaceId: 'inexistente' }))
      .rejects.toThrow(WorkspaceNotFoundError);
  });

  it('deve lançar WorkspaceNotFoundError quando tenantId não corresponde', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'WS' });
    await repo.create(ws);

    await expect(useCase.execute({ tenantId: 'tenant-outro', workspaceId: 'ws-001' }))
      .rejects.toThrow(WorkspaceNotFoundError);
  });
});

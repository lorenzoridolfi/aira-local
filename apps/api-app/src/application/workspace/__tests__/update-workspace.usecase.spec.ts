import { UpdateWorkspaceUseCase } from '../update-workspace.usecase';
import { InMemoryWorkspaceRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace.repository';
import { Workspace } from '../../../domain/workspace';
import { WorkspaceNotFoundError } from '../../../domain/errors/workspace-errors';
import { WorkspaceValidationError } from '../../../domain/errors/workspace-errors';

describe('UpdateWorkspaceUseCase', () => {
  let useCase: UpdateWorkspaceUseCase;
  let repo: InMemoryWorkspaceRepository;

  const validInput = {
    tenantId: 'tenant-001',
    workspaceId: 'ws-001',
    name: 'Renomeado',
    icon: 'Rocket',
    color: '#ef4444',
    context: 'Novo contexto',
  };

  beforeEach(() => {
    repo = new InMemoryWorkspaceRepository();
    useCase = new UpdateWorkspaceUseCase(repo);
  });

  it('deve atualizar todos os campos do workspace', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'Original', icon: 'Box', color: '#6366f1' });
    await repo.create(ws);

    const result = await useCase.execute(validInput);

    expect(result.name).toBe('Renomeado');
    expect(result.icon).toBe('Rocket');
    expect(result.color).toBe('#ef4444');
    expect(result.context).toBe('Novo contexto');
  });

  it('deve aceitar context null', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'Original', icon: 'Box', color: '#6366f1', context: 'algo' });
    await repo.create(ws);

    const result = await useCase.execute({ ...validInput, context: null });

    expect(result.context).toBeNull();
  });

  it('deve lançar WorkspaceNotFoundError quando workspace não existe', async () => {
    await expect(useCase.execute({ ...validInput, workspaceId: 'inexistente' }))
      .rejects.toThrow(WorkspaceNotFoundError);
  });

  it('deve lançar WorkspaceNotFoundError quando tenantId não corresponde', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'Original', icon: 'Box', color: '#6366f1' });
    await repo.create(ws);

    await expect(useCase.execute({ ...validInput, tenantId: 'tenant-outro' }))
      .rejects.toThrow(WorkspaceNotFoundError);
  });

  it('deve lançar WorkspaceValidationError para nome vazio', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'Original', icon: 'Box', color: '#6366f1' });
    await repo.create(ws);

    await expect(useCase.execute({ ...validInput, name: '' }))
      .rejects.toThrow(WorkspaceValidationError);
  });

  it('deve lançar WorkspaceValidationError para cor inválida', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'Original', icon: 'Box', color: '#6366f1' });
    await repo.create(ws);

    await expect(useCase.execute({ ...validInput, color: 'vermelho' }))
      .rejects.toThrow(WorkspaceValidationError);
  });
});

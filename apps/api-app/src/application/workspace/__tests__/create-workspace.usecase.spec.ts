import { CreateWorkspaceUseCase } from '../create-workspace.usecase';
import { InMemoryWorkspaceRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace.repository';
import { WorkspaceValidationError } from '../../../domain/errors/workspace-errors';

describe('CreateWorkspaceUseCase', () => {
  let useCase: CreateWorkspaceUseCase;
  let repo: InMemoryWorkspaceRepository;

  beforeEach(() => {
    repo = new InMemoryWorkspaceRepository();
    useCase = new CreateWorkspaceUseCase(repo);
  });

  it('deve criar workspace e retornar id, name e createdAt', async () => {
    const result = await useCase.execute({ tenantId: 'tenant-001', name: 'Workspace A' });

    expect(result.id).toBeDefined();
    expect(result.name).toBe('Workspace A');
    expect(result.icon).toBeNull();
    expect(result.color).toBeNull();
    expect(result.context).toBeNull();
    expect(result.createdAt).toBeInstanceOf(Date);
    expect(repo.workspaces).toHaveLength(1);
  });

  it('deve criar workspace com icon, color e context', async () => {
    const result = await useCase.execute({
      tenantId: 'tenant-001',
      name: 'Espaço Visual',
      icon: 'Rocket',
      color: '#ef4444',
      context: 'Análise de mercado',
    });

    expect(result.icon).toBe('Rocket');
    expect(result.color).toBe('#ef4444');
    expect(result.context).toBe('Análise de mercado');
  });

  it('deve lançar WorkspaceValidationError para cor inválida', async () => {
    await expect(useCase.execute({ tenantId: 'tenant-001', name: 'WS', color: 'invalid' }))
      .rejects.toThrow(WorkspaceValidationError);
  });

  it('deve persistir workspace no repositório com tenantId correto', async () => {
    await useCase.execute({ tenantId: 'tenant-001', name: 'WS' });

    expect(repo.workspaces[0].tenantId).toBe('tenant-001');
  });

  it('deve lançar WorkspaceValidationError para nome vazio', async () => {
    await expect(useCase.execute({ tenantId: 'tenant-001', name: '' }))
      .rejects.toThrow(WorkspaceValidationError);
  });

  it('deve lançar WorkspaceValidationError para nome com mais de 120 caracteres', async () => {
    await expect(useCase.execute({ tenantId: 'tenant-001', name: 'a'.repeat(121) }))
      .rejects.toThrow(WorkspaceValidationError);
  });
});

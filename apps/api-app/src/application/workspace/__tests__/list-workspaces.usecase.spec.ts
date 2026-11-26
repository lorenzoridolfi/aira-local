import { ListWorkspacesUseCase } from '../list-workspaces.usecase';
import { InMemoryWorkspaceRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace.repository';
import { Workspace } from '../../../domain/workspace';

describe('ListWorkspacesUseCase', () => {
  let useCase: ListWorkspacesUseCase;
  let repo: InMemoryWorkspaceRepository;

  beforeEach(() => {
    repo = new InMemoryWorkspaceRepository();
    useCase = new ListWorkspacesUseCase(repo);
  });

  it('deve retornar lista vazia quando não há workspaces', async () => {
    const result = await useCase.execute({ tenantId: 'tenant-001', page: 1, limit: 20 });

    expect(result.data).toHaveLength(0);
    expect(result.total).toBe(0);
  });

  it('deve retornar apenas workspaces do tenant solicitado', async () => {
    await repo.create(Workspace.create({ id: 'ws-1', tenantId: 'tenant-001', name: 'A' }));
    await repo.create(Workspace.create({ id: 'ws-2', tenantId: 'tenant-002', name: 'B' }));
    await repo.create(Workspace.create({ id: 'ws-3', tenantId: 'tenant-001', name: 'C' }));

    const result = await useCase.execute({ tenantId: 'tenant-001', page: 1, limit: 20 });

    expect(result.data).toHaveLength(2);
    expect(result.total).toBe(2);
  });

  it('deve respeitar paginação', async () => {
    for (let i = 1; i <= 5; i++) {
      await repo.create(Workspace.create({ id: `ws-${i}`, tenantId: 'tenant-001', name: `WS ${i}` }));
    }

    const page1 = await useCase.execute({ tenantId: 'tenant-001', page: 1, limit: 2 });
    const page2 = await useCase.execute({ tenantId: 'tenant-001', page: 2, limit: 2 });

    expect(page1.data).toHaveLength(2);
    expect(page2.data).toHaveLength(2);
    expect(page1.total).toBe(5);
    expect(page1.page).toBe(1);
    expect(page1.limit).toBe(2);
  });
});

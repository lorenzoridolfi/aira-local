import { Workspace, type WorkspaceRepository, type PaginatedResult } from '../../../domain/workspace';

export class InMemoryWorkspaceRepository implements WorkspaceRepository {
  readonly workspaces: Workspace[] = [];

  async create(workspace: Workspace): Promise<void> {
    this.workspaces.push(workspace);
  }

  async findByIdAndTenant(id: string, tenantId: string): Promise<Workspace | null> {
    const found = this.workspaces.find((w) => w.id === id && w.tenantId === tenantId);
    return found ?? null;
  }

  async findAllByTenant(tenantId: string, page: number, limit: number): Promise<PaginatedResult<Workspace>> {
    const filtered = this.workspaces.filter((w) => w.tenantId === tenantId);
    const start = (page - 1) * limit;
    const data = filtered.slice(start, start + limit);
    return { data, total: filtered.length };
  }

  async update(workspace: Workspace): Promise<void> {
    const idx = this.workspaces.findIndex((w) => w.id === workspace.id);
    if (idx >= 0) {
      this.workspaces[idx] = workspace;
    }
  }

  async delete(id: string, tenantId: string): Promise<void> {
    const idx = this.workspaces.findIndex((w) => w.id === id && w.tenantId === tenantId);
    if (idx >= 0) {
      this.workspaces.splice(idx, 1);
    }
  }
}

import type { Workspace } from './workspace.entity';

export interface PaginatedResult<T> {
  data: T[];
  total: number;
}

export interface WorkspaceRepository {
  create(workspace: Workspace): Promise<void>;
  findByIdAndTenant(id: string, tenantId: string): Promise<Workspace | null>;
  findAllByTenant(tenantId: string, page: number, limit: number): Promise<PaginatedResult<Workspace>>;
  update(workspace: Workspace): Promise<void>;
  delete(id: string, tenantId: string): Promise<void>;
}

export const WORKSPACE_REPOSITORY = Symbol('WorkspaceRepository');

import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Workspace, WORKSPACE_REPOSITORY, type WorkspaceRepository } from '../../domain/workspace';

export interface CreateWorkspaceInput {
  tenantId: string;
  name: string;
  icon?: string;
  color?: string;
  context?: string;
}

export interface CreateWorkspaceOutput {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  context: string | null;
  createdAt: Date;
}

@Injectable()
export class CreateWorkspaceUseCase {
  constructor(
    @Inject(WORKSPACE_REPOSITORY) private readonly repo: WorkspaceRepository
  ) {}

  async execute(input: CreateWorkspaceInput): Promise<CreateWorkspaceOutput> {
    const workspace = Workspace.create({
      id: randomUUID(),
      tenantId: input.tenantId,
      name: input.name,
      icon: input.icon,
      color: input.color,
      context: input.context,
    });

    await this.repo.create(workspace);

    return {
      id: workspace.id,
      name: workspace.name,
      icon: workspace.icon,
      color: workspace.color,
      context: workspace.context,
      createdAt: workspace.createdAt,
    };
  }
}

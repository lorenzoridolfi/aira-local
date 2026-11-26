import { Inject, Injectable } from '@nestjs/common';
import { WORKSPACE_REPOSITORY, type WorkspaceRepository, type WorkspaceProps } from '../../domain/workspace';
import { WorkspaceNotFoundError } from '../../domain/errors/workspace-errors';

export interface UpdateWorkspaceInput {
  tenantId: string;
  workspaceId: string;
  name: string;
  icon: string;
  color: string;
  context: string | null;
}

@Injectable()
export class UpdateWorkspaceUseCase {
  constructor(
    @Inject(WORKSPACE_REPOSITORY) private readonly repo: WorkspaceRepository
  ) {}

  async execute(input: UpdateWorkspaceInput): Promise<WorkspaceProps> {
    const workspace = await this.repo.findByIdAndTenant(input.workspaceId, input.tenantId);
    if (!workspace) {
      throw new WorkspaceNotFoundError(`workspace ${input.workspaceId} não encontrado`);
    }

    workspace.rename(input.name);
    workspace.updateAppearance(input.icon, input.color);
    workspace.updateContext(input.context);
    await this.repo.update(workspace);

    return workspace.toProps();
  }
}

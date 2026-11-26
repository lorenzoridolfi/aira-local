import { Inject, Injectable } from '@nestjs/common';
import { WORKSPACE_REPOSITORY, type WorkspaceRepository, type WorkspaceProps } from '../../domain/workspace';
import { WorkspaceNotFoundError } from '../../domain/errors/workspace-errors';

export interface GetWorkspaceInput {
  tenantId: string;
  workspaceId: string;
}

@Injectable()
export class GetWorkspaceUseCase {
  constructor(
    @Inject(WORKSPACE_REPOSITORY) private readonly repo: WorkspaceRepository
  ) {}

  async execute(input: GetWorkspaceInput): Promise<WorkspaceProps> {
    const workspace = await this.repo.findByIdAndTenant(input.workspaceId, input.tenantId);
    if (!workspace) {
      throw new WorkspaceNotFoundError(`workspace ${input.workspaceId} não encontrado`);
    }
    return workspace.toProps();
  }
}

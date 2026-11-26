import { Inject, Injectable } from '@nestjs/common';
import { WORKSPACE_MEMBER_REPOSITORY, type WorkspaceMemberRepository, type WorkspaceMemberProps } from '../../domain/workspace-member';
import { WORKSPACE_REPOSITORY, type WorkspaceRepository } from '../../domain/workspace';
import { WorkspaceNotFoundError } from '../../domain/errors/workspace-errors';

export interface ListMembersInput {
  tenantId: string;
  workspaceId: string;
}

@Injectable()
export class ListMembersUseCase {
  constructor(
    @Inject(WORKSPACE_MEMBER_REPOSITORY) private readonly memberRepo: WorkspaceMemberRepository,
    @Inject(WORKSPACE_REPOSITORY) private readonly workspaceRepo: WorkspaceRepository
  ) {}

  async execute(input: ListMembersInput): Promise<WorkspaceMemberProps[]> {
    const workspace = await this.workspaceRepo.findByIdAndTenant(input.workspaceId, input.tenantId);
    if (!workspace) {
      throw new WorkspaceNotFoundError(`workspace ${input.workspaceId} não encontrado`);
    }

    const members = await this.memberRepo.findAllByWorkspace(input.workspaceId, input.tenantId);
    return members.map((m) => m.toProps());
  }
}

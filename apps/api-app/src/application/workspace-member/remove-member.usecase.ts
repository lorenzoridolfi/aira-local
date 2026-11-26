import { Inject, Injectable } from '@nestjs/common';
import { WORKSPACE_MEMBER_REPOSITORY, type WorkspaceMemberRepository } from '../../domain/workspace-member';
import { WorkspaceMemberNotFoundError } from '../../domain/errors/workspace-member-errors';

export interface RemoveMemberInput {
  tenantId: string;
  workspaceId: string;
  userId: string;
}

@Injectable()
export class RemoveMemberUseCase {
  constructor(
    @Inject(WORKSPACE_MEMBER_REPOSITORY) private readonly memberRepo: WorkspaceMemberRepository
  ) {}

  async execute(input: RemoveMemberInput): Promise<void> {
    const member = await this.memberRepo.findByWorkspaceAndUser(input.workspaceId, input.userId, input.tenantId);
    if (!member) {
      throw new WorkspaceMemberNotFoundError(`membro não encontrado no workspace ${input.workspaceId}`);
    }

    await this.memberRepo.remove(input.workspaceId, input.userId, input.tenantId);
  }
}
